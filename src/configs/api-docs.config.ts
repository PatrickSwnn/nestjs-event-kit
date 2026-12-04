import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { AppEnvironment } from './types/env';

export function buildAPIDocs(app: INestApplication, env: AppEnvironment) {
  if (env === 'Production') return;
  const config = new DocumentBuilder()
    .setTitle('API Documentation')
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'Authorization',
        description: 'Enter JWT token',
        in: 'header',
      },
      'bearer-token',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('/swagger-docs', app, document, {
    jsonDocumentUrl: 'swagger-json',
    swaggerOptions: {
      operationsSorter: 'method',
    },
  });
}
