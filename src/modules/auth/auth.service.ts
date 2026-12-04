import { Inject, Injectable } from '@nestjs/common';
import { EventBus } from '../event-bus/event-bus.';
import type { CreateUserDto } from '../user/dto/create-user.dto';
import { UserService } from '../user/user.service';
import type { SignUpDto } from './dto/sign-up.dto';
import { UserSignedUpEvent } from './events/user-signed-up.event';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    @Inject('EventBus') private readonly eventBus: EventBus,
  ) {}

  async signUp(signUpDto: SignUpDto) {
    const newUser = this.userService.create(signUpDto as CreateUserDto);

    await this.eventBus.emit(
      new UserSignedUpEvent({
        userId: newUser.id,
        email: newUser.email,
        fullName: newUser.fullName,
      }),
    );

    return {
      message: 'User signed up successfully',
      user: newUser,
    };
  }
}
