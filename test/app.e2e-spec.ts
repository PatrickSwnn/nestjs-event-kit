import type { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { EmailService } from '../src/modules/email/email.service';
import { eventually } from '../src/libs/events/testing/eventually';
import type { PrismaService } from '../src/libs/database/prisma.service';
import { closeTestApp, setupTestApp } from './e2e/setup';
import { truncateTables } from './e2e/utils/test-app';

jest.setTimeout(120000);

const SIGN_UP_PATH = '/api/auth/sign-up';
const CORRELATION_HEADER = 'x-correlation-id';

const validSignUp = {
  email: 'demo@example.com',
  fullName: 'Demo User',
  password: 'secret123',
};

describe('App e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sendEmail: jest.SpyInstance;

  beforeAll(async () => {
    sendEmail = jest.spyOn(EmailService.prototype, 'sendEmail');
    const testContext = await setupTestApp();
    app = testContext.app;
    prisma = testContext.prisma;
  });

  beforeEach(async () => {
    await truncateTables(prisma);
    sendEmail.mockClear();
  });

  afterAll(async () => {
    if (app) {
      await closeTestApp(app);
    }
    sendEmail.mockRestore();
  });

  it('returns the wrapped app hello output', () => {
    return request(app.getHttpServer())
      .get('/api/app')
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          success: true,
          message: 'Hello World!',
        });
      });
  });

  it('signs up a user and keeps the response shape stable', async () => {
    const signUpResponse = await request(app.getHttpServer())
      .post(SIGN_UP_PATH)
      .send(validSignUp)
      .expect(201);

    expect(signUpResponse.body.success).toBe(true);
    expect(signUpResponse.body.message).toEqual(
      expect.objectContaining({
        message: 'User signed up successfully',
        user: expect.objectContaining({
          email: validSignUp.email,
          fullName: validSignUp.fullName,
          id: expect.any(String),
        }),
      }),
    );

    const usersResponse = await request(app.getHttpServer())
      .get('/api/users/all')
      .expect(200);

    expect(usersResponse.body).toEqual({
      success: true,
      message: [
        expect.objectContaining({
          email: validSignUp.email,
          fullName: validSignUp.fullName,
          id: expect.any(String),
        }),
      ],
    });
  });

  it('sends the welcome email exactly once, keyed by the outbox event id', async () => {
    await request(app.getHttpServer())
      .post(SIGN_UP_PATH)
      .send(validSignUp)
      .expect(201);

    await eventually(() => sendEmail.mock.calls.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 300));

    const [outboxEvent] = await prisma.outboxEvent.findMany();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: validSignUp.email,
        idempotencyKey: outboxEvent.id,
      }),
    );
  });

  it('rejects a duplicate email with 409 and keeps a single outbox row', async () => {
    await request(app.getHttpServer())
      .post(SIGN_UP_PATH)
      .send(validSignUp)
      .expect(201);

    await request(app.getHttpServer())
      .post(SIGN_UP_PATH)
      .send(validSignUp)
      .expect(409);

    expect(await prisma.outboxEvent.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
  });

  it('propagates the correlation id to the outbox envelope and response', async () => {
    const response = await request(app.getHttpServer())
      .post(SIGN_UP_PATH)
      .set(CORRELATION_HEADER, 'e2e-123')
      .send(validSignUp)
      .expect(201);

    const [outboxEvent] = await prisma.outboxEvent.findMany();
    expect(response.headers[CORRELATION_HEADER]).toBe('e2e-123');
    expect(outboxEvent.envelope).toEqual(
      expect.objectContaining({ correlationId: 'e2e-123' }),
    );
  });

  it('rejects an invalid body with 400 and writes no rows', async () => {
    await request(app.getHttpServer())
      .post(SIGN_UP_PATH)
      .send({ email: 'not-an-email', fullName: '', password: 'x' })
      .expect(400);

    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.outboxEvent.count()).toBe(0);
  });
});
