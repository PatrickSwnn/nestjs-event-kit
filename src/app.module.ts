import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { DatabaseModule } from './libs/database/database.module';
import { EventsModule } from './libs/events/events.module';
import { parseTransportOptions } from './libs/events/transports/transport-options';
import { EmailModule } from './modules/email/email.module';
import { UserModule } from './modules/user/user.module';
import { AuthModule } from './modules/auth/auth.module';

const DEFAULT_EVENT_SOURCE = 'nestjs-event-kit';
const TRANSPORT_ENV_KEYS = [
  'EVENT_TRANSPORT',
  'PULSAR_SERVICE_URL',
  'PULSAR_TENANT',
  'PULSAR_NAMESPACE',
  'PULSAR_TOPIC_PREFIX',
];

function readTransportEnv(config: ConfigService) {
  return Object.fromEntries(
    TRANSPORT_ENV_KEYS.map((key) => [key, config.get<string>(key)]),
  );
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    DatabaseModule,
    EventsModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        source: config.get<string>('EVENT_SOURCE') || DEFAULT_EVENT_SOURCE,
        transport: parseTransportOptions(readTransportEnv(config)),
      }),
    }),
    EmailModule,
    UserModule,
    AuthModule,
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'public'),
      exclude: ['/api*', '/web-page'],
    }),
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
