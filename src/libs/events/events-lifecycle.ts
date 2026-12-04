import type {
  BeforeApplicationShutdown,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { EventDispatcher } from './core/event-dispatcher';
import { OutboxRelay } from './outbox/outbox-relay';
import { EventTransport } from './transports/transport';

@Injectable()
export class EventsLifecycle
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  constructor(
    private readonly dispatcher: EventDispatcher,
    private readonly relay: OutboxRelay,
    private readonly transport: EventTransport,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.dispatcher.start();
    this.relay.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.relay.stop();
    await this.dispatcher.stop();
    await this.transport.close();
  }
}
