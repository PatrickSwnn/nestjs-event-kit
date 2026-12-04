import { Module, Global } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { InMemoryEventBus } from './in-memmory.event-bus';
import { PulsarEventBus } from './pulsar.event-bus';

@Global()
@Module({
  imports: [
    EventEmitterModule.forRoot({
      wildcard: true,
      delimiter: '.',
      maxListeners: 20,
    }),
  ],
  providers: [
    InMemoryEventBus,
    PulsarEventBus,
    {
      provide: 'EventBus',
      useFactory: (
        inMemoryEventBus: InMemoryEventBus,
        pulsarEventBus: PulsarEventBus,
      ) => {
        const driver = (
          process.env.EVENT_BUS_DRIVER ?? 'in-memory'
        ).toLowerCase();
        return driver === 'pulsar' ? pulsarEventBus : inMemoryEventBus;
      },
      inject: [InMemoryEventBus, PulsarEventBus],
    },
  ],
  exports: ['EventBus', InMemoryEventBus, PulsarEventBus],
})
export class EventBusModule {}
