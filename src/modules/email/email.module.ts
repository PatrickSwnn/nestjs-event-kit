import { Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { SendWelcomeEmail } from './handlers/send-welcome-email.handler';

@Module({
  providers: [EmailService, SendWelcomeEmail],
  exports: [EmailService],
})
export class EmailModule {}
