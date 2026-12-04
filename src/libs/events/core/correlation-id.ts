export const CORRELATION_ID_HEADER = 'x-correlation-id';

const MAX_CORRELATION_ID_LENGTH = 200;

export function resolveCorrelationId(
  headerValue: string | string[] | undefined,
  generate: () => string,
): string {
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const isUsable =
    candidate !== undefined &&
    candidate.length > 0 &&
    candidate.length <= MAX_CORRELATION_ID_LENGTH;
  return isUsable ? candidate : generate();
}
