import type { EventsModuleOptions } from '../core/events-options';
import { DEFAULT_RETRY_POLICY } from '../core/retry-policy';
import type { RetryPolicy } from '../core/retry-policy';

export interface RelayConfig {
  pollIntervalMs: number;
  batchSize: number;
  backoff: RetryPolicy;
}

export const DEFAULT_POLL_INTERVAL_MS = 200;
export const DEFAULT_BATCH_SIZE = 100;
export const RELAY_TRANSACTION_TIMEOUT_MS = 30_000;

export function resolveRelayConfig(options: EventsModuleOptions): RelayConfig {
  return {
    pollIntervalMs: options.relay?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    batchSize: options.relay?.batchSize ?? DEFAULT_BATCH_SIZE,
    backoff: { ...DEFAULT_RETRY_POLICY, ...options.retry },
  };
}
