import { randomUUID } from 'node:crypto';
import type {
  EventTransport,
  InboundMessage,
  SubscriptionSpec,
} from '../transports/transport';

export interface TransportConformanceHarness {
  createTransport(): Promise<EventTransport>;
  readDeadLetters(
    transport: EventTransport,
    spec: SubscriptionSpec,
  ): Promise<Array<{ body: Buffer; reason: string }>>;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const JEST_TIMEOUT_MARGIN_MS = 5_000;
const POLL_INTERVAL_MS = 10;
const QUIET_PERIOD_MS = 150;
const RETRY_DELAY_MS = 200;
const IN_FLIGHT_DURATION_MS = 150;

type Settlement = (message: InboundMessage) => Promise<void>;

interface Received {
  text: string;
  attempt: number;
  headers: Record<string, string>;
  receivedAt: number;
}

export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline) {
      throw new Error(`Condition not met within ${timeoutMs}ms`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function uniqueName(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

function outbound(type: string, text: string, headers = {}) {
  return { type, body: Buffer.from(text), headers };
}

export function runTransportConformance(
  name: string,
  harness: TransportConformanceHarness,
): void {
  const timeoutMs = harness.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const testTimeoutMs = timeoutMs + JEST_TIMEOUT_MARGIN_MS;
  const transports: EventTransport[] = [];

  async function newTransport(): Promise<EventTransport> {
    const transport = await harness.createTransport();
    transports.push(transport);
    return transport;
  }

  function scenario(title: string, body: () => Promise<void>): void {
    it(title, body, testTimeoutMs);
  }

  async function listen(
    transport: EventTransport,
    spec: SubscriptionSpec,
    settle: Settlement,
  ) {
    const received: Received[] = [];
    const subscription = await transport.subscribe(spec, async (message) => {
      received.push({
        text: message.body.toString(),
        attempt: message.attempt,
        headers: message.headers,
        receivedAt: performance.now(),
      });
      await settle(message);
    });
    return { received, subscription };
  }

  const ackAll: Settlement = (message) => message.ack();
  const untilReceived = (received: Received[], count: number) =>
    waitFor(() => received.length >= count, timeoutMs);
  const textsOf = (received: Received[]) => received.map((r) => r.text);

  describe(`transport conformance: ${name}`, () => {
    afterEach(async () => {
      await Promise.all(transports.splice(0).map((t) => t.close()));
    });

    scenario('delivers each message to every group', async () => {
      const transport = await newTransport();
      const type = uniqueName('type');
      const first = await listen(
        transport,
        { type, group: uniqueName('g') },
        ackAll,
      );
      const second = await listen(
        transport,
        { type, group: uniqueName('g') },
        ackAll,
      );

      await transport.send([outbound(type, 'a'), outbound(type, 'b')]);

      await untilReceived(first.received, 2);
      await untilReceived(second.received, 2);
      expect(textsOf(first.received).sort()).toEqual(['a', 'b']);
      expect(textsOf(second.received).sort()).toEqual(['a', 'b']);
    });

    scenario(
      'retrying in one group does not redeliver to another group',
      async () => {
        const transport = await newTransport();
        const type = uniqueName('type');
        const retrying = await listen(
          transport,
          { type, group: uniqueName('g') },
          (message) =>
            message.attempt === 1
              ? message.retry(RETRY_DELAY_MS)
              : message.ack(),
        );
        const bystander = await listen(
          transport,
          { type, group: uniqueName('g') },
          ackAll,
        );

        await transport.send([outbound(type, 'a')]);

        await untilReceived(retrying.received, 2);
        await sleep(QUIET_PERIOD_MS);
        expect(bystander.received).toHaveLength(1);
      },
    );

    scenario(
      'dead-lettering in one group does not redeliver to another group',
      async () => {
        const transport = await newTransport();
        const type = uniqueName('type');
        const poisoned = await listen(
          transport,
          { type, group: uniqueName('g') },
          (message) => message.deadLetter('poison'),
        );
        const bystander = await listen(
          transport,
          { type, group: uniqueName('g') },
          ackAll,
        );

        await transport.send([outbound(type, 'a')]);

        await untilReceived(poisoned.received, 1);
        await untilReceived(bystander.received, 1);
        await sleep(QUIET_PERIOD_MS);
        expect(poisoned.received).toHaveLength(1);
        expect(bystander.received).toHaveLength(1);
      },
    );

    scenario(
      'retry redelivers no sooner than the delay with attempt incremented and headers kept',
      async () => {
        const transport = await newTransport();
        const type = uniqueName('type');
        let retriedAt = 0;
        const consumer = await listen(
          transport,
          { type, group: uniqueName('g') },
          (message) => {
            if (message.attempt > 1) {
              return message.ack();
            }
            retriedAt = performance.now();
            return message.retry(RETRY_DELAY_MS);
          },
        );

        await transport.send([outbound(type, 'a', { trace: 'abc' })]);

        await untilReceived(consumer.received, 2);
        const [first, second] = consumer.received;
        expect([first.attempt, second.attempt]).toEqual([1, 2]);
        expect(second.headers).toEqual(first.headers);
        expect(second.headers).toMatchObject({ trace: 'abc' });
        expect(second.receivedAt - retriedAt).toBeGreaterThanOrEqual(
          RETRY_DELAY_MS,
        );
      },
    );

    scenario(
      'deadLetter removes the message and records the reason',
      async () => {
        const transport = await newTransport();
        const spec = { type: uniqueName('type'), group: uniqueName('g') };
        const consumer = await listen(transport, spec, (message) =>
          message.deadLetter('poison'),
        );

        await transport.send([outbound(spec.type, 'a')]);

        await waitFor(
          async () =>
            (await harness.readDeadLetters(transport, spec)).length === 1,
          timeoutMs,
        );
        const [deadLetter] = await harness.readDeadLetters(transport, spec);
        expect(deadLetter.reason).toBe('poison');
        expect(deadLetter.body.toString()).toBe('a');
        await sleep(QUIET_PERIOD_MS);
        expect(consumer.received).toHaveLength(1);
      },
    );

    scenario(
      'a retried message does not block messages behind it',
      async () => {
        const transport = await newTransport();
        const type = uniqueName('type');
        const consumer = await listen(
          transport,
          { type, group: uniqueName('g') },
          (message) =>
            message.body.toString() === 'a' && message.attempt === 1
              ? message.retry(RETRY_DELAY_MS)
              : message.ack(),
        );

        await transport.send([
          outbound(type, 'a'),
          outbound(type, 'b'),
          outbound(type, 'c'),
        ]);

        await untilReceived(consumer.received, 4);
        const order = consumer.received.map((r) => `${r.text}${r.attempt}`);
        expect(order.slice(0, 3).sort()).toEqual(['a1', 'b1', 'c1']);
        expect(order[3]).toBe('a2');
      },
    );

    scenario(
      'a dead-lettered message does not block messages behind it',
      async () => {
        const transport = await newTransport();
        const type = uniqueName('type');
        const consumer = await listen(
          transport,
          { type, group: uniqueName('g') },
          (message) =>
            message.body.toString() === 'a'
              ? message.deadLetter('poison')
              : message.ack(),
        );

        await transport.send([
          outbound(type, 'a'),
          outbound(type, 'b'),
          outbound(type, 'c'),
        ]);

        await untilReceived(consumer.received, 3);
        expect(textsOf(consumer.received).sort()).toEqual(['a', 'b', 'c']);
      },
    );

    scenario('a consumer of one type never receives another type', async () => {
      const transport = await newTransport();
      const typeA = uniqueName('type-a');
      const typeB = uniqueName('type-b');
      const onA = await listen(
        transport,
        { type: typeA, group: uniqueName('g') },
        ackAll,
      );
      const onB = await listen(
        transport,
        { type: typeB, group: uniqueName('g') },
        ackAll,
      );

      await transport.send([outbound(typeB, 'for-b')]);

      await untilReceived(onB.received, 1);
      await sleep(QUIET_PERIOD_MS);
      expect(onA.received).toHaveLength(0);
    });

    scenario(
      'messages sent while the subscription is closed are delivered on resubscribe',
      async () => {
        const transport = await newTransport();
        const spec = { type: uniqueName('type'), group: uniqueName('g') };
        const before = await listen(transport, spec, ackAll);
        await before.subscription.close();

        await transport.send([outbound(spec.type, 'while-away')]);
        await sleep(QUIET_PERIOD_MS);
        const after = await listen(transport, spec, ackAll);

        await untilReceived(after.received, 1);
        expect(textsOf(after.received)).toEqual(['while-away']);
        expect(before.received).toHaveLength(0);
      },
    );

    scenario(
      'a rejecting handler is redelivered without an unhandled rejection',
      async () => {
        const transport = await newTransport();
        const type = uniqueName('type');
        const unhandled: unknown[] = [];
        const record = (reason: unknown) => unhandled.push(reason);
        process.on('unhandledRejection', record);
        try {
          const consumer = await listen(
            transport,
            { type, group: uniqueName('g') },
            async (message) => {
              if (message.attempt === 1) {
                throw new Error('handler failed');
              }
              await message.ack();
            },
          );

          await transport.send([outbound(type, 'a')]);

          await untilReceived(consumer.received, 2);
          await sleep(QUIET_PERIOD_MS);
          expect(consumer.received.map((r) => r.attempt)).toEqual([1, 2]);
          expect(unhandled).toEqual([]);
        } finally {
          process.off('unhandledRejection', record);
        }
      },
    );

    scenario('close resolves while a handler is in flight', async () => {
      const transport = await newTransport();
      const type = uniqueName('type');
      let handlerFinished = false;
      const started: string[] = [];
      await transport.subscribe(
        { type, group: uniqueName('g') },
        async (message) => {
          started.push('started');
          await sleep(IN_FLIGHT_DURATION_MS);
          await message.ack();
          handlerFinished = true;
        },
      );
      await transport.send([outbound(type, 'a')]);
      await waitFor(() => started.length === 1, timeoutMs);

      await transport.close();

      expect(handlerFinished).toBe(true);
    });
  });
}
