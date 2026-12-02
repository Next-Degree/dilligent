/**
 * Guards the better-auth rate limit overrides.
 *
 * The app treats a 429 from `/get-session` as "not signed in", so the default
 * limit (100 per 10s, shared by all server-side session checks from the app's
 * IP) logs users out. The override raises it without removing it.
 */

const mockBetterAuth = jest.fn((options: unknown) => ({ options }));
const originalSecret = process.env.SECRET_KEY;

// load-env is auth.server's first import, so this runs before it validates
// SECRET_KEY at module load.
jest.mock('../config/load-env', () => {
  process.env.SECRET_KEY = 'test-secret-key-at-least-16-chars';
  return {};
});
jest.mock('@trycompai/email', () => ({
  ChangeEmailConfirmationEmail: jest.fn(),
  MagicLinkEmail: jest.fn(),
  OTPVerificationEmail: jest.fn(),
  VerifyEmail: jest.fn(),
}));
jest.mock('../email/trigger-email', () => ({ triggerEmail: jest.fn() }));
jest.mock('../email/templates/invite-member', () => ({
  InviteEmail: jest.fn(),
}));
jest.mock('@db', () => ({ db: {} }));
jest.mock('better-auth', () => ({ betterAuth: mockBetterAuth }));
jest.mock('better-auth/adapters/prisma', () => ({
  prismaAdapter: jest.fn(() => ({})),
}));
jest.mock('better-auth/plugins', () => ({
  admin: jest.fn(() => ({})),
  bearer: jest.fn(() => ({})),
  emailOTP: jest.fn(() => ({})),
  magicLink: jest.fn(() => ({})),
  multiSession: jest.fn(() => ({})),
  organization: jest.fn(() => ({})),
}));
jest.mock('better-auth/api', () => ({
  APIError: class APIError extends Error {},
  createAuthMiddleware: jest.fn((handler: unknown) => handler),
  getSessionFromCtx: jest.fn(),
}));
jest.mock('better-auth/crypto', () => ({ verifyJWT: jest.fn() }));
jest.mock('@trycompai/auth', () => ({ ac: {}, allRoles: {} }));
jest.mock('@upstash/redis', () => ({
  Redis: jest.fn().mockImplementation(() => ({
    get: jest.fn(),
    set: jest.fn(),
  })),
}));

import './auth.server';
import {
  GET_SESSION_RATE_LIMIT,
  authRateLimitOptions,
} from './auth-rate-limit';

const BETTER_AUTH_DEFAULT_MAX = 100;
const BETTER_AUTH_DEFAULT_WINDOW = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

describe('auth rate limit overrides', () => {
  afterAll(() => {
    if (originalSecret === undefined) {
      delete process.env.SECRET_KEY;
      return;
    }
    process.env.SECRET_KEY = originalSecret;
  });

  it('raises /get-session above the better-auth default', () => {
    expect(GET_SESSION_RATE_LIMIT.window).toBe(BETTER_AUTH_DEFAULT_WINDOW);
    expect(GET_SESSION_RATE_LIMIT.max).toBeGreaterThan(BETTER_AUTH_DEFAULT_MAX);
  });

  it('keeps /get-session rate limited rather than disabling it', () => {
    const rule = authRateLimitOptions.customRules?.['/get-session'];
    expect(rule).toEqual(GET_SESSION_RATE_LIMIT);
  });

  it('only overrides /get-session', () => {
    expect(Object.keys(authRateLimitOptions.customRules ?? {})).toEqual([
      '/get-session',
    ]);
  });

  it('does not change whether rate limiting is enabled or where it is stored', () => {
    expect(authRateLimitOptions.enabled).toBeUndefined();
    expect(authRateLimitOptions.storage).toBeUndefined();
    expect(authRateLimitOptions.window).toBeUndefined();
    expect(authRateLimitOptions.max).toBeUndefined();
  });

  it('passes the overrides to better-auth', () => {
    expect(mockBetterAuth).toHaveBeenCalledTimes(1);
    const options: unknown = mockBetterAuth.mock.calls[0]?.[0];
    expect(isRecord(options)).toBe(true);
    if (!isRecord(options)) return;

    expect(options.rateLimit).toBe(authRateLimitOptions);
  });
});
