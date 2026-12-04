import { Logger } from '@nestjs/common';
import { Client, LogLevel } from 'pulsar-client';
import type { ConsumerConfig } from 'pulsar-client';
import { EventTransport } from '../transport';
import type {
  MessageHandler,
  OutboundMessage,
  Subscription,
  SubscriptionSpec,
} from '../transport';
import { groupTopicsFor, topicFor } from './pulsar-naming';
import type { GroupTopics } from './pulsar-naming';
import { createMessageHandler } from './pulsar-message-handler';
import type { PulsarTransportOptions } from './pulsar-options';
import { PulsarPublisher } from './pulsar-publisher';
import { SupervisedConsumer } from './supervised-consumer';

const NACK_REDELIVER_TIMEOUT_MS = 1000;
const logger = new Logger('PulsarClient');

function forwardClientLog(
  level: LogLevel,
  _file: string,
  _line: number,
  message: string,
): void {
  if (level >= LogLevel.WARN) {
    logger.warn(message);
  } else {
    logger.debug(message);
  }
}

function consumerConfigFor(group: string, topics: GroupTopics): ConsumerConfig {
  return {
    topics: [topics.main, topics.retry],
    subscription: group,
    subscriptionType: 'Shared',
    subscriptionInitialPosition: 'Earliest',
    nAckRedeliverTimeoutMs: NACK_REDELIVER_TIMEOUT_MS,
  };
}

export class PulsarTransport extends EventTransport {
  private readonly client: Client;
  private readonly publisher: PulsarPublisher;
  private readonly consumers = new Set<SupervisedConsumer>();
  private closing?: Promise<void>;

  constructor(private readonly options: PulsarTransportOptions) {
    super();
    this.client = new Client({
      serviceUrl: options.serviceUrl,
      log: forwardClientLog,
      logLevel: LogLevel.WARN,
    });
    this.publisher = new PulsarPublisher(this.client);
  }

  async send(messages: OutboundMessage[]): Promise<void> {
    this.assertOpen();
    await Promise.all(messages.map((message) => this.publish(message)));
  }

  async subscribe(
    spec: SubscriptionSpec,
    onMessage: MessageHandler,
  ): Promise<Subscription> {
    this.assertOpen();
    const topics = groupTopicsFor(this.options, spec);
    const consumer = new SupervisedConsumer(`${topics.main}/${spec.group}`, {
      open: () => this.client.subscribe(consumerConfigFor(spec.group, topics)),
      handle: createMessageHandler(onMessage, this.publisher, topics),
    });
    await consumer.start();
    if (this.closing) {
      await consumer.stop();
      throw new Error('Transport is closed');
    }
    this.consumers.add(consumer);
    return { close: () => this.release(consumer) };
  }

  close(): Promise<void> {
    this.closing ??= this.shutdown();
    return this.closing;
  }

  private publish(message: OutboundMessage): Promise<void> {
    return this.publisher.publish({
      topic: topicFor(this.options, message.type),
      body: message.body,
      key: message.key,
      properties: message.headers,
    });
  }

  private async release(consumer: SupervisedConsumer): Promise<void> {
    this.consumers.delete(consumer);
    await consumer.stop();
  }

  private async shutdown(): Promise<void> {
    await Promise.all([...this.consumers].map((c) => this.release(c)));
    await this.publisher.close();
    await this.client.close();
  }

  private assertOpen(): void {
    if (this.closing) {
      throw new Error('Transport is closed');
    }
  }
}
