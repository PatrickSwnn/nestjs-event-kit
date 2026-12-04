import type {
  DynamicModule,
  MiddlewareConsumer,
  ModuleMetadata,
  NestModule,
  Provider,
} from '@nestjs/common';
import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { CorrelationIdMiddleware } from './core/correlation-id.middleware';
import { EventDispatcher } from './core/event-dispatcher';
import { EventPublisher } from './core/event-publisher';
import { EVENTS_OPTIONS } from './core/events-options';
import { EventsLifecycle } from './events-lifecycle';
import type { EventsModuleOptions } from './core/events-options';
import { HandlerDiscovery } from './core/handler-discovery';
import { Inbox } from './core/inbox';
import { MessageProcessor } from './core/message-processor';
import { DEFAULT_RETRY_POLICY } from './core/retry-policy';
import { PrismaInbox } from './inbox/prisma-inbox';
import { OutboxRelay } from './outbox/outbox-relay';
import { PrismaEventPublisher } from './outbox/prisma-event-publisher';
import { EventTransport } from './transports/transport';
import { createTransport } from './transports/transport-options';

export interface EventsModuleAsyncOptions
  extends Pick<ModuleMetadata, 'imports'> {
  inject?: Array<
    string | symbol | (abstract new (...args: never[]) => unknown)
  >;
  useFactory: (
    ...args: never[]
  ) => EventsModuleOptions | Promise<EventsModuleOptions>;
}

const CORE_PROVIDERS: Provider[] = [
  {
    provide: EventTransport,
    useFactory: async (options: EventsModuleOptions) =>
      createTransport(options.transport),
    inject: [EVENTS_OPTIONS],
  },
  { provide: Inbox, useClass: PrismaInbox },
  {
    provide: MessageProcessor,
    useFactory: (inbox: Inbox, options: EventsModuleOptions) =>
      new MessageProcessor(inbox, {
        ...DEFAULT_RETRY_POLICY,
        ...options.retry,
      }),
    inject: [Inbox, EVENTS_OPTIONS],
  },
  HandlerDiscovery,
  EventDispatcher,
  { provide: EventPublisher, useClass: PrismaEventPublisher },
  OutboxRelay,
  EventsLifecycle,
];

@Global()
@Module({ imports: [DiscoveryModule] })
export class EventsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }

  static forRoot(options: EventsModuleOptions): DynamicModule {
    return buildModule([], { provide: EVENTS_OPTIONS, useValue: options });
  }

  static forRootAsync(options: EventsModuleAsyncOptions): DynamicModule {
    return buildModule(options.imports ?? [], {
      provide: EVENTS_OPTIONS,
      useFactory: options.useFactory,
      inject: options.inject ?? [],
    });
  }
}

function buildModule(
  imports: NonNullable<ModuleMetadata['imports']>,
  optionsProvider: Provider,
): DynamicModule {
  return {
    module: EventsModule,
    imports,
    providers: [optionsProvider, ...CORE_PROVIDERS],
    exports: [EventTransport, Inbox, EventPublisher],
  };
}
