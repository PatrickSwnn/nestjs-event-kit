import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { loadEnvConfigs } from './configs/env.config';
import { buildAPIDocs } from './configs/api-docs.config';
import { setUpWebPageHosting } from './configs/webpage-hosting';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();
  app.setGlobalPrefix('api');
  const { appConfig, serverConfig } = loadEnvConfigs();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  buildAPIDocs(app, appConfig.appEnvironment);
  setUpWebPageHosting(app);

  const PORT = serverConfig.port;

  app.enableCors({
    origin: serverConfig.allowedOrigins,
    credentials: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: [
      'Origin',
      'X-Requested-With',
      'Content-Type',
      'Accept',
      'Authorization',
    ],
  });
  await app.listen(PORT, () =>
    new Logger('Bootstrap').log(`Server is running on port ${PORT}`),
  );
}
void bootstrap();
