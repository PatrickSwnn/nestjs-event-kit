import type { z } from 'zod';

export interface EventDefinition<TPayload = unknown> {
  readonly type: string;
  readonly version: number;
  readonly schema: z.ZodType<TPayload>;
}

export type PayloadOf<TDefinition> =
  TDefinition extends EventDefinition<infer TPayload> ? TPayload : never;

export function defineEvent<TPayload>(
  definition: EventDefinition<TPayload>,
): Readonly<EventDefinition<TPayload>> {
  return Object.freeze({ ...definition });
}
