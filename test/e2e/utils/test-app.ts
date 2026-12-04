import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import type { TestDbConfig } from './db';
import { startTestDatabase } from './db';

export type TestAppContext = {
  app: INestApplication;
  dbConfig: TestDbConfig;
};

export async function createTestApp(): Promise<TestAppContext> {
  const dbConfig = await startTestDatabase();

  process.env.APP_ENVIRONMENT = 'Development';
  process.env.AUTH_TOKEN_SECRET = 'e2e-auth-token-secret';
  process.env.AUTH_REFRESH_TOKEN_SECRET = 'e2e-refresh-token-secret';
  process.env.RESET_PASSWORD_SECRET = 'e2e-reset-password-secret';
  process.env.MONGO_USERNAME = dbConfig.username;
  process.env.MONGO_PASSWORD = dbConfig.password;
  process.env.MONGO_CLUSTER_URI = dbConfig.clusterUri;
  process.env.MONGO_DB_NAME = dbConfig.dbName;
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

  return {
    app,
    dbConfig,
  };
}
