import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Injectable, Logger } from '@nestjs/common';
import * as Pulsar from 'pulsar-client';
import type { Event, EventBus } from './event-bus.';

type EventHandler<T extends Event, R = void> = (event: T) => R | Promise<R>;

@Injectable()
export class PulsarEventBus implements EventBus, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PulsarEventBus.name);
  private readonly serviceUrl =
    process.env.PULSAR_SERVICE_URL ?? 'pulsar://localhost:6650';
  private readonly topicPrefix =
    process.env.PULSAR_TOPIC_PREFIX ?? 'event-engine';
  private readonly subscriptionPrefix =
    process.env.PULSAR_SUBSCRIPTION_PREFIX ?? 'event-engine-sub';

  private client: Pulsar.Client | null = null;
  private readonly producers = new Map<string, Pulsar.Producer>();
  private readonly consumers = new Map<string, Pulsar.Consumer>();
  private readonly handlers = new Map<
    string,
    Set<EventHandler<Event, unknown>>
  >();
  private readonly consumerLoops = new Map<string, Promise<void>>();

  async onModuleInit(): Promise<void> {
    this.logger.log('Pulsar event bus ready for lazy initialization');
  }

  async onModuleDestroy(): Promise<void> {
    for (const consumer of this.consumers.values()) {
      await consumer.close();
    }
    for (const producer of this.producers.values()) {
      await producer.close();
    }
    if (this.client) {
      await this.client.close();
      this.client = null;
    }
  }

  async emit<T extends Event>(event: T): Promise<void> {
    const producer = await this.getProducer(event.name);
    await producer.send({
      data: Buffer.from(JSON.stringify(event)),
      eventTimestamp: event.timestamp.getTime(),
      properties: {
        eventName: event.name,
      },
    });
  }

  async emitAsync<T extends Event, R = void>(event: T): Promise<R[]> {
    await this.emit(event);
    return [];
  }

  onEvent<T extends Event, R = void>(
    eventName: string,
    handler: EventHandler<T, R>,
  ): () => void {
    if (!this.handlers.has(eventName)) {
      this.handlers.set(eventName, new Set());
      void this.ensureConsumerLoop(eventName);
    }

    const eventHandlers = this.handlers.get(eventName)!;
    eventHandlers.add(handler as EventHandler<Event, unknown>);

    return () => {
      eventHandlers.delete(handler as EventHandler<Event, unknown>);
    };
  }

  private async ensureClient(): Promise<Pulsar.Client> {
    if (this.client) {
      return this.client;
    }

    this.client = new Pulsar.Client({
      serviceUrl: this.serviceUrl,
      operationTimeoutSeconds: 30,
    });

    this.logger.log(`Pulsar client initialized: ${this.serviceUrl}`);
    return this.client;
  }

  private topicFor(eventName: string): string {
    return `persistent://public/default/${this.topicPrefix}.${eventName}`;
  }

  private subscriptionFor(eventName: string): string {
    return `${this.subscriptionPrefix}.${eventName}`;
  }

  private async getProducer(eventName: string): Promise<Pulsar.Producer> {
    const existing = this.producers.get(eventName);
    if (existing) {
      return existing;
    }

    const client = await this.ensureClient();
    const producer = await client.createProducer({
      topic: this.topicFor(eventName),
      producerName: `producer-${eventName}`,
    });

    this.producers.set(eventName, producer);
    return producer;
  }

  private async ensureConsumerLoop(eventName: string): Promise<void> {
    if (this.consumerLoops.has(eventName)) {
      return;
    }

    const loop = this.startConsumerLoop(eventName);
    this.consumerLoops.set(eventName, loop);
    await loop;
  }

  private async startConsumerLoop(eventName: string): Promise<void> {
    try {
      const client = await this.ensureClient();
      const consumer = await client.subscribe({
        topic: this.topicFor(eventName),
        subscription: this.subscriptionFor(eventName),
        subscriptionType: 'Shared',
      });

      this.consumers.set(eventName, consumer);
      this.logger.log(`Subscribed to Pulsar topic for event: ${eventName}`);

      for (;;) {
        const message = await consumer.receive();
        try {
          const payload = JSON.parse(message.getData().toString()) as Event;
          await this.dispatch(eventName, payload);
          void consumer.acknowledge(message);
        } catch (error) {
          this.logger.error(
            `Failed to process event ${eventName}: ${(error as Error).message}`,
          );
          consumer.negativeAcknowledge(message);
        }
      }
    } catch (error) {
      this.logger.error(
        `Pulsar consumer loop failed for ${eventName}: ${(error as Error).message}`,
      );
      throw error;
    }
  }

  private async dispatch(eventName: string, event: Event): Promise<void> {
    const eventHandlers = this.handlers.get(eventName);
    if (!eventHandlers || eventHandlers.size === 0) {
      return;
    }

    for (const handler of eventHandlers) {
      await handler(event);
    }
  }
}
