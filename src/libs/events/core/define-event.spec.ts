import { z } from 'zod';
import { defineEvent } from './define-event';
import type { PayloadOf } from './define-event';

describe('defineEvent', () => {
  const UserSignedUp = defineEvent({
    type: 'user.signed_up',
    version: 1,
    schema: z.object({ userId: z.string() }),
  });

  it('returns a frozen definition that validates payloads', () => {
    expect(Object.isFrozen(UserSignedUp)).toBe(true);
    expect(UserSignedUp.schema.safeParse({ userId: 'u1' }).success).toBe(true);
    expect(UserSignedUp.schema.safeParse({}).success).toBe(false);
  });

  it('infers the payload type from the schema', () => {
    const payload: PayloadOf<typeof UserSignedUp> = { userId: 'u1' };

    expect(payload.userId).toBe('u1');
  });
});
