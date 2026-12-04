import { Injectable } from '@nestjs/common';
import { EventTransport } from '../transports/transport';
import type { Subscription } from '../transports/transport';
import { HandlerDiscovery } from './handler-discovery';
import { MessageProcessor } from './message-processor';
import type { RegisteredHandler } from './registered-handler';

@Injectable()
export class EventDispatcher {
  private subscriptions: Subscription[] = [];

  constructor(
    private readonly discovery: HandlerDiscovery,
    private readonly transport: EventTransport,
    private readonly processor: MessageProcessor,
  ) {}

  async start(): Promise<void> {
    const handlers = this.discovery.discover();
    this.subscriptions = await Promise.all(
      handlers.map((handler) => this.subscribe(handler)),
    );
  }

  async stop(): Promise<void> {
    await Promise.all(this.subscriptions.map((sub) => sub.close()));
    this.subscriptions = [];
  }

  private subscribe(handler: RegisteredHandler): Promise<Subscription> {
    return this.transport.subscribe(
      { type: handler.definition.type, group: handler.group },
      (message) => this.processor.process(handler, message),
    );
  }
}
