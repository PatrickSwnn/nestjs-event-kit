import type { TransactionClient } from '../../database/transaction-client';

export interface InboxReceipt {
  eventId: string;
  handlerId: string;
}

export type InboxResult = 'processed' | 'duplicate';

export abstract class Inbox {
  abstract runOnce(
    receipt: InboxReceipt,
    work: (tx: TransactionClient) => Promise<void>,
  ): Promise<InboxResult>;
}
