import { Module } from '@nestjs/common';
import { UserModule } from '../user/user.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UserSignedUpListener } from './listeners/user-signed-up.listener';

@Module({
  imports: [UserModule],
  controllers: [AuthController],
  providers: [AuthService, UserSignedUpListener],
})
export class AuthModule {}
