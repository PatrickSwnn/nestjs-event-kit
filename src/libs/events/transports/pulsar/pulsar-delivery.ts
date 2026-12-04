import type { Consumer, Message } from 'pulsar-client';
import type { InboundMessage } from '../transport';
import type { GroupTopics } from './pulsar-naming';
import {
  ATTEMPT_PROPERTY,
  DEAD_LETTER_REASON_PROPERTY,
  NOT_BEFORE_PROPERTY,
  attemptOf,
  userHeaders,
} from './pulsar-properties';
import type { PulsarPublisher } from './pulsar-publisher';

export interface PulsarDeliveryInput {
  message: Message;
  consumer: Consumer;
  publisher: PulsarPublisher;
  topics: GroupTopics;
}

type SettlementState = 'open' | 'settling' | 'settled';

export class PulsarDelivery implements InboundMessage {
  readonly body: Buffer;
  readonly headers: Record<string, string>;
  readonly attempt: number;
  private state: SettlementState = 'open';

  constructor(private readonly input: PulsarDeliveryInput) {
    const { message } = input;
    this.body = message.getData();
    this.headers = userHeaders(message.getProperties());
    this.attempt = attemptOf(
      message.getProperties(),
      message.getRedeliveryCount(),
    );
  }

  get isSettled(): boolean {
    return this.state === 'settled';
  }

  ack(): Promise<void> {
    return this.settle(() => this.acknowledge());
  }

  retry(delayMs: number): Promise<void> {
    return this.settle(async () => {
      await this.republish({
        topic: this.input.topics.retry,
        properties: {
          ...this.headers,
          [ATTEMPT_PROPERTY]: String(this.attempt + 1),
          [NOT_BEFORE_PROPERTY]: String(Date.now() + delayMs),
        },
        deliverAfterMs: delayMs,
      });
      await this.acknowledge();
    });
  }

  deadLetter(reason: string): Promise<void> {
    return this.settle(async () => {
      await this.republish({
        topic: this.input.topics.deadLetter,
        properties: { ...this.headers, [DEAD_LETTER_REASON_PROPERTY]: reason },
      });
      await this.acknowledge();
    });
  }

  private republish(target: {
    topic: string;
    properties: Record<string, string>;
    deliverAfterMs?: number;
  }): Promise<void> {
    return this.input.publisher.publish({
      ...target,
      body: this.body,
      key: this.input.message.getPartitionKey() || undefined,
    });
  }

  private async acknowledge(): Promise<void> {
    await this.input.consumer.acknowledge(this.input.message);
  }

  private async settle(action: () => Promise<void>): Promise<void> {
    if (this.state !== 'open') {
      throw new Error('Message was already settled');
    }
    this.state = 'settling';
    try {
      await action();
      this.state = 'settled';
    } catch (error) {
      this.state = 'open';
      throw error;
    }
  }
}
