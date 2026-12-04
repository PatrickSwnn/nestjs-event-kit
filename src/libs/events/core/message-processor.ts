import { Logger } from '@nestjs/common';
import type { EventEnvelope } from './envelope';
import { decodeEnvelope } from './envelope';
import { NonRetryableError, UndecodableEventError } from './errors';
import { runInEventContext } from './event-context';
import type { Inbox } from './inbox';
import type { RegisteredHandler } from './registered-handler';
import { computeRetryDelayMs } from './retry-policy';
import type { RetryPolicy } from './retry-policy';
import type { InboundMessage } from '../transports/transport';

type Settlement =
  | { kind: 'ack'; outcome: 'processed' | 'duplicate' }
  | { kind: 'retry'; delayMs: number }
  | { kind: 'deadLetter'; reason: string };

type Validation =
  | { valid: true; event: EventEnvelope }
  | { valid: false; reason: string };

const UNKNOWN = 'unknown';

export class MessageProcessor {
  private readonly logger = new Logger(MessageProcessor.name);

  constructor(
    private readonly inbox: Inbox,
    private readonly retryPolicy: RetryPolicy,
  ) {}

  async process(
    handler: RegisteredHandler,
    message: InboundMessage,
  ): Promise<void> {
    try {
      await this.handle(handler, message);
    } catch (error) {
      this.logger.error(
        `Unexpected failure processing message for ${handler.group}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async handle(
    handler: RegisteredHandler,
    message: InboundMessage,
  ): Promise<void> {
    const startedAt = Date.now();
    const decoded = tryDecode(message.body);
    const settlement = await this.decide(handler, message, decoded);
    await this.settle(message, settlement);
    this.logger.log(
      JSON.stringify({
        eventId: decoded?.id ?? UNKNOWN,
        type: decoded?.type ?? UNKNOWN,
        group: handler.group,
        attempt: message.attempt,
        outcome: describe(settlement),
        durationMs: Date.now() - startedAt,
      }),
    );
  }

  private async decide(
    handler: RegisteredHandler,
    message: InboundMessage,
    decoded: EventEnvelope | undefined,
  ): Promise<Settlement> {
    if (!decoded) {
      return { kind: 'deadLetter', reason: 'undecodable' };
    }
    const validation = validate(decoded, handler);
    if (!validation.valid) {
      return { kind: 'deadLetter', reason: validation.reason };
    }
    return this.run(handler, validation.event, message.attempt);
  }

  private async run(
    handler: RegisteredHandler,
    event: EventEnvelope,
    attempt: number,
  ): Promise<Settlement> {
    try {
      const outcome = await this.inbox.runOnce(
        { eventId: event.id, handlerId: handler.id },
        (tx) =>
          runInEventContext(
            { correlationId: event.correlationId, causationId: event.id },
            () => handler.invoke(event, { tx, attempt }),
          ),
      );
      return { kind: 'ack', outcome };
    } catch (error) {
      return this.settlementForFailure(error, attempt);
    }
  }

  private settlementForFailure(error: unknown, attempt: number): Settlement {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof NonRetryableError) {
      return { kind: 'deadLetter', reason: `non-retryable: ${message}` };
    }
    if (attempt < this.retryPolicy.maxAttempts) {
      return {
        kind: 'retry',
        delayMs: computeRetryDelayMs(attempt, this.retryPolicy),
      };
    }
    return { kind: 'deadLetter', reason: `exhausted: ${message}` };
  }

  private async settle(
    message: InboundMessage,
    settlement: Settlement,
  ): Promise<void> {
    try {
      await applySettlement(message, settlement);
    } catch (error) {
      this.logger.error(
        `Failed to settle message as ${describe(settlement)}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}

function applySettlement(
  message: InboundMessage,
  settlement: Settlement,
): Promise<void> {
  switch (settlement.kind) {
    case 'ack':
      return message.ack();
    case 'retry':
      return message.retry(settlement.delayMs);
    case 'deadLetter':
      return message.deadLetter(settlement.reason);
  }
}

function describe(settlement: Settlement): string {
  switch (settlement.kind) {
    case 'ack':
      return settlement.outcome;
    case 'retry':
      return `retry in ${Math.round(settlement.delayMs)}ms`;
    case 'deadLetter':
      return `dead-lettered: ${settlement.reason}`;
  }
}

function tryDecode(body: Buffer): EventEnvelope | undefined {
  try {
    return decodeEnvelope(body);
  } catch (error) {
    if (error instanceof UndecodableEventError) {
      return undefined;
    }
    throw error;
  }
}

function validate(
  event: EventEnvelope,
  handler: RegisteredHandler,
): Validation {
  const { definition } = handler;
  if (event.type !== definition.type) {
    return { valid: false, reason: 'unexpected-type' };
  }
  if (event.version !== definition.version) {
    return { valid: false, reason: 'unsupported-version' };
  }
  const payload = definition.schema.safeParse(event.payload);
  if (!payload.success) {
    return { valid: false, reason: 'invalid-payload' };
  }
  return { valid: true, event: { ...event, payload: payload.data } };
}
