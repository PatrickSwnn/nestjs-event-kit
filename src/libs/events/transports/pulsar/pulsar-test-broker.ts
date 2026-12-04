import { randomUUID } from 'node:crypto';
import { MessageId } from 'pulsar-client';
import type { Client } from 'pulsar-client';
import type { PulsarTransportOptions } from './pulsar-options';

const TENANT = 'public';
const NAMESPACE = 'default';
const READ_TIMEOUT_MS = 500;

export interface PulsarTestEnvironment {
  serviceUrl: string;
  adminUrl: string;
}

export function readPulsarTestEnvironment(): PulsarTestEnvironment {
  const serviceUrl = process.env.PULSAR_SERVICE_URL;
  const adminUrl = process.env.PULSAR_ADMIN_URL;
  if (!serviceUrl || !adminUrl) {
    throw new Error('PULSAR_SERVICE_URL and PULSAR_ADMIN_URL are required');
  }
  return { serviceUrl, adminUrl };
}

export function uniqueTransportOptions(
  environment: PulsarTestEnvironment,
  label: string,
): PulsarTransportOptions {
  return {
    serviceUrl: environment.serviceUrl,
    tenant: TENANT,
    namespace: NAMESPACE,
    topicPrefix: `${label}-${randomUUID().slice(0, 8)}`,
  };
}

export async function readAllBodies(
  client: Client,
  topic: string,
): Promise<Array<{ body: Buffer; properties: Record<string, string> }>> {
  const reader = await client.createReader({
    topic,
    startMessageId: MessageId.earliest(),
  });
  const messages: Array<{ body: Buffer; properties: Record<string, string> }> =
    [];
  try {
    while (reader.hasNext()) {
      const message = await reader.readNext(READ_TIMEOUT_MS);
      messages.push({
        body: message.getData(),
        properties: message.getProperties(),
      });
    }
  } finally {
    await reader.close();
  }
  return messages;
}

export async function deleteTopicsWithPrefix(
  environment: PulsarTestEnvironment,
  topicPrefix: string,
): Promise<void> {
  const base = `${environment.adminUrl}/admin/v2/persistent/${TENANT}/${NAMESPACE}`;
  const listing = await fetch(base);
  const topics = (await listing.json()) as string[];
  const ours = topics
    .map((topic) => topic.split(`${TENANT}/${NAMESPACE}/`)[1])
    .filter((name) => name?.startsWith(`${topicPrefix}.`));
  await Promise.all(
    ours.map((name) =>
      fetch(`${base}/${encodeURIComponent(name)}?force=true`, {
        method: 'DELETE',
      }),
    ),
  );
}
