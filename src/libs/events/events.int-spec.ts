import { Injectable, Logger } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DatabaseModule } from '../database/database.module';
import { PrismaService } from '../database/prisma.service';
import { defineEvent } from './core/define-event';
import { encodeEnvelope } from './core/envelope';
import { EventEnvelope } from './core/envelope';
import { NonRetryableError } from './core/errors';
import { OnEvent } from './core/on-event.decorator';
import { HandlerContext } from './core/on-event.decorator';
import { EventsModule } from './events.module';
import type { InMemoryTransport } from './transports/in-memory/in-memory.transport';
import { EventTransport } from './transports/transport';
import { parseTransportOptions } from './transports/transport-options';

const Pinged = defineEvent({
  type: 'test.pinged',
  version: 1,
  schema: z.object({ note: z.string() }),
});
const Exploded = defineEvent({
  type: 'test.exploded',
  version: 1,
  schema: z.object({ note: z.string() }),
});
const Flaky = defineEvent({
  type: 'test.flaky',
  version: 1,
  schema: z.object({ note: z.string() }),
});

const SETTLE_TIMEOUT_MS = 5000;
const POLL_INTERVAL_MS = 20;

@Injectable()
class PingCounter {
  readonly seen: string[] = [];

  @OnEvent(Pinged)
  async count(event: EventEnvelope<{ note: string }>): Promise<void> {
    this.seen.push(event.id);
  }
}

@Injectable()
class PingAuditor {
  readonly seen: string[] = [];

  @OnEvent(Pinged)
  async audit(event: EventEnvelope<{ note: string }>): Promise<void> {
    this.seen.push(event.id);
  }
}

@Injectable()
class Exploder {
  @OnEvent(Exploded)
  async explode(): Promise<void> {
    throw new NonRetryableError('cannot be processed');
  }
}

@Injectable()
class FlakyWriter {
  attempts: number[] = [];

  @OnEvent(Flaky)
  async write(
    event: EventEnvelope<{ note: string }>,
    ctx: HandlerContext,
  ): Promise<void> {
    this.attempts.push(ctx.attempt);
    await ctx.tx.inboxEntry.create({
      data: { eventId: randomUUID(), handlerId: `side-effect:${event.id}` },
    });
    if (ctx.attempt === 1) {
      throw new Error('first attempt fails');
    }
  }
}

function envelopeOf(
  definition: { type: string },
  note = 'hello',
): EventEnvelope {
  return {
    id: randomUUID(),
    type: definition.type,
    version: 1,
    occurredAt: new Date().toISOString(),
    source: 'test',
    correlationId: randomUUID(),
    payload: { note },
  };
}

async function eventually(
  check: () => boolean | Promise<boolean>,
): Promise<void> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error('Condition not met in time');
}

describe('events (integration)', () => {
  let app: INestApplication;
  let transport: InMemoryTransport;
  let prisma: PrismaService;

  const send = (body: Buffer, type: string) =>
    transport.send([{ type, body, headers: {} }]);

  const sendEnvelope = (envelope: EventEnvelope) =>
    send(encodeEnvelope(envelope), envelope.type);

  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  beforeAll(async () => {
    Logger.overrideLogger(false);
    const module = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        EventsModule.forRoot({
          source: 'test',
          transport: { driver: 'in-memory', duplicateDeliveries: true },
          retry: { maxAttempts: 3, baseDelayMs: 5, maxDelayMs: 20 },
        }),
      ],
      providers: [PingCounter, PingAuditor, Exploder, FlakyWriter],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    transport = app.get(EventTransport) as InMemoryTransport;
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await prisma.inboxEntry.deleteMany();
    app.get(PingCounter).seen.length = 0;
    app.get(PingAuditor).seen.length = 0;
    app.get(FlakyWriter).attempts = [];
  });

  afterAll(async () => {
    await app.close();
  });

  it('runs each handler exactly once despite duplicate deliveries', async () => {
    const envelope = envelopeOf(Pinged);
    await sendEnvelope(envelope);

    await eventually(() => app.get(PingCounter).seen.length > 0);
    await settle();

    expect(app.get(PingCounter).seen).toEqual([envelope.id]);
    expect(await prisma.inboxEntry.count()).toBe(2);
  });

  it('delivers one event to every handler of its type', async () => {
    const envelope = envelopeOf(Pinged);
    await sendEnvelope(envelope);

    await eventually(
      () =>
        app.get(PingCounter).seen.length > 0 &&
        app.get(PingAuditor).seen.length > 0,
    );

    expect(app.get(PingCounter).seen).toEqual([envelope.id]);
    expect(app.get(PingAuditor).seen).toEqual([envelope.id]);
  });

  it('rolls back a failing handler, including its inbox row, and retries it', async () => {
    const envelope = envelopeOf(Flaky);
    await sendEnvelope(envelope);

    await eventually(() => app.get(FlakyWriter).attempts.includes(2));
    await settle();

    expect(app.get(FlakyWriter).attempts).toEqual(
      expect.arrayContaining([1, 2]),
    );
    const rows = await prisma.inboxEntry.findMany({
      where: { eventId: envelope.id },
    });
    expect(rows.map((row) => row.handlerId)).toEqual(['FlakyWriter.write']);
    const sideEffects = await prisma.inboxEntry.count({
      where: { handlerId: `side-effect:${envelope.id}` },
    });
    expect(sideEffects).toBe(1);
  });

  it('dead-letters a NonRetryableError', async () => {
    await sendEnvelope(envelopeOf(Exploded));

    await eventually(
      () =>
        transport.deadLettersOf(Exploded.type, 'test.Exploder.explode').length >
        0,
    );

    const [record] = transport.deadLettersOf(
      Exploded.type,
      'test.Exploder.explode',
    );
    expect(record.reason).toBe('non-retryable: cannot be processed');
  });

  it('dead-letters poison bytes as undecodable', async () => {
    await send(Buffer.from('definitely not an envelope'), Pinged.type);

    await eventually(
      () =>
        transport.deadLettersOf(Pinged.type, 'test.PingCounter.count').length >
        0,
    );

    const [record] = transport.deadLettersOf(
      Pinged.type,
      'test.PingCounter.count',
    );
    expect(record.reason).toBe('undecodable');
  });
});

describe('parseTransportOptions', () => {
  it('defaults to the in-memory driver', () => {
    expect(parseTransportOptions({})).toEqual({ driver: 'in-memory' });
  });

  it('throws at boot for an unknown driver, listing the valid ones', () => {
    expect(() => parseTransportOptions({ EVENT_TRANSPORT: 'kafka' })).toThrow(
      /kafka.*in-memory/,
    );
  });
});
