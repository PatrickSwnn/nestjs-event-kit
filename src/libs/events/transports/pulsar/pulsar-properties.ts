export const ATTEMPT_PROPERTY = 'events-attempt';
export const NOT_BEFORE_PROPERTY = 'events-not-before';
export const DEAD_LETTER_REASON_PROPERTY = 'events-dead-letter-reason';

const INTERNAL_PROPERTIES: readonly string[] = [
  ATTEMPT_PROPERTY,
  NOT_BEFORE_PROPERTY,
  DEAD_LETTER_REASON_PROPERTY,
];
const FIRST_ATTEMPT = 1;

export function userHeaders(
  properties: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(properties).filter(
      ([name]) => !INTERNAL_PROPERTIES.includes(name),
    ),
  );
}

export function attemptOf(
  properties: Record<string, string>,
  redeliveryCount: number,
): number {
  const declared = Number(properties[ATTEMPT_PROPERTY]);
  const base =
    Number.isInteger(declared) && declared > 0 ? declared : FIRST_ATTEMPT;
  return base + redeliveryCount;
}

export function notBeforeOf(
  properties: Record<string, string>,
): number | undefined {
  const value = Number(properties[NOT_BEFORE_PROPERTY]);
  return Number.isFinite(value) ? value : undefined;
}
