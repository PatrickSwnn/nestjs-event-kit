import {
  runTransportConformance,
  waitFor,
} from '../../testing/transport-conformance';
import type { InboundMessage } from '../transport';
import { InMemoryTransport } from './in-memory.transport';
import type { InMemoryTransportOptions } from './in-memory.transport';

runTransportConformance('in-memory', {
  createTransport: async () => new InMemoryTransport(),
  readDeadLetters: async (transport, spec) =>
    (transport as InMemoryTransport)
      .deadLettersOf(spec.type, spec.group)
      .map(({ body, reason }) => ({ body, reason })),
});

describe('InMemoryTransport', () => {
  const SPEC = { type: 'user.signed_up', group: 'welcome' };
  const WAIT_MS = 2000;
  const message = { type: SPEC.type, body: Buffer.from('a'), headers: {} };
  let transport: InMemoryTransport;

  function create(options?: InMemoryTransportOptions): InMemoryTransport {
    transport = new InMemoryTransport(options);
    return transport;
  }

  afterEach(async () => {
    await transport.close();
  });

  it('drops messages of a type that has no groups', async () => {
    create();

    await expect(transport.send([message])).resolves.toBeUndefined();
    expect(transport.deadLettersOf(SPEC.type, SPEC.group)).toEqual([]);
  });

  it('delivers every message twice with duplicateDeliveries', async () => {
    create({ duplicateDeliveries: true });
    const received: string[] = [];
    await transport.subscribe(SPEC, async (inbound) => {
      received.push(inbound.body.toString());
      await inbound.ack();
    });

    await transport.send([message]);

    await waitFor(() => received.length === 2, WAIT_MS);
    expect(received).toEqual(['a', 'a']);
  });

  it('throws when a delivery is settled twice', async () => {
    create();
    let secondSettlements: PromiseSettledResult<void>[] = [];
    await transport.subscribe(SPEC, async (inbound) => {
      await inbound.ack();
      secondSettlements = await Promise.allSettled([
        inbound.ack(),
        inbound.retry(10),
        inbound.deadLetter('x'),
      ]);
    });

    await transport.send([message]);

    await waitFor(() => secondSettlements.length === 3, WAIT_MS);
    expect(secondSettlements.map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
      'rejected',
    ]);
  });

  it('does not call a handler synchronously inside send', async () => {
    create();
    const handler = jest.fn(async (inbound: InboundMessage) => inbound.ack());
    await transport.subscribe(SPEC, handler);

    const sending = transport.send([message]);

    expect(handler).not.toHaveBeenCalled();
    await sending;
    expect(handler).not.toHaveBeenCalled();
    await waitFor(() => handler.mock.calls.length === 1, WAIT_MS);
  });

  it('redelivers a handler that resolves without settling', async () => {
    create();
    const attempts: number[] = [];
    await transport.subscribe(SPEC, async (inbound) => {
      attempts.push(inbound.attempt);
      if (inbound.attempt > 1) {
        await inbound.ack();
      }
    });

    await transport.send([message]);

    await waitFor(() => attempts.length === 2, WAIT_MS * 2);
    expect(attempts).toEqual([1, 2]);
  });

  it('rejects a second consumer on a group that already has one', async () => {
    create();
    await transport.subscribe(SPEC, async (inbound) => inbound.ack());

    await expect(
      transport.subscribe(SPEC, async (inbound) => inbound.ack()),
    ).rejects.toThrow('already has a consumer');
  });

  it('rejects sends after close', async () => {
    create();
    await transport.close();

    await expect(transport.send([message])).rejects.toThrow('closed');
  });
});
