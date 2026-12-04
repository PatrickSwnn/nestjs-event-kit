import type { TransactionClient } from '../../database/transaction-client';
import { encodeEnvelope } from '../core/envelope';
import type { EventEnvelope } from '../core/envelope';
import { computeRetryDelayMs } from '../core/retry-policy';
import type { RetryPolicy } from '../core/retry-policy';
import type { OutboundMessage } from '../transports/transport';

export interface ClaimedOutboxRow {
  id: string;
  type: string;
  partitionKey: string | null;
  envelope: EventEnvelope;
  attempts: number;
}

export function claimBatch(
  tx: TransactionClient,
  limit: number,
): Promise<ClaimedOutboxRow[]> {
  return tx.$queryRaw<ClaimedOutboxRow[]>`
    SELECT id, type, partition_key AS "partitionKey", envelope, attempts
    FROM outbox_events
    WHERE published_at IS NULL AND next_attempt_at <= now()
    ORDER BY created_at, id
    LIMIT ${limit}
    FOR UPDATE SKIP LOCKED`;
}

export function toOutboundMessage(row: ClaimedOutboxRow): OutboundMessage {
  return {
    type: row.type,
    key: row.partitionKey ?? undefined,
    body: encodeEnvelope(row.envelope),
    headers: {},
  };
}

export async function markPublished(
  tx: TransactionClient,
  rows: ClaimedOutboxRow[],
): Promise<void> {
  const ids = rows.map((row) => row.id);
  await tx.$executeRaw`
    UPDATE outbox_events SET published_at = now()
    WHERE id = ANY(${ids}::uuid[])`;
}

export async function recordFailure(
  tx: TransactionClient,
  rows: ClaimedOutboxRow[],
  error: unknown,
  backoff: RetryPolicy,
): Promise<void> {
  const lastError = error instanceof Error ? error.message : String(error);
  for (const row of rows) {
    const attempts = row.attempts + 1;
    const delayMs = computeRetryDelayMs(attempts, backoff);
    await tx.$executeRaw`
      UPDATE outbox_events
      SET attempts = ${attempts},
          last_error = ${lastError},
          next_attempt_at = now() + ${delayMs}::float8 * interval '1 millisecond'
      WHERE id = ${row.id}::uuid`;
  }
}
