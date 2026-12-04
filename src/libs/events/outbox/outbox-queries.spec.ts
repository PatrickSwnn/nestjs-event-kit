import { decodeEnvelope } from '../core/envelope';
import type { EventEnvelope } from '../core/envelope';
import { toOutboundMessage } from './outbox-queries';
import type { ClaimedOutboxRow } from './outbox-queries';

const envelope: EventEnvelope = {
  id: '6f1f3c1e-8c3a-4f0e-9d53-2d3a7f0f0a11',
  type: 'test.pinged',
  version: 1,
  occurredAt: '2026-12-04T10:00:00.000Z',
  source: 'test',
  correlationId: 'corr',
  payload: { note: 'hi' },
};

function rowWith(partitionKey: string | null): ClaimedOutboxRow {
  return {
    id: envelope.id,
    type: envelope.type,
    partitionKey,
    envelope,
    attempts: 0,
  };
}

describe('toOutboundMessage', () => {
  it('carries the encoded envelope, type and partition key', () => {
    const message = toOutboundMessage(rowWith('user-1'));

    expect(message.type).toBe('test.pinged');
    expect(message.key).toBe('user-1');
    expect(message.headers).toEqual({});
    expect(decodeEnvelope(message.body)).toEqual(envelope);
  });

  it('omits the key when the row has no partition key', () => {
    expect(toOutboundMessage(rowWith(null)).key).toBeUndefined();
  });
});
