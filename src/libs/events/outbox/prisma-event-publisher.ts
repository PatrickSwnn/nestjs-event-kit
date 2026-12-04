import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../../generated/prisma/client';
import type { EventDefinition, PayloadOf } from '../core/define-event';
import { encodeEnvelope } from '../core/envelope';
import type { EventEnvelope } from '../core/envelope';
import { InvalidEventPayloadError } from '../core/errors';
import { currentEventContext } from '../core/event-context';
import { EventPublisher } from '../core/event-publisher';
import type { PublishOptions } from '../core/event-publisher';
import { EVENTS_OPTIONS, EventsModuleOptions } from '../core/events-options';

@Injectable()
export class PrismaEventPublisher extends EventPublisher {
  constructor(
    @Inject(EVENTS_OPTIONS) private readonly options: EventsModuleOptions,
  ) {
    super();
  }

  async publish<TDefinition extends EventDefinition>(
    definition: TDefinition,
    payload: PayloadOf<TDefinition>,
    options: PublishOptions,
  ): Promise<EventEnvelope<PayloadOf<TDefinition>>> {
    assertValidPayload(definition, payload);
    const envelope = this.buildEnvelope(definition, payload, options);
    await options.tx.outboxEvent.create({
      data: {
        id: envelope.id,
        type: envelope.type,
        version: envelope.version,
        partitionKey: envelope.partitionKey,
        envelope: toJsonObject(envelope),
      },
    });
    return envelope;
  }

  private buildEnvelope<TDefinition extends EventDefinition>(
    definition: TDefinition,
    payload: PayloadOf<TDefinition>,
    options: PublishOptions,
  ): EventEnvelope<PayloadOf<TDefinition>> {
    const id = randomUUID();
    const context = currentEventContext();
    return {
      id,
      type: definition.type,
      version: definition.version,
      occurredAt: new Date().toISOString(),
      source: this.options.source,
      correlationId: context?.correlationId ?? id,
      causationId: context?.causationId,
      partitionKey: options.partitionKey,
      payload,
    };
  }
}

function assertValidPayload(
  definition: EventDefinition,
  payload: unknown,
): void {
  const result = definition.schema.safeParse(payload);
  if (!result.success) {
    throw new InvalidEventPayloadError(definition.type, result.error.message);
  }
}

function toJsonObject(envelope: EventEnvelope): Prisma.InputJsonObject {
  return JSON.parse(encodeEnvelope(envelope).toString('utf8'));
}
