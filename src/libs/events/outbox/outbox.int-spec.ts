import { Controller, Injectable, Logger, Post } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { z } from 'zod';
import { DatabaseModule } from '../../database/database.module';
import { PrismaService } from '../../database/prisma.service';
import { defineEvent } from '../core/define-event';
import { EventEnvelope } from '../core/envelope';
import { InvalidEventPayloadError } from '../core/errors';
import { runInEventContext } from '../core/event-context';
import { EventPublisher } from '../core/event-publisher';
import type { RelayOptions } from '../core/events-options';
import { OnEvent } from '../core/on-event.decorator';
import { HandlerContext } from '../core/on-event.decorator';
import { EventsModule } from '../events.module';
import { eventually } from '../testing/eventually';
import { InMemoryTransport } from '../transports/in-memory/in-memory.transport';
import { EventTransport } from '../transports/transport';
import type { OutboundMessage } from '../transports/transport';

const notePayload = z.object({ note: z.string() });
const Pinged = defineEvent({
  type: 'outbox-test.pinged',
  version: 1,
  schema: notePayload,
});
const Parent = defineEvent({
  type: 'outbox-test.parent',
  version: 1,
  schema: notePayload,
});
const Child = defineEvent({
  type: 'outbox-test.child',
  version: 1,
  schema: notePayload,
});

type Note = z.infer<typeof notePayload>;

const SETTLE_MS = 300;
const FAST_RETRY = { baseDelayMs: 5, maxDelayMs: 20 };

class SpyTransport extends InMemoryTransport {
  readonly sentMessages: OutboundMessage[] = [];
  failuresLeft = 0;
  sendDelayMs = 0;

  async send(messages: OutboundMessage[]): Promise<void> {
    if (this.failuresLeft > 0) {
      this.failuresLeft -= 1;
      throw new Error('broker unavailable');
    }
    await new Promise((resolve) => setTimeout(resolve, this.sendDelayMs));
    this.sentMessages.push(...messages);
    await super.send(messages);
  }
}

@Injectable()
class PingRecorder {
  readonly seen: EventEnvelope<Note>[] = [];

  @OnEvent(Pinged)
  async record(event: EventEnvelope<Note>): Promise<void> {
    this.seen.push(event);
  }
}

@Injectable()
class ChildRecorder {
  readonly seen: EventEnvelope<Note>[] = [];

  @OnEvent(Child)
  async record(event: EventEnvelope<Note>): Promise<void> {
    this.seen.push(event);
  }
}

@Injectable()
class ChildPublisher {
  constructor(private readonly publisher: EventPublisher) {}

  @OnEvent(Parent)
  async forward(
    event: EventEnvelope<Note>,
    ctx: HandlerContext,
  ): Promise<void> {
    await this.publisher.publish(Child, event.payload, { tx: ctx.tx });
  }
}

@Controller('probe')
class ProbeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publisher: EventPublisher,
  ) {}

  @Post()
  publish(): Promise<EventEnvelope<Note>> {
    return this.prisma.$transaction((tx) =>
      this.publisher.publish(Pinged, { note: 'http' }, { tx }),
    );
  }
}

interface TestAppOptions {
  relay?: RelayOptions;
  transport?: SpyTransport;
}

