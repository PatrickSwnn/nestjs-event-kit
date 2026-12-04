import type { InboundMessage } from '../transport';

export interface QueuedMessage {
  body: Buffer;
  headers: Record<string, string>;
  attempt: number;
}

export interface DeliveryOutcomes {
  retry(message: QueuedMessage, delayMs: number): void;
  deadLetter(message: QueuedMessage, reason: string): void;
}

export class Delivery implements InboundMessage {
  private settled = false;

  constructor(
    private readonly message: QueuedMessage,
    private readonly outcomes: DeliveryOutcomes,
  ) {}

  get body(): Buffer {
    return this.message.body;
  }

  get headers(): Record<string, string> {
    return this.message.headers;
  }

  get attempt(): number {
    return this.message.attempt;
  }

  async ack(): Promise<void> {
    this.settle();
  }

  async retry(delayMs: number): Promise<void> {
    this.settle();
    this.outcomes.retry(this.message, delayMs);
  }

  async deadLetter(reason: string): Promise<void> {
    this.settle();
    this.outcomes.deadLetter(this.message, reason);
  }

  abandonIfUnsettled(): boolean {
    const wasUnsettled = !this.settled;
    this.settled = true;
    return wasUnsettled;
  }

  private settle(): void {
    if (this.settled) {
      throw new Error('Message was already settled');
    }
    this.settled = true;
  }
}
