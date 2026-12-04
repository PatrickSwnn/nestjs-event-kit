import { Logger } from '@nestjs/common';
import { Client } from 'pulsar-client';
import { waitFor } from '../../testing/transport-conformance';
import type { InboundMessage } from '../transport';
import { PulsarTransport } from './pulsar.transport';
import { backoffMs } from './supervised-consumer';

jest.mock('pulsar-client', () => ({
  Client: jest.fn(),
  LogLevel: { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 },
}));

const OPTIONS = {
  serviceUrl: 'pulsar://fake:6650',
  tenant: 'public',
  namespace: 'default',
  topicPrefix: 'events',
};
const SPEC = { type: 'user.signed_up', group: 'welcome' };
const MAIN_TOPIC = 'persistent://public/default/events.user.signed_up';
const WAIT_MS = 3000;
const RECEIVE_TIMEOUT_ERROR = 'Failed to receive message: TimeOut';

interface FakeMessageInit {
  body?: string;
  properties?: Record<string, string>;
  redeliveryCount?: number;
  key?: string;
}

function fakeMessage(init: FakeMessageInit = {}) {
  return {
    getData: () => Buffer.from(init.body ?? 'a'),
    getProperties: () => ({ ...init.properties }),
    getRedeliveryCount: () => init.redeliveryCount ?? 0,
    getPartitionKey: () => init.key ?? '',
  };
}

