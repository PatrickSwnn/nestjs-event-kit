import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import type { TransactionClient } from '../../database/transaction-client';
import { EVENTS_OPTIONS, EventsModuleOptions } from '../core/events-options';
import { EventTransport } from '../transports/transport';
import {
  claimBatch,
  markPublished,
  recordFailure,
  toOutboundMessage,
} from './outbox-queries';
import type { ClaimedOutboxRow } from './outbox-queries';
import {
  RELAY_TRANSACTION_TIMEOUT_MS,
  resolveRelayConfig,
} from './relay-config';
import type { RelayConfig } from './relay-config';

type SendResult = { sent: true } | { sent: false; error: unknown };

const IMMEDIATELY = 0;

@Injectable()
export class OutboxRelay {
  private readonly logger = new Logger(OutboxRelay.name);
  private readonly config: RelayConfig;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = true;

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: EventTransport,
    @Inject(EVENTS_OPTIONS) options: EventsModuleOptions,
  ) {
    this.config = resolveRelayConfig(options);
  }

  start(): void {
    this.stopped = false;
    this.scheduleNext(IMMEDIATELY);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopped) {
      return;
    }
    this.timer = setTimeout(() => {
      this.running = this.runCycle();
    }, delayMs);
  }

  private async runCycle(): Promise<void> {
    const hasMore = await this.cycleOrLogFailure();
    this.scheduleNext(hasMore ? IMMEDIATELY : this.config.pollIntervalMs);
  }

  private async cycleOrLogFailure(): Promise<boolean> {
    try {
      return await this.prisma.$transaction((tx) => this.publishBatch(tx), {
        timeout: RELAY_TRANSACTION_TIMEOUT_MS,
      });
    } catch (error) {
      this.logger.error(
        'Outbox relay cycle failed',
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
  }

  private async publishBatch(tx: TransactionClient): Promise<boolean> {
    const rows = await claimBatch(tx, this.config.batchSize);
    if (rows.length === 0) {
      return false;
    }
    const result = await this.trySend(rows);
    if (!result.sent) {
      await recordFailure(tx, rows, result.error, this.config.backoff);
      this.logger.warn(`Outbox send failed for ${rows.length} event(s)`);
      return false;
    }
    await markPublished(tx, rows);
    return rows.length === this.config.batchSize;
  }

  private async trySend(rows: ClaimedOutboxRow[]): Promise<SendResult> {
    try {
      await this.transport.send(rows.map(toOutboundMessage));
      return { sent: true };
    } catch (error) {
      return { sent: false, error };
    }
  }
}
