import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';

export type TestAppContext = {
  app: INestApplication;
};

export async function createTestApp(): Promise<TestAppContext> {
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

  return { app };
}
