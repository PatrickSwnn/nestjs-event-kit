import 'reflect-metadata';
import type { TransactionClient } from '../../database/transaction-client';
import type { EventDefinition, PayloadOf } from './define-event';
import type { EventEnvelope } from './envelope';

export interface HandlerContext {
  tx: TransactionClient;
  attempt: number;
}

export interface OnEventOptions {
  group?: string;
}

export interface OnEventMetadata {
  definition: EventDefinition;
  group?: string;
}

export const ON_EVENT_METADATA = Symbol('events:on-event');

export function OnEvent<TDefinition extends EventDefinition>(
  definition: TDefinition,
  options: OnEventOptions = {},
): MethodDecorator {
  const metadata: OnEventMetadata = { definition, group: options.group };
  return (_target, _key, descriptor) => {
    Reflect.defineMetadata(ON_EVENT_METADATA, metadata, descriptor.value!);
  };
}

export type EventHandlerMethod<TDefinition extends EventDefinition> = (
  event: EventEnvelope<PayloadOf<TDefinition>>,
  context: HandlerContext,
) => Promise<void>;
