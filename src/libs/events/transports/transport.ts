export interface OutboundMessage {
  type: string;
  key?: string;
  body: Buffer;
  headers: Record<string, string>;
}

export interface SubscriptionSpec {
  type: string;
  group: string;
}

export interface InboundMessage {
  body: Buffer;
  headers: Record<string, string>;
  attempt: number;
  ack(): Promise<void>;
  retry(delayMs: number): Promise<void>;
  deadLetter(reason: string): Promise<void>;
}

export interface Subscription {
  close(): Promise<void>;
}

export type MessageHandler = (message: InboundMessage) => Promise<void>;

export abstract class EventTransport {
  abstract send(messages: OutboundMessage[]): Promise<void>;
  abstract subscribe(
    spec: SubscriptionSpec,
    onMessage: MessageHandler,
  ): Promise<Subscription>;
  abstract close(): Promise<void>;
}
