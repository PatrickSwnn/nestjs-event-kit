import {
  deadLetterTopicFor,
  groupTopicsFor,
  retryTopicFor,
  topicFor,
} from './pulsar-naming';

const SCOPE = { tenant: 'acme', namespace: 'orders', topicPrefix: 'events' };

describe('pulsar naming', () => {
  it('builds the main topic from tenant, namespace, prefix and type', () => {
    expect(topicFor(SCOPE, 'user.signed_up')).toBe(
      'persistent://acme/orders/events.user.signed_up',
    );
  });

  it('derives the retry and dead-letter topics per group', () => {
    const topic = topicFor(SCOPE, 'user.signed_up');

    expect(retryTopicFor(topic, 'welcome')).toBe(`${topic}.welcome.retry`);
    expect(deadLetterTopicFor(topic, 'welcome')).toBe(`${topic}.welcome.dlq`);
  });

  it('groups the three topics of a subscription', () => {
    expect(
      groupTopicsFor(SCOPE, { type: 'user.signed_up', group: 'welcome' }),
    ).toEqual({
      main: 'persistent://acme/orders/events.user.signed_up',
      retry: 'persistent://acme/orders/events.user.signed_up.welcome.retry',
      deadLetter: 'persistent://acme/orders/events.user.signed_up.welcome.dlq',
    });
  });
});
