import { Inject, Injectable } from '@nestjs/common';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import type { InstanceWrapper } from '@nestjs/core/injector/instance-wrapper';
import { EVENTS_OPTIONS } from './events-options';
import { EventsModuleOptions } from './events-options';
import { ON_EVENT_METADATA } from './on-event.decorator';
import type { OnEventMetadata } from './on-event.decorator';
import type { RegisteredHandler } from './registered-handler';

type HandlerFunction = RegisteredHandler['invoke'];

@Injectable()
export class HandlerDiscovery {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    @Inject(EVENTS_OPTIONS) private readonly options: EventsModuleOptions,
  ) {}

  discover(): RegisteredHandler[] {
    const handlers = this.discovery
      .getProviders()
      .flatMap((wrapper) => this.handlersOf(wrapper));
    assertUniqueGroups(handlers);
    return handlers;
  }

  private handlersOf(wrapper: InstanceWrapper): RegisteredHandler[] {
    const { instance } = wrapper;
    if (!instance || !Object.getPrototypeOf(instance)) {
      return [];
    }
    const prototype = Object.getPrototypeOf(instance) as object;
    return this.scanner
      .getAllMethodNames(prototype)
      .flatMap((method) => this.handlerOf(instance, method));
  }

  private handlerOf(instance: object, method: string): RegisteredHandler[] {
    const fn = (instance as Record<string, HandlerFunction>)[method];
    const metadata = Reflect.getMetadata(ON_EVENT_METADATA, fn) as
      | OnEventMetadata
      | undefined;
    if (!metadata) {
      return [];
    }
    const id = `${instance.constructor.name}.${method}`;
    return [
      {
        id,
        group: metadata.group ?? `${this.options.source}.${id}`,
        definition: metadata.definition,
        invoke: (event, context) => fn.call(instance, event, context),
      },
    ];
  }
}

function assertUniqueGroups(handlers: RegisteredHandler[]): void {
  const idsByGroup = new Map<string, string>();
  for (const handler of handlers) {
    const existing = idsByGroup.get(handler.group);
    if (existing) {
      throw new Error(
        `Handlers ${existing} and ${handler.id} share group "${handler.group}"`,
      );
    }
    idsByGroup.set(handler.group, handler.id);
  }
}
