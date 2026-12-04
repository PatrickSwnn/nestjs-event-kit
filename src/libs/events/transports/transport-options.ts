import type { EventTransport } from './transport';
import { InMemoryTransport } from './in-memory/in-memory.transport';

export type TransportOptions = {
  driver: 'in-memory';
  duplicateDeliveries?: boolean;
};

export type TransportDriver = TransportOptions['driver'];

const DRIVERS: readonly TransportDriver[] = ['in-memory'];
const DEFAULT_DRIVER: TransportDriver = 'in-memory';

function isTransportDriver(value: string): value is TransportDriver {
  return (DRIVERS as readonly string[]).includes(value);
}

export function parseTransportOptions(
  env: Record<string, string | undefined>,
): TransportOptions {
  const driver = env.EVENT_TRANSPORT || DEFAULT_DRIVER;
  if (!isTransportDriver(driver)) {
    throw new Error(
      `Unknown EVENT_TRANSPORT "${driver}". Valid drivers: ${DRIVERS.join(', ')}`,
    );
  }
  return { driver };
}

export function createTransport(options: TransportOptions): EventTransport {
  switch (options.driver) {
    case 'in-memory':
      return new InMemoryTransport({
        duplicateDeliveries: options.duplicateDeliveries,
      });
  }
}
