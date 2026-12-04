import type { Client, Producer } from 'pulsar-client';

export interface PulsarOutbound {
  topic: string;
  body: Buffer;
  key?: string;
  properties: Record<string, string>;
  deliverAfterMs?: number;
}

export class PulsarPublisher {
  private readonly producers = new Map<string, Promise<Producer>>();

  constructor(private readonly client: Pick<Client, 'createProducer'>) {}

  async publish(message: PulsarOutbound): Promise<void> {
    const producer = await this.producerFor(message.topic);
    await producer.send({
      data: message.body,
      partitionKey: message.key,
      properties: message.properties,
      deliverAfter: message.deliverAfterMs,
    });
  }

  async close(): Promise<void> {
    const pending = [...this.producers.values()];
    this.producers.clear();
    const settled = await Promise.allSettled(pending);
    await Promise.allSettled(
      settled.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value.close()] : [],
      ),
    );
  }

  private producerFor(topic: string): Promise<Producer> {
    const cached = this.producers.get(topic);
    if (cached) {
      return cached;
    }
    const created = this.client.createProducer({ topic });
    this.producers.set(topic, created);
    created.catch(() => this.forget(topic, created));
    return created;
  }

  private forget(topic: string, producer: Promise<Producer>): void {
    if (this.producers.get(topic) === producer) {
      this.producers.delete(topic);
    }
  }
}
