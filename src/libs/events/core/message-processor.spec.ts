import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type { InboundMessage } from '../transports/transport';
import { defineEvent } from './define-event';
import { encodeEnvelope } from './envelope';
import type { EventEnvelope } from './envelope';
import { NonRetryableError } from './errors';
import { currentEventContext } from './event-context';
import { Inbox } from './inbox';
import type { InboxReceipt, InboxResult } from './inbox';
import { MessageProcessor } from './message-processor';
import type { RegisteredHandler } from './registered-handler';
import type { TransactionClient } from '../../database/transaction-client';

const Greeted = defineEvent({
  type: 'greeted',
  version: 1,
  schema: z.object({ name: z.string() }),
});

const RETRY_POLICY = { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 100 };

class FakeInbox extends Inbox {
  readonly tx = {} as TransactionClient;
  result: InboxResult | Error = 'processed';

  async runOnce(
    _receipt: InboxReceipt,
    work: (tx: TransactionClient) => Promise<void>,
  ): Promise<InboxResult> {
    if (this.result instanceof Error) {
      throw this.result;
    }
    if (this.result === 'processed') {
      await work(this.tx);
    }
    return this.result;
  }
}

class FakeMessage implements InboundMessage {
  readonly settlements: string[] = [];
  headers = {};

  constructor(
    readonly body: Buffer,
    readonly attempt = 1,
  ) {}

  async ack(): Promise<void> {
    this.settlements.push('ack');
  }

  async retry(delayMs: number): Promise<void> {
    this.settlements.push(`retry:${delayMs > 0}`);
  }

  async deadLetter(reason: string): Promise<void> {
    this.settlements.push(`deadLetter:${reason}`);
  }
}

function envelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    id: 'event-1',
    type: 'greeted',
    version: 1,
    occurredAt: '2026-12-04T10:00:00.000Z',
    source: 'test',
    correlationId: 'correlation-1',
    payload: { name: 'Ada' },
    ...overrides,
  };
}

function messageOf(event: EventEnvelope, attempt = 1): FakeMessage {
  return new FakeMessage(encodeEnvelope(event), attempt);
}

describe('MessageProcessor', () => {
  beforeAll(() => Logger.overrideLogger(false));

  let inbox: FakeInbox;
  let processor: MessageProcessor;
  let invoke: jest.Mock;
  let handler: RegisteredHandler;

  beforeEach(() => {
    inbox = new FakeInbox();
    processor = new MessageProcessor(inbox, RETRY_POLICY);
    invoke = jest.fn().mockResolvedValue(undefined);
    handler = {
      id: 'Greeter.greet',
      group: 'test.Greeter.greet',
      definition: Greeted,
      invoke,
    };
  });

  it('runs the handler and acks a new event', async () => {
    const message = messageOf(envelope());

    await processor.process(handler, message);

    expect(message.settlements).toEqual(['ack']);
    expect(invoke).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'event-1' }),
      { tx: inbox.tx, attempt: 1 },
    );
  });

  it('acks a duplicate without running the handler', async () => {
    inbox.result = 'duplicate';
    const message = messageOf(envelope());

    await processor.process(handler, message);

    expect(message.settlements).toEqual(['ack']);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('runs the handler inside the event context', async () => {
    let seen: ReturnType<typeof currentEventContext>;
    invoke.mockImplementation(async () => {
      seen = currentEventContext();
    });

    await processor.process(handler, messageOf(envelope()));

    expect(seen).toEqual({
      correlationId: 'correlation-1',
      causationId: 'event-1',
    });
  });

  it.each([
    ['undecodable', Buffer.from('not json'), 'deadLetter:undecodable'],
    [
      'a different type',
      encodeEnvelope(envelope({ type: 'other' })),
      'deadLetter:unexpected-type',
    ],
    [
      'a different version',
      encodeEnvelope(envelope({ version: 2 })),
      'deadLetter:unsupported-version',
    ],
    [
      'an invalid payload',
      encodeEnvelope(envelope({ payload: { name: 5 } })),
      'deadLetter:invalid-payload',
    ],
  ])(
    'dead-letters %s without running the handler',
    async (_, body, expected) => {
      const message = new FakeMessage(body);

      await processor.process(handler, message);

      expect(message.settlements).toEqual([expected]);
      expect(invoke).not.toHaveBeenCalled();
    },
  );

  it('dead-letters a NonRetryableError', async () => {
    invoke.mockRejectedValue(new NonRetryableError('bad input'));
    const message = messageOf(envelope());

    await processor.process(handler, message);

    expect(message.settlements).toEqual([
      'deadLetter:non-retryable: bad input',
    ]);
  });

  it('retries a failure before the last attempt', async () => {
    invoke.mockRejectedValue(new Error('boom'));
    const message = messageOf(envelope(), RETRY_POLICY.maxAttempts - 1);

    await processor.process(handler, message);

    expect(message.settlements).toEqual(['retry:true']);
  });

  it('dead-letters as exhausted on the last attempt', async () => {
    invoke.mockRejectedValue(new Error('boom'));
    const message = messageOf(envelope(), RETRY_POLICY.maxAttempts);

    await processor.process(handler, message);

    expect(message.settlements).toEqual(['deadLetter:exhausted: boom']);
  });

  it('retries when the inbox itself fails', async () => {
    inbox.result = new Error('database down');
    const message = messageOf(envelope());

    await processor.process(handler, message);

    expect(message.settlements).toEqual(['retry:true']);
  });

  it('never rejects when settling fails', async () => {
    const message = messageOf(envelope());
    message.ack = () => Promise.reject(new Error('broker gone'));

    await expect(processor.process(handler, message)).resolves.toBeUndefined();
  });

  it('never rejects on an unexpected failure', async () => {
    const message = messageOf(envelope(), 0);
    invoke.mockRejectedValue(new Error('boom'));

    await expect(processor.process(handler, message)).resolves.toBeUndefined();
  });
});
