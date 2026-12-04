import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../../src/libs/database/prisma.service';

export type TestAppContext = {
  app: INestApplication;
  prisma: PrismaService;
};

const TABLES_TO_TRUNCATE = ['users', 'outbox_events', 'inbox_entries'];

function requireDatabaseUrl(): void {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL is required to run e2e tests, e.g. DATABASE_URL=postgresql://events:events@localhost:5436/events',
    );
  }
}

export async function truncateTables(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES_TO_TRUNCATE.join(', ')}`,
  );
}

export async function createTestApp(): Promise<TestAppContext> {
  requireDatabaseUrl();
  process.env.APP_ENVIRONMENT = 'Development';
  process.env.AUTH_TOKEN_SECRET = 'e2e-auth-token-secret';
  process.env.AUTH_REFRESH_TOKEN_SECRET = 'e2e-refresh-token-secret';
  process.env.RESET_PASSWORD_SECRET = 'e2e-reset-password-secret';
  process.env.PORT = '0';
  process.env.BASE_URL = 'http://localhost:0';
  process.env.ALLOWED_ORIGINS = '';

  const { AppModule } = await import('../../../src/app.module');

  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication();

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.init();

  return { app, prisma: app.get(PrismaService) };
}
