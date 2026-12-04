import { Injectable } from '@nestjs/common';
import type { Event, EventBus } from './event-bus.';
import { EventEmitter2 } from '@nestjs/event-emitter';

@Injectable()
export class InMemoryEventBus implements EventBus {
  constructor(private readonly eventEmitter: EventEmitter2) {}

  async emit<T extends Event>(event: T): Promise<void> {
    this.eventEmitter.emit(event.name, event);
  }

  async emitAsync<T extends Event, R = void>(event: T): Promise<R[]> {
    return this.eventEmitter.emitAsync(event.name, event);
  }

  onEvent<T extends Event, R = void>(
    eventName: string,
    handler: (event: T) => R | Promise<R>,
  ): () => void {
    const listener = (event: T) => void handler(event);
    this.eventEmitter.on(eventName, listener);
    return () => this.eventEmitter.off(eventName, listener);
  }
}
