import { z } from 'zod';
import { UndecodableEventError } from './errors';

export interface EventEnvelope<TPayload = unknown> {
  id: string;
  type: string;
  version: number;
  occurredAt: string;
  source: string;
  correlationId: string;
  causationId?: string;
  partitionKey?: string;
  headers?: Record<string, string>;
  payload: TPayload;
}

const envelopeSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  version: z.number().int().positive(),
  occurredAt: z.iso.datetime({ offset: true }),
  source: z.string().min(1),
  correlationId: z.string().min(1),
  causationId: z.string().min(1).optional(),
  partitionKey: z.string().min(1).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  payload: z.unknown().refine((payload) => payload !== undefined),
});

export function encodeEnvelope(envelope: EventEnvelope): Buffer {
  return Buffer.from(JSON.stringify(envelope), 'utf8');
}

export function decodeEnvelope(body: Buffer): EventEnvelope {
  const parsed = envelopeSchema.safeParse(parseJson(body));
  if (!parsed.success) {
    throw new UndecodableEventError(
      'Event body is not a valid envelope',
      parsed.error,
    );
  }
  return { ...parsed.data, payload: parsed.data.payload };
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch (cause) {
    throw new UndecodableEventError('Event body is not valid JSON', cause);
  }
}
