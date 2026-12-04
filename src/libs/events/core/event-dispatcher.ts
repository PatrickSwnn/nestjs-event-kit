import type {
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { EventTransport } from '../transports/transport';
import type { Subscription } from '../transports/transport';
import { HandlerDiscovery } from './handler-discovery';
import { MessageProcessor } from './message-processor';
import type { RegisteredHandler } from './registered-handler';

@Injectable()
export class EventDispatcher
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private subscriptions: Subscription[] = [];

  constructor(
    private readonly discovery: HandlerDiscovery,
    private readonly transport: EventTransport,
    private readonly processor: MessageProcessor,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const handlers = this.discovery.discover();
    this.subscriptions = await Promise.all(
      handlers.map((handler) => this.subscribe(handler)),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(this.subscriptions.map((sub) => sub.close()));
    this.subscriptions = [];
    await this.transport.close();
  }

  private subscribe(handler: RegisteredHandler): Promise<Subscription> {
    return this.transport.subscribe(
      { type: handler.definition.type, group: handler.group },
      (message) => this.processor.process(handler, message),
    );
  }
}
