import { type INestApplication, VersioningType } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import helmet from 'helmet';
import request from 'supertest';
import { MagicLinkConfirmController } from './magic-link-confirm.controller';
import { MAGIC_LINK_PAGE_CSP } from './magic-link-confirm-page';

describe('MagicLinkConfirmController', () => {
  let app: INestApplication;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com';
    const module = await Test.createTestingModule({
      // Same global throttler as AppModule, at a limit the tests would hit.
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 2 }])],
      controllers: [MagicLinkConfirmController],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    }).compile();

    app = module.createNestApplication();
    // Mirrors main.ts so the test proves the page replaces helmet's CSP.
    app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
          },
        },
      }),
    );
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (originalAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
      return;
    }
    process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
  });

  it('renders the confirmation form without signing in', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/auth/magic-link')
      .query({ token: 'tok_123', utm_source: 'mail' })
      .expect(200);

    expect(res.text).toContain('name="token" value="tok_123"');
    expect(res.text).not.toContain('utm_source');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('replaces the global CSP and locks down caching and referrers', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/auth/magic-link')
      .query({ token: 'tok_123' });

    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['content-security-policy']).toBe(MAGIC_LINK_PAGE_CSP);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
  });

  it('is not throttled, since email scanners open it too', async () => {
    const server = app.getHttpServer();
    for (let i = 0; i < 5; i++) {
      await request(server)
        .get('/v1/auth/magic-link')
        .query({ token: 'tok_123' })
        .expect(200);
    }
  });

  it('shows the incomplete link page when there is no token', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/auth/magic-link?token=a&token=b')
      .expect(200);

    expect(res.text).toContain('This sign-in link is incomplete');
    expect(res.text).toContain('href="https://app.example.com/auth"');
    expect(res.text).not.toContain('<form');
  });
});
