import { EventTransport } from '../transport';
import type {
  MessageHandler,
  OutboundMessage,
  Subscription,
  SubscriptionSpec,
} from '../transport';
import { GroupQueue } from './group-queue';
import type { DeadLetterRecord } from './group-queue';

export { UNSETTLED_REDELIVERY_DELAY_MS } from './group-queue';

export interface InMemoryTransportOptions {
  duplicateDeliveries?: boolean;
}

const FIRST_ATTEMPT = 1;

export class InMemoryTransport extends EventTransport {
  private readonly groupsByType = new Map<string, Map<string, GroupQueue>>();
  private closed = false;

  constructor(private readonly options: InMemoryTransportOptions = {}) {
    super();
  }

  async send(messages: OutboundMessage[]): Promise<void> {
    this.assertOpen();
    messages.forEach((message) => this.route(message));
  }

  async subscribe(
    spec: SubscriptionSpec,
    onMessage: MessageHandler,
  ): Promise<Subscription> {
    this.assertOpen();
    const queue = this.findOrCreateGroup(spec);
    if (queue.hasConsumer) {
      throw new Error(`Group ${spec.group} already has a consumer`);
    }
    return queue.attach(onMessage);
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(this.allGroups().map((queue) => queue.stop()));
  }

  deadLettersOf(type: string, group: string): ReadonlyArray<DeadLetterRecord> {
    return this.groupsByType.get(type)?.get(group)?.recordedDeadLetters ?? [];
  }

  private route(message: OutboundMessage): void {
    const groups = this.groupsByType.get(message.type)?.values() ?? [];
    for (const queue of groups) {
      this.enqueueCopies(queue, message);
    }
  }

  private enqueueCopies(queue: GroupQueue, message: OutboundMessage): void {
    const copies = this.options.duplicateDeliveries ? 2 : 1;
    for (let copy = 0; copy < copies; copy++) {
      queue.enqueue({
        body: Buffer.from(message.body),
        headers: { ...message.headers },
        attempt: FIRST_ATTEMPT,
      });
    }
  }

  private findOrCreateGroup(spec: SubscriptionSpec): GroupQueue {
    const groups = this.groupsByType.get(spec.type) ?? new Map();
    this.groupsByType.set(spec.type, groups);
    const queue = groups.get(spec.group) ?? new GroupQueue();
    groups.set(spec.group, queue);
    return queue;
  }

  private allGroups(): GroupQueue[] {
    return [...this.groupsByType.values()].flatMap((groups) => [
      ...groups.values(),
    ]);
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error('Transport is closed');
    }
  }
}
