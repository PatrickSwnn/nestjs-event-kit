import type { INestApplication } from '@nestjs/common';
import type { TestAppContext } from './utils/test-app';
import { createTestApp } from './utils/test-app';

export async function setupTestApp(): Promise<TestAppContext> {
  return createTestApp();
}

export async function closeTestApp(app: INestApplication): Promise<void> {
  await app.close();
}
