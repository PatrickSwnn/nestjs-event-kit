# nestjs-event-kit

A NestJS template for a monolith whose modules talk through events. A module publishes an event inside its database transaction, and any other module handles it with a decorator. The transport underneath is in-memory or Apache Pulsar, and you switch it with one environment variable.

The event layer promises the same things on every transport:

- **At-least-once delivery.** Events are never lost, and a handler can see an event more than once.
- **Each handler runs once per event.** The inbox table skips repeats, for the handler's database writes.
- **Failures stay with the handler.** A failing handler is retried with backoff, then dead-lettered. It never fails the request that published the event.

## Run it

You need Node 22 and Docker.

1. Start Postgres:

   ```bash
   docker compose up -d postgres
   ```

2. Install dependencies, create `.env`, and apply the migrations:

   ```bash
   npm install
   cp .env.example .env
   npx prisma migrate deploy
   ```

3. Start the app:

   ```bash
   npm run start:dev
   ```

4. Sign up a user:

   ```bash
   curl -X POST localhost:8080/api/auth/sign-up \
     -H 'content-type: application/json' \
     -d '{"email":"ada@example.com","fullName":"Ada","password":"secret123"}'
   ```

   The response is `201`. The log shows `Email queued to ada@example.com` from the `SendWelcomeEmail` handler.

## Add an event

Define the event next to the module that publishes it. The `type` string and the `version` are the contract that consumers depend on, so never rename them.

```ts
// src/modules/orders/events/order-placed.event.ts
import { z } from 'zod';
import { defineEvent } from '../../../libs/events/core/define-event';
import type { PayloadOf } from '../../../libs/events/core/define-event';

export const OrderPlaced = defineEvent({
  type: 'order.placed',
  version: 1,
  schema: z.object({ orderId: z.string().uuid(), total: z.number() }),
});
export type OrderPlaced = PayloadOf<typeof OrderPlaced>;
```

Publish it in the same transaction as the state change. `publish` requires `tx`, so an event can't be written outside a transaction.

```ts
await this.prisma.$transaction(async (tx) => {
  const order = await tx.order.create({ data });
  await this.events.publish(OrderPlaced, { orderId: order.id, total: order.total }, { tx, partitionKey: order.id });
});
```

`this.events` is the injected `EventPublisher`. `publish` validates the payload against the schema and writes the event to the `outbox_events` table. The relay sends it to the transport after the transaction commits.

## Add a handler

Put an `@OnEvent` method on any provider:

```ts
@Injectable()
export class ReserveStock {
  @OnEvent(OrderPlaced)
  async handle(event: EventEnvelope<OrderPlaced>, context: HandlerContext): Promise<void> {
    await context.tx.stock.update({ ... });
  }
}
```

- Write to the database through `context.tx`. Those writes commit together with the inbox row, so a repeated delivery skips them.
- For calls outside the database, such as email or payments, pass `event.id` as the idempotency key.
- Throw `NonRetryableError` to dead-letter the event at once. Any other error is retried with backoff.
- To publish a follow-up event, inject `EventPublisher` and pass `context.tx`. The new event gets the same `correlationId`, and its `causationId` is the event being handled.

Each handler is its own consumer group, named `<EVENT_SOURCE>.<Class>.<method>` unless you pass `@OnEvent(OrderPlaced, { group })`. Changing a group's name on Pulsar creates a new subscription.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | none, required | Postgres connection string |
| `EVENT_TRANSPORT` | `in-memory` | `in-memory` or `pulsar`; any other value fails at boot |
| `EVENT_SOURCE` | `nestjs-event-kit` | the `source` on every event, and the prefix of group names |
| `PULSAR_SERVICE_URL` | none, required for `pulsar` | for example `pulsar://localhost:6650` |
| `PULSAR_TENANT` | `public` | Pulsar tenant |
| `PULSAR_NAMESPACE` | `default` | Pulsar namespace |
| `PULSAR_TOPIC_PREFIX` | `events` | topic name prefix |

`EventsModule.forRoot` and `forRootAsync` also take `retry` (`maxAttempts`, `baseDelayMs`, `maxDelayMs`), `relay` (`pollIntervalMs`, `batchSize`), and `handlerTimeoutMs`.

The in-memory transport keeps events in process memory. Events not yet delivered are lost on restart. Use it for development and tests, and use Pulsar in production. `pulsar-client` is an optional dependency, loaded only when `EVENT_TRANSPORT=pulsar`.

To run on Pulsar locally:

```bash
docker compose --profile pulsar up -d
EVENT_TRANSPORT=pulsar npm run start:dev
```

## Tests

| Command | Needs | Covers |
|---|---|---|
| `npm test` | nothing | unit tests, and the conformance suite on the in-memory transport |
| `npm run test:integration` | `DATABASE_URL` | inbox, dispatcher, outbox, and relay against Postgres |
| `npm run test:e2e` | `DATABASE_URL` | HTTP sign-up through to the welcome email |
| `npm run test:pulsar` | `DATABASE_URL`, `PULSAR_SERVICE_URL`, `PULSAR_ADMIN_URL` | the conformance suite and an outbox-to-handler flow on a real broker |

For a local Pulsar, `PULSAR_ADMIN_URL` is `http://localhost:8090`.

## Add a transport

1. Extend `EventTransport` in `src/libs/events/transports/<name>/`. Only files in that folder may import the broker's client library.
2. Add the driver to `TransportOptions` and `createTransport` in `src/libs/events/transports/transport-options.ts`. Load it with a dynamic `import()`.
3. Call `runTransportConformance('<name>', harness)` from a spec, and make every case pass.

## Layout

```
src/libs/events/
  core/          envelope, defineEvent, @OnEvent, publisher port, dispatcher, retry policy
  outbox/        Prisma publisher and the relay
  inbox/         Prisma inbox
  transports/    the port, in-memory, and Pulsar
  testing/       the conformance suite
src/libs/database/  PrismaService and DatabaseModule
src/modules/        example modules: auth publishes UserSignedUp, email handles it
prisma/             schema and migrations
```
