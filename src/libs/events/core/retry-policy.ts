export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 5,
  baseDelayMs: 500,
  maxDelayMs: 30_000,
};

const BACKOFF_FACTOR = 2;
const FIRST_ATTEMPT = 1;

export function computeRetryDelayMs(
  attempt: number,
  policy: RetryPolicy,
  random: () => number = Math.random,
): number {
  if (attempt < FIRST_ATTEMPT) {
    throw new RangeError('attempt is 1-based');
  }
  const exponentialDelay =
    policy.baseDelayMs * BACKOFF_FACTOR ** (attempt - FIRST_ATTEMPT);
  const cappedDelay = Math.min(exponentialDelay, policy.maxDelayMs);
  const fixedHalf = cappedDelay / 2;
  return fixedHalf + random() * fixedHalf;
}
