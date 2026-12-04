import { computeRetryDelayMs, DEFAULT_RETRY_POLICY } from './retry-policy';
import type { RetryPolicy } from './retry-policy';

const POLICY: RetryPolicy = {
  maxAttempts: 5,
  baseDelayMs: 100,
  maxDelayMs: 1000,
};
const NO_JITTER = () => 0;
const FULL_JITTER = () => 1;

describe('computeRetryDelayMs', () => {
  it('uses the default policy values', () => {
    expect(DEFAULT_RETRY_POLICY).toEqual({
      maxAttempts: 5,
      baseDelayMs: 500,
      maxDelayMs: 30_000,
    });
  });

  it('keeps half the exponential delay fixed and jitters the other half', () => {
    expect(computeRetryDelayMs(1, POLICY, NO_JITTER)).toBe(50);
    expect(computeRetryDelayMs(1, POLICY, FULL_JITTER)).toBe(100);
    expect(computeRetryDelayMs(3, POLICY, NO_JITTER)).toBe(200);
    expect(computeRetryDelayMs(3, POLICY, FULL_JITTER)).toBe(400);
  });

  it('caps the delay at maxDelayMs', () => {
    expect(computeRetryDelayMs(10, POLICY, FULL_JITTER)).toBe(1000);
    expect(computeRetryDelayMs(10, POLICY, NO_JITTER)).toBe(500);
  });

  it('stays within half and full of the exponential delay for any random value', () => {
    for (const random of [0, 0.25, 0.5, 0.99]) {
      const delay = computeRetryDelayMs(2, POLICY, () => random);
      expect(delay).toBeGreaterThanOrEqual(100);
      expect(delay).toBeLessThanOrEqual(200);
    }
  });

  it('uses Math.random when none is given', () => {
    const delay = computeRetryDelayMs(1, POLICY);

    expect(delay).toBeGreaterThanOrEqual(50);
    expect(delay).toBeLessThanOrEqual(100);
  });

  it('rejects attempts below 1', () => {
    expect(() => computeRetryDelayMs(0, POLICY)).toThrow(RangeError);
  });
});
