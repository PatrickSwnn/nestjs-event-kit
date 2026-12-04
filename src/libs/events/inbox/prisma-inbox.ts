import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import type { TransactionClient } from '../../database/transaction-client';
import {
  DEFAULT_HANDLER_TIMEOUT_MS,
  EVENTS_OPTIONS,
  EventsModuleOptions,
} from '../core/events-options';
import { Inbox } from '../core/inbox';
import type { InboxReceipt, InboxResult } from '../core/inbox';

@Injectable()
export class PrismaInbox extends Inbox {
  private readonly timeoutMs: number;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EVENTS_OPTIONS) options: EventsModuleOptions,
  ) {
    super();
    this.timeoutMs = options.handlerTimeoutMs ?? DEFAULT_HANDLER_TIMEOUT_MS;
  }

  runOnce(
    receipt: InboxReceipt,
    work: (tx: TransactionClient) => Promise<void>,
  ): Promise<InboxResult> {
    return this.prisma.$transaction(
      async (tx) => {
        const claimed = await tx.inboxEntry.createMany({
          data: receipt,
          skipDuplicates: true,
        });
        if (claimed.count === 0) {
          return 'duplicate';
        }
        await work(tx);
        return 'processed';
      },
      { timeout: this.timeoutMs },
    );
  }
}
