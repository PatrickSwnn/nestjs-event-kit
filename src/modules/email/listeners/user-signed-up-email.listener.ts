import type { OnModuleInit } from '@nestjs/common';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventBus } from '../../event-bus/event-bus.';
import type { UserSignedUpEvent } from '../../auth/events/user-signed-up.event';
import { EmailService } from '../email.service';

@Injectable()
export class UserSignedUpEmailListener implements OnModuleInit {
  private readonly logger = new Logger(UserSignedUpEmailListener.name);

  constructor(
    @Inject('EventBus') private readonly eventBus: EventBus,
    private readonly emailService: EmailService,
  ) {}

  onModuleInit(): void {
    this.eventBus.onEvent<UserSignedUpEvent>(
      'user.signed_up',
      async (event) => {
        await this.emailService.sendEmail({
          to: event.payload.email,
          subject: 'Welcome to Event Engine',
          body: `Hi ${event.payload.fullName}, your account is now active.`,
        });

        this.logger.log(
          `Welcome email flow completed for ${event.payload.email}`,
        );
      },
    );
  }
}
