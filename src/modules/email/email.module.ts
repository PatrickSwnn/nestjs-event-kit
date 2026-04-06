import { Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { UserSignedUpEmailListener } from './listeners/user-signed-up-email.listener';

@Module({
  providers: [EmailService, UserSignedUpEmailListener],
  exports: [EmailService],
})
export class EmailModule {}
