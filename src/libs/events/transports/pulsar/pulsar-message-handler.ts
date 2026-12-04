import { Logger } from '@nestjs/common';
import type { Consumer, Message } from 'pulsar-client';
import type { MessageHandler } from '../transport';
import { waitUntil } from './abortable-wait';
import { describeError } from './describe-error';
import { PulsarDelivery } from './pulsar-delivery';
import type { GroupTopics } from './pulsar-naming';
import { notBeforeOf } from './pulsar-properties';
import type { PulsarPublisher } from './pulsar-publisher';

export type PulsarMessageHandler = (
  consumer: Consumer,
  message: Message,
  signal: AbortSignal,
) => Promise<void>;

const logger = new Logger('PulsarMessageHandler');

async function runHandler(
  onMessage: MessageHandler,
  delivery: PulsarDelivery,
): Promise<void> {
  try {
    await onMessage(delivery);
  } catch (error) {
    logger.warn(
      `Handler failed, message will be redelivered: ${describeError(error)}`,
    );
  }
}

export function createMessageHandler(
  onMessage: MessageHandler,
  publisher: PulsarPublisher,
  topics: GroupTopics,
): PulsarMessageHandler {
  return async (consumer, message, signal) => {
    const notBefore = notBeforeOf(message.getProperties());
    if (notBefore !== undefined && !(await waitUntil(notBefore, signal))) {
      return;
    }
    const delivery = new PulsarDelivery({
      message,
      consumer,
      publisher,
      topics,
    });
    await runHandler(onMessage, delivery);
    if (!delivery.isSettled) {
      consumer.negativeAcknowledge(message);
    }
  };
}
