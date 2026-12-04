import { DEFAULT_RETRY_POLICY } from '../core/retry-policy';
import { resolveRelayConfig } from './relay-config';

const transport = { driver: 'in-memory' } as const;

describe('resolveRelayConfig', () => {
  it('defaults to 200ms polling and batches of 100', () => {
    expect(resolveRelayConfig({ source: 's', transport })).toEqual({
      pollIntervalMs: 200,
      batchSize: 100,
      backoff: DEFAULT_RETRY_POLICY,
    });
  });

  it('applies relay and retry overrides', () => {
    const config = resolveRelayConfig({
      source: 's',
      transport,
      relay: { batchSize: 7 },
      retry: { baseDelayMs: 1 },
    });

    expect(config.batchSize).toBe(7);
    expect(config.pollIntervalMs).toBe(200);
    expect(config.backoff).toEqual({ ...DEFAULT_RETRY_POLICY, baseDelayMs: 1 });
  });
});
