import type { PulsarTransportOptions } from './pulsar-options';

export interface GroupTopics {
  main: string;
  retry: string;
  deadLetter: string;
}

type TopicScope = Pick<
  PulsarTransportOptions,
  'tenant' | 'namespace' | 'topicPrefix'
>;

export function topicFor(scope: TopicScope, type: string): string {
  return `persistent://${scope.tenant}/${scope.namespace}/${scope.topicPrefix}.${type}`;
}

export function retryTopicFor(topic: string, group: string): string {
  return `${topic}.${group}.retry`;
}

export function deadLetterTopicFor(topic: string, group: string): string {
  return `${topic}.${group}.dlq`;
}

export function groupTopicsFor(
  scope: TopicScope,
  spec: { type: string; group: string },
): GroupTopics {
  const main = topicFor(scope, spec.type);
  return {
    main,
    retry: retryTopicFor(main, spec.group),
    deadLetter: deadLetterTopicFor(main, spec.group),
  };
}
