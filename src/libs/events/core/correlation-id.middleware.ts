import { Injectable } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { CORRELATION_ID_HEADER, resolveCorrelationId } from './correlation-id';
import { runInEventContext } from './event-context';

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction): void {
    const correlationId = resolveCorrelationId(
      request.headers[CORRELATION_ID_HEADER],
      randomUUID,
    );
    response.setHeader(CORRELATION_ID_HEADER, correlationId);
    runInEventContext({ correlationId }, next);
  }
}
