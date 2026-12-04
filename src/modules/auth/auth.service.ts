import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../libs/database/prisma.service';
import { EventPublisher } from '../../libs/events/core/event-publisher';
import { UserService } from '../user/user.service';
import type { SignUpDto } from './dto/sign-up.dto';
import { UserSignedUp } from './events/user-signed-up.event';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserService,
    private readonly events: EventPublisher,
  ) {}

  async signUp(signUpDto: SignUpDto) {
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await this.users.create(tx, {
        email: signUpDto.email,
        fullName: signUpDto.fullName,
      });
      await this.events.publish(
        UserSignedUp,
        {
          userId: created.id,
          email: created.email,
          fullName: created.fullName,
        },
        { tx, partitionKey: created.id },
      );
      return created;
    });

    return { message: 'User signed up successfully', user };
  }
}
