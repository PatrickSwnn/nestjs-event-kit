import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { CreateUserDto } from './dto/create-user.dto';
import type { User } from './entities/user.entity';

@Injectable()
export class UserService {
  private readonly usersByEmail = new Map<string, User>();

  create(createUserDto: CreateUserDto): User {
    const existingUser = this.usersByEmail.get(
      createUserDto.email.toLowerCase(),
    );
    if (existingUser) {
      throw new ConflictException('User with this email already exists');
    }

    const user: User = {
      id: randomUUID(),
      email: createUserDto.email.toLowerCase(),
      fullName: createUserDto.fullName,
      createdAt: new Date(),
    };

    this.usersByEmail.set(user.email, user);
    return user;
  }

  findAll(): User[] {
    return Array.from(this.usersByEmail.values());
  }
}
