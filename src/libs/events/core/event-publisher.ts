import type { TransactionClient } from '../../database/transaction-client';
import type { EventDefinition, PayloadOf } from './define-event';
import type { EventEnvelope } from './envelope';

export interface PublishOptions {
  tx: TransactionClient;
  partitionKey?: string;
}

export abstract class EventPublisher {
  abstract publish<TDefinition extends EventDefinition>(
    definition: TDefinition,
    payload: PayloadOf<TDefinition>,
    options: PublishOptions,
  ): Promise<EventEnvelope<PayloadOf<TDefinition>>>;
}
