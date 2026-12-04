import type { EventDefinition } from './define-event';
import type { EventEnvelope } from './envelope';
import type { HandlerContext } from './on-event.decorator';

export interface RegisteredHandler {
  id: string;
  group: string;
  definition: EventDefinition;
  invoke(event: EventEnvelope, context: HandlerContext): Promise<void>;
}
