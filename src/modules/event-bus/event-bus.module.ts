import { Module, Global } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { InMemoryEventBus } from './in-memmory.event-bus';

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
    {
        provide: "EventBus",
        useClass: InMemoryEventBus
    }

  ],
})
export class EventModule {}
