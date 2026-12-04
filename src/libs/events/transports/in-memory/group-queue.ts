import type { MessageHandler, Subscription } from '../transport';
import { Delivery } from './delivery';
import type { DeliveryOutcomes, QueuedMessage } from './delivery';

export const UNSETTLED_REDELIVERY_DELAY_MS = 1000;

export interface DeadLetterRecord {
  body: Buffer;
  headers: Record<string, string>;
  reason: string;
}

export class GroupQueue {
  private readonly ready: QueuedMessage[] = [];
  private readonly deadLetters: DeadLetterRecord[] = [];
  private readonly retryTimers = new Set<NodeJS.Timeout>();
  private consumer?: MessageHandler;
  private inFlight?: Promise<void>;
  private pendingPump?: NodeJS.Immediate;
  private stopped = false;

  private readonly outcomes: DeliveryOutcomes = {
    retry: (message, delayMs) => this.scheduleRetry(message, delayMs),
    deadLetter: (message, reason) => this.recordDeadLetter(message, reason),
  };

  get recordedDeadLetters(): ReadonlyArray<DeadLetterRecord> {
    return [...this.deadLetters];
  }

  get hasConsumer(): boolean {
    return this.consumer !== undefined;
  }

  enqueue(message: QueuedMessage): void {
    this.ready.push(message);
    this.schedulePump();
  }

  attach(onMessage: MessageHandler): Subscription {
    this.consumer = onMessage;
    this.schedulePump();
    return { close: () => this.detach(onMessage) };
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.retryTimers.forEach((timer) => clearTimeout(timer));
    this.retryTimers.clear();
    clearImmediate(this.pendingPump);
    await this.inFlight;
  }

  private async detach(onMessage: MessageHandler): Promise<void> {
    if (this.consumer === onMessage) {
      this.consumer = undefined;
    }
    await this.inFlight;
  }

  private schedulePump(): void {
    const isPumpNeeded =
      this.pendingPump === undefined &&
      this.inFlight === undefined &&
      this.ready.length > 0;
    if (!isPumpNeeded || !this.isDeliverable()) {
      return;
    }
    this.pendingPump = setImmediate(() => {
      this.pendingPump = undefined;
      this.deliverNext();
    });
  }

  private isDeliverable(): boolean {
    return !this.stopped && this.consumer !== undefined;
  }

  private deliverNext(): void {
    const consumer = this.consumer;
    const message = this.ready[0];
    if (this.stopped || !consumer || !message) {
      return;
    }
    this.ready.shift();
    this.inFlight = this.deliver(consumer, message).then(() => {
      this.inFlight = undefined;
      this.schedulePump();
    });
  }

  private async deliver(
    onMessage: MessageHandler,
    message: QueuedMessage,
  ): Promise<void> {
    const delivery = new Delivery(message, this.outcomes);
    await Promise.resolve()
      .then(() => onMessage(delivery))
      .catch(ignoreHandlerFailure);
    if (delivery.abandonIfUnsettled()) {
      this.scheduleRetry(message, UNSETTLED_REDELIVERY_DELAY_MS);
    }
  }

  private scheduleRetry(message: QueuedMessage, delayMs: number): void {
    if (this.stopped) {
      return;
    }
    const redelivery = { ...message, attempt: message.attempt + 1 };
    const deadline = performance.now() + delayMs;
    this.armRetryTimer(redelivery, deadline);
  }

  private armRetryTimer(message: QueuedMessage, deadline: number): void {
    const remainingMs = Math.max(deadline - performance.now(), 0);
    const timer = setTimeout(() => {
      this.retryTimers.delete(timer);
      this.onRetryTimer(message, deadline);
    }, remainingMs);
    this.retryTimers.add(timer);
  }

  private onRetryTimer(message: QueuedMessage, deadline: number): void {
    if (performance.now() < deadline) {
      this.armRetryTimer(message, deadline);
      return;
    }
    this.enqueue(message);
  }

  private recordDeadLetter(message: QueuedMessage, reason: string): void {
    this.deadLetters.push({
      body: message.body,
      headers: message.headers,
      reason,
    });
  }
}

function ignoreHandlerFailure(): void {
  return undefined;
}
