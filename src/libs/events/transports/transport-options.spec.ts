import { createTransport, parseTransportOptions } from './transport-options';

const mockPulsarLoaded = jest.fn();

jest.mock('pulsar-client', () => {
  mockPulsarLoaded();
  return { Client: jest.fn(() => ({})), LogLevel: { WARN: 2 } };
});

describe('parseTransportOptions', () => {
  it('defaults to the in-memory driver', () => {
    expect(parseTransportOptions({})).toEqual({ driver: 'in-memory' });
  });

  it('rejects an unknown driver', () => {
    expect(() => parseTransportOptions({ EVENT_TRANSPORT: 'kafka' })).toThrow(
      'Unknown EVENT_TRANSPORT "kafka"',
    );
  });

  it('requires PULSAR_SERVICE_URL for the pulsar driver', () => {
    expect(() => parseTransportOptions({ EVENT_TRANSPORT: 'pulsar' })).toThrow(
      'PULSAR_SERVICE_URL is required',
    );
  });

  it('applies pulsar defaults', () => {
    expect(
      parseTransportOptions({
        EVENT_TRANSPORT: 'pulsar',
        PULSAR_SERVICE_URL: 'pulsar://broker:6650',
      }),
    ).toEqual({
      driver: 'pulsar',
      serviceUrl: 'pulsar://broker:6650',
      tenant: 'public',
      namespace: 'default',
      topicPrefix: 'events',
    });
  });

  it('reads pulsar overrides from the environment', () => {
    expect(
      parseTransportOptions({
        EVENT_TRANSPORT: 'pulsar',
        PULSAR_SERVICE_URL: 'pulsar://broker:6650',
        PULSAR_TENANT: 'acme',
        PULSAR_NAMESPACE: 'orders',
        PULSAR_TOPIC_PREFIX: 'evt',
      }),
    ).toMatchObject({
      tenant: 'acme',
      namespace: 'orders',
      topicPrefix: 'evt',
    });
  });
});

describe('createTransport', () => {
  beforeEach(() => mockPulsarLoaded.mockClear());

  it('does not load pulsar-client for the in-memory driver', async () => {
    const transport = await createTransport({ driver: 'in-memory' });

    expect(mockPulsarLoaded).not.toHaveBeenCalled();
    await transport.close();
  });

  it('loads pulsar-client for the pulsar driver', async () => {
    await createTransport({
      driver: 'pulsar',
      serviceUrl: 'pulsar://broker:6650',
      tenant: 'public',
      namespace: 'default',
      topicPrefix: 'events',
    });

    expect(mockPulsarLoaded).toHaveBeenCalled();
  });
});
