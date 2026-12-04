import { MongoClient } from 'mongodb';
import type { StartedTestContainer } from 'testcontainers';
import { GenericContainer } from 'testcontainers';

export type TestDbConfig = {
  username: string;
  password: string;
  clusterUri: string;
  dbName: string;
};

const TEST_DB_USER = 'e2e_user';
const TEST_DB_PASSWORD = 'e2e_password';
const TEST_DB_NAME = 'nestjs_event_engine_e2e';

let mongoContainer: StartedTestContainer | null = null;
let mongoClient: MongoClient | null = null;
let currentDbConfig: TestDbConfig | null = null;

async function sleep(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function startTestDatabase(): Promise<TestDbConfig> {
  if (!mongoContainer) {
    let lastError: unknown;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        mongoContainer = await new GenericContainer('mongo:7.0.14')
          .withEnvironment({
            MONGO_INITDB_ROOT_USERNAME: TEST_DB_USER,
            MONGO_INITDB_ROOT_PASSWORD: TEST_DB_PASSWORD,
          })
          .withExposedPorts(27017)
          .start();

        break;
      } catch (error) {
        lastError = error;
        if (attempt < 3) {
          await sleep(2000 * attempt);
        }
      }
    }

    if (!mongoContainer) {
      throw lastError;
    }
  }

  const host = mongoContainer.getHost();
  const port = mongoContainer.getMappedPort(27017);

  currentDbConfig = {
    username: TEST_DB_USER,
    password: TEST_DB_PASSWORD,
    clusterUri: `mongodb://${host}:${port}/?authSource=admin`,
    dbName: TEST_DB_NAME,
  };

  if (!mongoClient) {
    const authUri = `mongodb://${TEST_DB_USER}:${TEST_DB_PASSWORD}@${host}:${port}/?authSource=admin`;
    mongoClient = new MongoClient(authUri);
    await mongoClient.connect();
  }

  return currentDbConfig;
}

export async function resetDatabase(): Promise<void> {
  if (mongoClient && currentDbConfig) {
    await mongoClient.db(currentDbConfig.dbName).dropDatabase();
  }
}

export async function stopTestDatabase(): Promise<void> {
  if (mongoClient) {
    await mongoClient.close();
    mongoClient = null;
  }

  if (mongoContainer) {
    await mongoContainer.stop();
    mongoContainer = null;
  }

  currentDbConfig = null;
}
