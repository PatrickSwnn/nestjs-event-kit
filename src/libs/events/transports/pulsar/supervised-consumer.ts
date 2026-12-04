import { Logger } from '@nestjs/common';
import type { Consumer, Message } from 'pulsar-client';
import { sleep } from './abortable-wait';
import { describeError } from './describe-error';
import type { PulsarMessageHandler } from './pulsar-message-handler';

export interface SupervisedConsumerHooks {
  open(): Promise<Consumer>;
  handle: PulsarMessageHandler;
}

export const RECEIVE_TIMEOUT_MS = 500;
export const STARTUP_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 200;
const MAX_BACKOFF_MS = 5000;
const RECEIVE_TIMEOUT_MESSAGE = 'Failed to receive message: TimeOut';

export function backoffMs(attempt: number): number {
  return Math.min(BASE_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
}

function isReceiveTimeout(error: unknown): boolean {
  return describeError(error) === RECEIVE_TIMEOUT_MESSAGE;
}

export class SupervisedConsumer {
  private readonly logger: Logger;
  private readonly stopController = new AbortController();
  private consumer?: Consumer;
  private running?: Promise<void>;

  constructor(
    private readonly label: string,
    private readonly hooks: SupervisedConsumerHooks,
  ) {
    this.logger = new Logger(`PulsarConsumer(${label})`);
  }

  async start(): Promise<void> {
    this.consumer = await this.openBounded();
    this.running = this.supervise();
  }

  async stop(): Promise<void> {
    this.stopController.abort();
    await this.running;
    await this.closeConsumer();
  }

  private get stopped(): boolean {
    return this.stopController.signal.aborted;
  }

  private async openBounded(): Promise<Consumer> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.hooks.open();
      } catch (error) {
        if (attempt + 1 >= STARTUP_ATTEMPTS) {
          throw new Error(
            `Subscription ${this.label} failed after ${STARTUP_ATTEMPTS} attempts: ${describeError(error)}`,
          );
        }
        this.logger.warn(`Subscribe failed, retrying: ${describeError(error)}`);
        await sleep(backoffMs(attempt), this.stopController.signal);
      }
    }
  }

  private async supervise(): Promise<void> {
    while (!this.stopped) {
      try {
        await this.receiveAndHandle(this.consumer);
      } catch (error) {
        this.logger.warn(
          `Consumer loop failed, restarting: ${describeError(error)}`,
        );
        await this.reopen();
      }
    }
  }

  private async receiveAndHandle(consumer?: Consumer): Promise<void> {
    if (!consumer) {
      throw new Error('No consumer is open');
    }
    const message = await this.receive(consumer);
    if (message) {
      await this.hooks.handle(consumer, message, this.stopController.signal);
    }
  }

  private async receive(consumer: Consumer): Promise<Message | undefined> {
    try {
      return await consumer.receive(RECEIVE_TIMEOUT_MS);
    } catch (error) {
      if (isReceiveTimeout(error)) {
        return undefined;
      }
      throw error;
    }
  }

  private async reopen(): Promise<void> {
    await this.closeConsumer();
    for (let attempt = 0; !this.stopped; attempt++) {
      await sleep(backoffMs(attempt), this.stopController.signal);
      if (this.stopped) {
        return;
      }
      try {
        this.consumer = await this.hooks.open();
        return;
      } catch (error) {
        this.logger.warn(
          `Resubscribe failed, retrying: ${describeError(error)}`,
        );
      }
    }
  }

  private async closeConsumer(): Promise<void> {
    const consumer = this.consumer;
    this.consumer = undefined;
    try {
      await consumer?.close();
    } catch (error) {
      this.logger.warn(`Consumer close failed: ${describeError(error)}`);
    }
  }
}
