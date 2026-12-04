import type { OnModuleInit } from '@nestjs/common';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventBus } from '../../event-bus/event-bus.';
import type { UserSignedUpEvent } from '../events/user-signed-up.event';

@Injectable()
export class UserSignedUpListener implements OnModuleInit {
  private readonly logger = new Logger(UserSignedUpListener.name);

  constructor(@Inject('EventBus') private readonly eventBus: EventBus) {}

  onModuleInit(): void {
    this.eventBus.onEvent<UserSignedUpEvent>('user.signed_up', (event) => {
      this.logger.log(
        `Welcome workflow triggered for ${event.payload.email} (${event.payload.userId})`,
      );
    });
  }
}
