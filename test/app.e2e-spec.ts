import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { closeTestApp, setupTestApp } from './e2e/setup';
import { teardownTestDatabase } from './e2e/teardown';
import { resetDatabase } from './e2e/utils/db';

jest.setTimeout(120000);

describe('App e2e', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const testContext = await setupTestApp();
    app = testContext.app;
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    if (app) {
      await closeTestApp(app);
    }

    await teardownTestDatabase();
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
    const payload = {
      email: 'demo@example.com',
      fullName: 'Demo User',
      password: 'secret123',
    };

    const signUpResponse = await request(app.getHttpServer())
      .post('/api/auth/sign-up')
      .send(payload)
      .expect(201);

    expect(signUpResponse.body.success).toBe(true);
    expect(signUpResponse.body.message).toEqual(
      expect.objectContaining({
        message: 'User signed up successfully',
        user: expect.objectContaining({
          email: payload.email,
          fullName: payload.fullName,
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
          email: payload.email,
          fullName: payload.fullName,
          id: expect.any(String),
        }),
      ],
    });
  });
});