describe('outbox (integration)', () => {
  let cleaner: PrismaService;
  let apps: INestApplication[];

  beforeAll(async () => {
    Logger.overrideLogger(false);
    cleaner = new PrismaService(new ConfigService());
    await cleaner.$connect();
  });

  beforeEach(async () => {
    apps = [];
    await cleaner.$executeRaw`TRUNCATE outbox_events, inbox_entries`;
  });

  afterEach(async () => {
    await Promise.all(apps.map((app) => app.close()));
  });

  afterAll(async () => {
    await cleaner.$disconnect();
  });

  async function compileApp(
    options: TestAppOptions = {},
  ): Promise<INestApplication> {
    const transport = options.transport ?? new SpyTransport();
    const module = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        EventsModule.forRoot({
          source: 'outbox-test',
          transport: { driver: 'in-memory' },
          retry: FAST_RETRY,
          relay: { pollIntervalMs: 20, ...options.relay },
        }),
      ],
      controllers: [ProbeController],
      providers: [PingRecorder, ChildRecorder, ChildPublisher],
    })
      .overrideProvider(EventTransport)
      .useValue(transport)
      .compile();
    const app = module.createNestApplication();
    apps.push(app);
    return app;
  }

  async function startApp(options?: TestAppOptions): Promise<INestApplication> {
    const app = await compileApp(options);
    await app.init();
    return app;
  }

  const publishNote = (
    app: INestApplication,
    note = 'hello',
  ): Promise<EventEnvelope<Note>> =>
    app
      .get(PrismaService)
      .$transaction((tx) =>
        app.get(EventPublisher).publish(Pinged, { note }, { tx }),
      );

  const outboxRow = (id: string) =>
    cleaner.outboxEvent.findUniqueOrThrow({ where: { id } });

  const settle = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

  it('writes nothing and delivers nothing when the transaction rolls back', async () => {
    const app = await startApp();

    await expect(
      app.get(PrismaService).$transaction(async (tx) => {
        await app.get(EventPublisher).publish(Pinged, { note: 'x' }, { tx });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    await settle();

    expect(await cleaner.outboxEvent.count()).toBe(0);
    expect(app.get(PingRecorder).seen).toEqual([]);
  });

  it('delivers a committed event to its handler and marks the row published', async () => {
    const app = await startApp();

    const envelope = await publishNote(app);

    await eventually(() => app.get(PingRecorder).seen.length === 1);
    expect(app.get(PingRecorder).seen[0]).toEqual(envelope);
    await eventually(
      async () => (await outboxRow(envelope.id)).publishedAt !== null,
    );
  });

  it('records attempts and the error while the transport fails, then delivers', async () => {
    const transport = new SpyTransport();
    transport.failuresLeft = 2;
    const app = await startApp({ transport });

    const envelope = await publishNote(app);

    await eventually(() => app.get(PingRecorder).seen.length === 1);
    const row = await outboxRow(envelope.id);
    expect(row.attempts).toBe(2);
    expect(row.lastError).toBe('broker unavailable');
    expect(row.publishedAt).not.toBeNull();
  });

  it('shares the outbox between two relays without sending any event twice', async () => {
    const total = 200;
    const transports = [new SpyTransport(), new SpyTransport()];
    transports.forEach((transport) => (transport.sendDelayMs = 5));
    const [first, second] = await Promise.all(
      transports.map((transport) =>
        compileApp({ transport, relay: { batchSize: 10, pollIntervalMs: 5 } }),
      ),
    );
    const published = await Promise.all(
      Array.from({ length: total }, (_, index) =>
        publishNote(first, `note-${index}`),
      ),
    );

    await Promise.all([first.init(), second.init()]);
    await eventually(
      () => transports.flatMap((t) => t.sentMessages).length >= total,
      15_000,
    );
    await settle();

    const sentIds = transports
      .flatMap((transport) => transport.sentMessages)
      .map((message) => JSON.parse(message.body.toString()).id);
    expect(sentIds).toHaveLength(total);
    expect(new Set(sentIds)).toEqual(new Set(published.map((e) => e.id)));
    expect(transports.every((t) => t.sentMessages.length > 0)).toBe(true);
  });

  it('takes the correlation id from the surrounding event context', async () => {
    const app = await startApp();

    const inContext = await runInEventContext(
      { correlationId: 'ctx-1', causationId: 'cause-1' },
      () => publishNote(app),
    );
    const outsideContext = await publishNote(app);

    expect(inContext.correlationId).toBe('ctx-1');
    expect(inContext.causationId).toBe('cause-1');
    expect(outsideContext.correlationId).toBe(outsideContext.id);
    expect(outsideContext.causationId).toBeUndefined();
  });

  it('links a follow-up event published from a handler to its parent', async () => {
    const app = await startApp();

    const parent = await app
      .get(PrismaService)
      .$transaction((tx) =>
        app.get(EventPublisher).publish(Parent, { note: 'p' }, { tx }),
      );

    await eventually(() => app.get(ChildRecorder).seen.length === 1);
    const [child] = app.get(ChildRecorder).seen;
    expect(child.correlationId).toBe(parent.correlationId);
    expect(child.causationId).toBe(parent.id);
  });

  it('rejects an invalid payload and writes nothing', async () => {
    const app = await startApp();

    const attempt = app
      .get(PrismaService)
      .$transaction((tx) =>
        app.get(EventPublisher).publish(Pinged, { note: 5 } as never, { tx }),
      );

    await expect(attempt).rejects.toBeInstanceOf(InvalidEventPayloadError);
    expect(await cleaner.outboxEvent.count()).toBe(0);
  });

  it('propagates x-correlation-id from an HTTP request into the event', async () => {
    const app = await startApp();

    const response = await request(app.getHttpServer())
      .post('/probe')
      .set('x-correlation-id', 'abc')
      .expect(201);

    expect(response.headers['x-correlation-id']).toBe('abc');
    expect((await outboxRow(response.body.id)).envelope).toMatchObject({
      correlationId: 'abc',
    });
  });

  it('generates and echoes a correlation id when the request has none', async () => {
    const app = await startApp();

    const response = await request(app.getHttpServer())
      .post('/probe')
      .expect(201);

    const echoed = response.headers['x-correlation-id'];
    expect(echoed).toEqual(expect.any(String));
    expect(response.body.correlationId).toBe(echoed);
  });

  it('closes while the relay is busy without an unhandled rejection', async () => {
    const rejections: unknown[] = [];
    const listener = (reason: unknown) => rejections.push(reason);
    process.on('unhandledRejection', listener);
    const transport = new SpyTransport();
    transport.sendDelayMs = 50;
    const app = await startApp({ transport, relay: { batchSize: 5 } });
    for (let index = 0; index < 50; index++) {
      await publishNote(app, `n-${index}`);
    }
    await eventually(() => transport.sentMessages.length > 0);

    await expect(app.close()).resolves.toBeUndefined();
    await settle();

    process.off('unhandledRejection', listener);
    expect(rejections).toEqual([]);
  });
});
