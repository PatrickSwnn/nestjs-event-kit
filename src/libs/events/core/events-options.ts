import type { RetryPolicy } from './retry-policy';
import type { TransportOptions } from '../transports/transport-options';

export interface EventsModuleOptions {
  source: string;
  transport: TransportOptions;
  retry?: Partial<RetryPolicy>;
  handlerTimeoutMs?: number;
}

export const DEFAULT_HANDLER_TIMEOUT_MS = 30_000;

export const EVENTS_OPTIONS = Symbol('events:options');
