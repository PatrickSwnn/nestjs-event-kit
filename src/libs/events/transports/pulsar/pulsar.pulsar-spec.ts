import { Injectable, Logger } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pulsar-client';
import { z } from 'zod';
import { DatabaseModule } from '../../../database/database.module';
import { PrismaService } from '../../../database/prisma.service';
import { defineEvent } from '../../core/define-event';
import { EventEnvelope } from '../../core/envelope';
import { runInEventContext } from '../../core/event-context';
import { EventPublisher } from '../../core/event-publisher';
import { OnEvent } from '../../core/on-event.decorator';
import { EventsModule } from '../../events.module';
import {
  runTransportConformance,
  waitFor,
} from '../../testing/transport-conformance';
import { groupTopicsFor } from './pulsar-naming';
import { DEAD_LETTER_REASON_PROPERTY } from './pulsar-properties';
import {
  deleteTopicsWithPrefix,
  readAllBodies,
  readPulsarTestEnvironment,
  uniqueTransportOptions,
} from './pulsar-test-broker';
import { PulsarTransport } from './pulsar.transport';

const environment = readPulsarTestEnvironment();
const conformanceOptions = uniqueTransportOptions(environment, 'conf');
const flowOptions = uniqueTransportOptions(environment, 'flow');
const FLOW_TIMEOUT_MS = 15_000;

const Greeted = defineEvent({
  type: 'pulsar.greeted',
  version: 1,
  schema: z.object({ note: z.string() }),
});

@Injectable()
class GreetingRecorder {
  readonly seen: Array<EventEnvelope<{ note: string }>> = [];

  @OnEvent(Greeted)
  async record(event: EventEnvelope<{ note: string }>): Promise<void> {
    this.seen.push(event);
  }
}

const readerClient = new Client({
  serviceUrl: environment.serviceUrl,
  log: () => undefined,
});

afterAll(async () => {
  await readerClient.close();
  await deleteTopicsWithPrefix(environment, conformanceOptions.topicPrefix);
  await deleteTopicsWithPrefix(environment, flowOptions.topicPrefix);
});

runTransportConformance('pulsar', {
  createTransport: async () => new PulsarTransport(conformanceOptions),
  readDeadLetters: async (_transport, spec) => {
    const { deadLetter } = groupTopicsFor(conformanceOptions, spec);
    const messages = await readAllBodies(readerClient, deadLetter);
    return messages.map(({ body, properties }) => ({
      body,
      reason: properties[DEAD_LETTER_REASON_PROPERTY],
    }));
  },
});

describe('events end to end on pulsar', () => {
  let app: INestApplication;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    const module = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        EventsModule.forRoot({
          source: 'pulsar-flow',
          transport: { driver: 'pulsar', ...flowOptions },
        }),
      ],
      providers: [GreetingRecorder],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('delivers an event published in a transaction with its correlation id', async () => {
    const correlationId = `flow-${Date.now()}`;

    const published = await runInEventContext({ correlationId }, () =>
      app
        .get(PrismaService)
        .$transaction((tx) =>
          app.get(EventPublisher).publish(Greeted, { note: 'hi' }, { tx }),
        ),
    );

    const recorder = app.get(GreetingRecorder);
    await waitFor(() => recorder.seen.length > 0, FLOW_TIMEOUT_MS);
    expect(recorder.seen).toHaveLength(1);
    expect(recorder.seen[0]).toMatchObject({
      id: published.id,
      correlationId,
      payload: { note: 'hi' },
    });
  });
});
