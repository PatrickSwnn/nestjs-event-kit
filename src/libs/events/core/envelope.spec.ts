import { decodeEnvelope, encodeEnvelope } from './envelope';
import type { EventEnvelope } from './envelope';
import { UndecodableEventError } from './errors';

const FULL_ENVELOPE: EventEnvelope<{ userId: string }> = {
  id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  type: 'user.signed_up',
  version: 1,
  occurredAt: '2026-12-04T10:00:00.000Z',
  source: 'my-app',
  correlationId: 'corr-1',
  causationId: 'cause-1',
  partitionKey: 'user-1',
  headers: { traceparent: 'abc' },
  payload: { userId: 'user-1' },
};

function bodyOf(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value));
}

describe('envelope', () => {
  it('round-trips a full envelope', () => {
    expect(decodeEnvelope(encodeEnvelope(FULL_ENVELOPE))).toEqual(
      FULL_ENVELOPE,
    );
  });

  it('round-trips an envelope without optional fields', () => {
    const minimal: EventEnvelope = {
      id: 'e1',
      type: 'a.b',
      version: 1,
      occurredAt: '2026-12-04T10:00:00.000Z',
      source: 'my-app',
      correlationId: 'e1',
      payload: null,
    };

    expect(decodeEnvelope(encodeEnvelope(minimal))).toEqual(minimal);
  });

  it('encodes as utf8 JSON', () => {
    const body = encodeEnvelope({ ...FULL_ENVELOPE, payload: { userId: 'ü' } });

    expect(JSON.parse(body.toString('utf8')).payload.userId).toBe('ü');
  });

  it.each([
    ['non-JSON bytes', Buffer.from('not json{')],
    ['an empty body', Buffer.alloc(0)],
    ['a JSON array', bodyOf([1, 2])],
    ['a JSON null', bodyOf(null)],
    ['a missing id', bodyOf({ ...FULL_ENVELOPE, id: undefined })],
    ['a missing type', bodyOf({ ...FULL_ENVELOPE, type: undefined })],
    ['a missing payload', bodyOf({ ...FULL_ENVELOPE, payload: undefined })],
    ['a non-numeric version', bodyOf({ ...FULL_ENVELOPE, version: 'one' })],
    [
      'a malformed occurredAt',
      bodyOf({ ...FULL_ENVELOPE, occurredAt: 'yesterday' }),
    ],
    ['non-string headers', bodyOf({ ...FULL_ENVELOPE, headers: { a: 1 } })],
  ])('rejects %s as undecodable', (_label, body) => {
    expect(() => decodeEnvelope(body)).toThrow(UndecodableEventError);
  });
});
