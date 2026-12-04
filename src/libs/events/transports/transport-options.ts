import type { EventTransport } from './transport';
import { InMemoryTransport } from './in-memory/in-memory.transport';
import type { PulsarTransportOptions } from './pulsar/pulsar-options';

export type TransportOptions =
  | {
      driver: 'in-memory';
      duplicateDeliveries?: boolean;
    }
  | ({ driver: 'pulsar' } & PulsarTransportOptions);

export type TransportDriver = TransportOptions['driver'];

const DRIVERS: readonly TransportDriver[] = ['in-memory', 'pulsar'];
const DEFAULT_DRIVER: TransportDriver = 'in-memory';
const DEFAULT_PULSAR_TENANT = 'public';
const DEFAULT_PULSAR_NAMESPACE = 'default';
const DEFAULT_PULSAR_TOPIC_PREFIX = 'events';

type Env = Record<string, string | undefined>;

function isTransportDriver(value: string): value is TransportDriver {
  return (DRIVERS as readonly string[]).includes(value);
}

function parsePulsarOptions(env: Env): TransportOptions {
  const serviceUrl = env.PULSAR_SERVICE_URL;
  if (!serviceUrl) {
    throw new Error(
      'PULSAR_SERVICE_URL is required when EVENT_TRANSPORT=pulsar',
    );
  }
  return {
    driver: 'pulsar',
    serviceUrl,
    tenant: env.PULSAR_TENANT || DEFAULT_PULSAR_TENANT,
    namespace: env.PULSAR_NAMESPACE || DEFAULT_PULSAR_NAMESPACE,
    topicPrefix: env.PULSAR_TOPIC_PREFIX || DEFAULT_PULSAR_TOPIC_PREFIX,
  };
}

export function parseTransportOptions(env: Env): TransportOptions {
  const driver = env.EVENT_TRANSPORT || DEFAULT_DRIVER;
  if (!isTransportDriver(driver)) {
    throw new Error(
      `Unknown EVENT_TRANSPORT "${driver}". Valid drivers: ${DRIVERS.join(', ')}`,
    );
  }
  return driver === 'pulsar' ? parsePulsarOptions(env) : { driver };
}

export async function createTransport(
  options: TransportOptions,
): Promise<EventTransport> {
  switch (options.driver) {
    case 'in-memory':
      return new InMemoryTransport({
        duplicateDeliveries: options.duplicateDeliveries,
      });
    case 'pulsar': {
      const { PulsarTransport } = await import('./pulsar/pulsar.transport');
      return new PulsarTransport(options);
    }
  }
}
