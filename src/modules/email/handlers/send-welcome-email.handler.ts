import { Injectable } from '@nestjs/common';
import { EventEnvelope } from '../../../libs/events/core/envelope';
import { OnEvent } from '../../../libs/events/core/on-event.decorator';
import { UserSignedUp } from '../../auth/events/user-signed-up.event';
import { EmailService } from '../email.service';

@Injectable()
export class SendWelcomeEmail {
  constructor(private readonly emailService: EmailService) {}

  @OnEvent(UserSignedUp)
  async handle(event: EventEnvelope<UserSignedUp>): Promise<void> {
    await this.emailService.sendEmail({
      to: event.payload.email,
      subject: 'Welcome to Event Engine',
      body: `Hi ${event.payload.fullName}, your account is now active.`,
      idempotencyKey: event.id,
    });
  }
}
