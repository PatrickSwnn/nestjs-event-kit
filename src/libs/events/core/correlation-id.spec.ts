import { resolveCorrelationId } from './correlation-id';

const generate = () => 'generated-id';

describe('resolveCorrelationId', () => {
  it('uses the header value when present', () => {
    expect(resolveCorrelationId('abc', generate)).toBe('abc');
  });

  it('uses the first value of a repeated header', () => {
    expect(resolveCorrelationId(['first', 'second'], generate)).toBe('first');
  });

  it('generates an id when the header is missing or empty', () => {
    expect(resolveCorrelationId(undefined, generate)).toBe('generated-id');
    expect(resolveCorrelationId('', generate)).toBe('generated-id');
    expect(resolveCorrelationId([], generate)).toBe('generated-id');
  });

  it('generates an id when the header is unreasonably long', () => {
    expect(resolveCorrelationId('x'.repeat(201), generate)).toBe(
      'generated-id',
    );
  });
});
