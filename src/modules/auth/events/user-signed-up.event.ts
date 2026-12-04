import type { Event } from '../../event-bus/event-bus.';

export interface UserSignedUpPayload {
  userId: string;
  email: string;
  fullName: string;
}

export class UserSignedUpEvent implements Event {
  readonly name = 'user.signed_up';
  readonly timestamp = new Date();

  constructor(readonly payload: UserSignedUpPayload) {}
}
