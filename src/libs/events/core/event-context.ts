import { AsyncLocalStorage } from 'node:async_hooks';

export interface EventContext {
  correlationId: string;
  causationId?: string;
}

const storage = new AsyncLocalStorage<EventContext>();

export function runInEventContext<TResult>(
  context: EventContext,
  fn: () => TResult,
): TResult {
  return storage.run(context, fn);
}

export function currentEventContext(): EventContext | undefined {
  return storage.getStore();
}
