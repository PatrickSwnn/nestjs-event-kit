import { stopTestDatabase } from './utils/db';

export async function teardownTestDatabase(): Promise<void> {
  await stopTestDatabase();
}
