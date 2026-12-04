export interface EventBus {
  emit<T extends Event>(event: T): Promise<void>;

  emitAsync<T extends Event, R = void>(event: T): Promise<R[]>;

  onEvent<T extends Event, R = void>(
    eventName: string,
    handler: (event: T) => R | Promise<R>,
  ): () => void;
}

export interface Event {
  name: string;
  payload: unknown;
  timestamp: Date;
}