function fakeConsumer(messages: ReturnType<typeof fakeMessage>[] = []) {
  const queue = [...messages];
  return {
    receive: jest.fn(async () => {
      const next = queue.shift();
      if (next) {
        return next;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      throw new Error(RECEIVE_TIMEOUT_ERROR);
    }),
    acknowledge: jest.fn(async () => null),
    negativeAcknowledge: jest.fn(),
    close: jest.fn(async () => null),
  };
}

function fakeProducer() {
  return { send: jest.fn(async () => ({})), close: jest.fn(async () => null) };
}

describe('PulsarTransport', () => {
  const client = {
    createProducer: jest.fn(),
    subscribe: jest.fn(),
    close: jest.fn(async () => null),
  };
  const unhandled: unknown[] = [];
  const recordUnhandled = (reason: unknown) => unhandled.push(reason);
  let transport: PulsarTransport;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    client.close.mockResolvedValue(null);
    (Client as unknown as jest.Mock).mockImplementation(() => client);
    unhandled.length = 0;
    process.on('unhandledRejection', recordUnhandled);
    transport = new PulsarTransport(OPTIONS);
  });

  afterEach(async () => {
    process.off('unhandledRejection', recordUnhandled);
    await transport.close();
    jest.useRealTimers();
  });

  async function settleHandler(
    messages: ReturnType<typeof fakeMessage>[],
    handler: (inbound: InboundMessage) => Promise<void>,
  ) {
    const consumer = fakeConsumer(messages);
    client.subscribe.mockResolvedValue(consumer);
    await transport.subscribe(SPEC, handler);
    return consumer;
  }

  describe('send', () => {
    it('creates one producer for concurrent first sends', async () => {
      const producer = fakeProducer();
      client.createProducer.mockResolvedValue(producer);
      const message = {
        type: SPEC.type,
        body: Buffer.from('a'),
        key: 'k1',
        headers: { trace: 'abc' },
      };

      await Promise.all([
        transport.send([message]),
        transport.send([message, message]),
      ]);

      expect(client.createProducer).toHaveBeenCalledTimes(1);
      expect(client.createProducer).toHaveBeenCalledWith({ topic: MAIN_TOPIC });
      expect(producer.send).toHaveBeenCalledTimes(3);
      expect(producer.send).toHaveBeenCalledWith({
        data: message.body,
        partitionKey: 'k1',
        properties: { trace: 'abc' },
        deliverAfter: undefined,
      });
    });

    it('drops a failed producer from the cache so the next send retries', async () => {
      const producer = fakeProducer();
      client.createProducer
        .mockRejectedValueOnce(new Error('broker down'))
        .mockResolvedValue(producer);
      const message = { type: SPEC.type, body: Buffer.from('a'), headers: {} };

      await expect(transport.send([message])).rejects.toThrow('broker down');
      await transport.send([message]);

      expect(client.createProducer).toHaveBeenCalledTimes(2);
      expect(producer.send).toHaveBeenCalledTimes(1);
    });

    it('rejects sends after close', async () => {
      await transport.close();

      await expect(
        transport.send([
          { type: SPEC.type, body: Buffer.from('a'), headers: {} },
        ]),
      ).rejects.toThrow('closed');
    });
  });

  describe('subscribe', () => {
    it('subscribes over the main and retry topics on a shared subscription', async () => {
      await settleHandler([], async (inbound) => inbound.ack());

      expect(client.subscribe).toHaveBeenCalledWith({
        topics: [MAIN_TOPIC, `${MAIN_TOPIC}.welcome.retry`],
        subscription: 'welcome',
        subscriptionType: 'Shared',
        subscriptionInitialPosition: 'Earliest',
        nAckRedeliverTimeoutMs: 1000,
      });
    });

    it('retries a failed subscribe without an unhandled rejection', async () => {
      const consumer = fakeConsumer();
      client.subscribe
        .mockRejectedValueOnce(new Error('connection refused'))
        .mockResolvedValue(consumer);

      await transport.subscribe(SPEC, async (inbound) => inbound.ack());

      expect(client.subscribe).toHaveBeenCalledTimes(2);
      expect(unhandled).toEqual([]);
    });

    it('rejects after a bounded number of failed attempts', async () => {
      jest.useFakeTimers();
      client.subscribe.mockRejectedValue(new Error('connection refused'));

      const subscribing = transport.subscribe(SPEC, async (inbound) =>
        inbound.ack(),
      );
      const assertion = expect(subscribing).rejects.toThrow(
        'failed after 5 attempts: connection refused',
      );
      await jest.advanceTimersByTimeAsync(10_000);

      await assertion;
      expect(client.subscribe).toHaveBeenCalledTimes(5);
    });

    it('restarts the loop on a receive error', async () => {
      const broken = fakeConsumer();
      broken.receive.mockRejectedValue(new Error('connection lost'));
      const healthy = fakeConsumer([fakeMessage()]);
      client.subscribe.mockResolvedValueOnce(broken).mockResolvedValue(healthy);
      const received: string[] = [];

      await transport.subscribe(SPEC, async (inbound) => {
        received.push(inbound.body.toString());
        await inbound.ack();
      });

      await waitFor(() => received.length === 1, WAIT_MS);
      expect(broken.close).toHaveBeenCalled();
      expect(client.subscribe).toHaveBeenCalledTimes(2);
      expect(unhandled).toEqual([]);
    });

    it('nacks instead of crashing when acknowledge rejects', async () => {
      const message = fakeMessage();
      const consumer = fakeConsumer([message]);
      consumer.acknowledge.mockRejectedValue(new Error('ack failed'));
      client.subscribe.mockResolvedValue(consumer);

      await transport.subscribe(SPEC, async (inbound) => inbound.ack());

      await waitFor(
        () => consumer.negativeAcknowledge.mock.calls.length === 1,
        WAIT_MS,
      );
      expect(consumer.negativeAcknowledge).toHaveBeenCalledWith(message);
      expect(unhandled).toEqual([]);
    });

    it('nacks when the handler returns without settling', async () => {
      const message = fakeMessage();
      const consumer = await settleHandler([message], async () => undefined);

      await waitFor(
        () => consumer.negativeAcknowledge.mock.calls.length === 1,
        WAIT_MS,
      );
      expect(consumer.acknowledge).not.toHaveBeenCalled();
    });

    it('closes the consumer when the subscription closes', async () => {
      const consumer = fakeConsumer();
      client.subscribe.mockResolvedValue(consumer);
      const subscription = await transport.subscribe(SPEC, async (m) =>
        m.ack(),
      );

      await subscription.close();
      await subscription.close();

      expect(consumer.close).toHaveBeenCalledTimes(1);
    });
  });

  describe('inbound mapping', () => {
    it('adds the redelivery count to the attempt header', async () => {
      const attempts: number[] = [];
      await settleHandler(
        [
          fakeMessage({
            properties: { 'events-attempt': '3' },
            redeliveryCount: 2,
          }),
          fakeMessage({ redeliveryCount: 1 }),
          fakeMessage(),
        ],
        async (inbound) => {
          attempts.push(inbound.attempt);
          await inbound.ack();
        },
      );

      await waitFor(() => attempts.length === 3, WAIT_MS);
      expect(attempts).toEqual([5, 2, 1]);
    });

    it('strips internal properties from the headers', async () => {
      const headers: Record<string, string>[] = [];
      await settleHandler(
        [
          fakeMessage({
            properties: {
              trace: 'abc',
              'events-attempt': '2',
              'events-not-before': '1',
              'events-dead-letter-reason': 'x',
            },
          }),
        ],
        async (inbound) => {
          headers.push(inbound.headers);
          await inbound.ack();
        },
      );

      await waitFor(() => headers.length === 1, WAIT_MS);
      expect(headers).toEqual([{ trace: 'abc' }]);
    });

    it('throws when a message is settled twice', async () => {
      const outcomes: PromiseSettledResult<void>[] = [];
      await settleHandler([fakeMessage()], async (inbound) => {
        await inbound.ack();
        outcomes.push(
          ...(await Promise.allSettled([inbound.ack(), inbound.retry(1)])),
        );
      });

      await waitFor(() => outcomes.length === 2, WAIT_MS);
      expect(outcomes.map((o) => o.status)).toEqual(['rejected', 'rejected']);
    });
  });

  describe('settlement', () => {
    it('retry sends a delayed copy to the retry topic then acks', async () => {
      const producer = fakeProducer();
      client.createProducer.mockResolvedValue(producer);
      const before = Date.now();
      const consumer = await settleHandler(
        [fakeMessage({ properties: { trace: 'abc' }, key: 'k1' })],
        async (inbound) => inbound.retry(2000),
      );

      await waitFor(
        () => consumer.acknowledge.mock.calls.length === 1,
        WAIT_MS,
      );
      expect(client.createProducer).toHaveBeenCalledWith({
        topic: `${MAIN_TOPIC}.welcome.retry`,
      });
      const [sent] = producer.send.mock.calls[0] as unknown as [
        {
          data: Buffer;
          partitionKey: string;
          deliverAfter: number;
          properties: Record<string, string>;
        },
      ];
      expect(sent).toMatchObject({
        partitionKey: 'k1',
        deliverAfter: 2000,
        properties: { trace: 'abc', 'events-attempt': '2' },
      });
      expect(
        Number(sent.properties['events-not-before']),
      ).toBeGreaterThanOrEqual(before + 2000);
    });

    it('deadLetter sends the reason to the dlq topic then acks', async () => {
      const producer = fakeProducer();
      client.createProducer.mockResolvedValue(producer);
      const consumer = await settleHandler([fakeMessage()], async (inbound) =>
        inbound.deadLetter('poison'),
      );

      await waitFor(
        () => consumer.acknowledge.mock.calls.length === 1,
        WAIT_MS,
      );
      expect(client.createProducer).toHaveBeenCalledWith({
        topic: `${MAIN_TOPIC}.welcome.dlq`,
      });
      expect(producer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          properties: { 'events-dead-letter-reason': 'poison' },
        }),
      );
    });

    it('does not ack when the republish fails', async () => {
      client.createProducer.mockRejectedValue(new Error('broker down'));
      const consumer = await settleHandler([fakeMessage()], async (inbound) =>
        inbound.deadLetter('poison'),
      );

      await waitFor(
        () => consumer.negativeAcknowledge.mock.calls.length === 1,
        WAIT_MS,
      );
      expect(consumer.acknowledge).not.toHaveBeenCalled();
    });

    it('holds a message until its not-before time', async () => {
      const notBefore = Date.now() + 300;
      let handledAt = 0;
      await settleHandler(
        [
          fakeMessage({
            properties: { 'events-not-before': String(notBefore) },
          }),
        ],
        async (inbound) => {
          handledAt = Date.now();
          await inbound.ack();
        },
      );

      await waitFor(() => handledAt > 0, WAIT_MS);
      expect(handledAt).toBeGreaterThanOrEqual(notBefore);
    });

    it('close does not wait for a message that is not yet due', async () => {
      const handler = jest.fn(async (inbound: InboundMessage) => inbound.ack());
      const notBefore = String(Date.now() + 60_000);
      const consumer = await settleHandler(
        [fakeMessage({ properties: { 'events-not-before': notBefore } })],
        handler,
      );
      await waitFor(() => consumer.receive.mock.calls.length >= 1, WAIT_MS);

      await transport.close();

      expect(handler).not.toHaveBeenCalled();
      expect(consumer.close).toHaveBeenCalled();
    });
  });

  it('closes producers and the client once, however often close is called', async () => {
    const producer = fakeProducer();
    client.createProducer.mockResolvedValue(producer);
    await transport.send([
      { type: SPEC.type, body: Buffer.from('a'), headers: {} },
    ]);

    await Promise.all([transport.close(), transport.close()]);
    await transport.close();

    expect(producer.close).toHaveBeenCalledTimes(1);
    expect(client.close).toHaveBeenCalledTimes(1);
  });
});

describe('backoffMs', () => {
  it('doubles and caps', () => {
    expect([0, 1, 2, 10].map(backoffMs)).toEqual([200, 400, 800, 5000]);
  });
});
