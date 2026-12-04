import { z } from 'zod';
import type { PayloadOf } from '../../../libs/events/core/define-event';
import { defineEvent } from '../../../libs/events/core/define-event';

export const UserSignedUp = defineEvent({
  type: 'user.signed_up',
  version: 1,
  schema: z.object({
    userId: z.string().uuid(),
    email: z.string().email(),
    fullName: z.string().min(1),
  }),
});

export type UserSignedUp = PayloadOf<typeof UserSignedUp>;
