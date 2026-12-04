import type { NestExpressApplication } from '@nestjs/platform-express';
import * as path from 'path';
import { engine } from 'express-handlebars';

export function setUpWebPageHosting(app: NestExpressApplication) {
  // app.setBaseViewsDir(join(__dirname, '..', 'views'));
  // app.setViewEngine('hbs')
  app.engine(
    'hbs',
    engine({
      extname: '.hbs',
      layoutsDir: path.join(__dirname, '..', 'views'),
    }),
  );
  app.setViewEngine('hbs');
  app.setBaseViewsDir(path.join(__dirname, '..', 'views'));
}
