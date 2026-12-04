import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../libs/database/prisma.service';
import type { TransactionClient } from '../../libs/database/transaction-client';
import { Prisma } from '../../generated/prisma/client';
import type { User } from '../../generated/prisma/client';

export interface CreateUserInput {
  email: string;
  fullName: string;
}

const UNIQUE_CONSTRAINT_VIOLATION = 'P2002';

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === UNIQUE_CONSTRAINT_VIOLATION
  );
}

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async create(tx: TransactionClient, input: CreateUserInput): Promise<User> {
    try {
      return await tx.user.create({
        data: { email: input.email, fullName: input.fullName },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('User with this email already exists');
      }
      throw error;
    }
  }

  findAll(): Promise<User[]> {
    return this.prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
  }
}
