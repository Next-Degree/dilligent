/**
 * Guards client IP resolution for better-auth rate limiting.
 *
 * Without a resolvable client IP, better-auth rate limits every client from one
 * shared per-path bucket. Email link scanners then exhaust the magic link limit
 * (5 req/min) for all users. Railway's edge sets `X-Real-IP` to the client
 * address, so better-auth must read that header.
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
import { CLIENT_IP_HEADERS, authIpAddressOptions } from './auth-client-ip';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getAuthOptions(): Record<string, unknown> {
  const options: unknown = mockBetterAuth.mock.calls[0]?.[0];
  if (!isRecord(options)) {
    throw new Error('betterAuth was not called with an options object');
  }
  return options;
}

describe('auth client IP resolution', () => {
  afterAll(() => {
    if (originalSecret === undefined) {
      delete process.env.SECRET_KEY;
      return;
    }
    process.env.SECRET_KEY = originalSecret;
  });

  it('reads the client IP only from x-real-ip', () => {
    expect(CLIENT_IP_HEADERS).toEqual(['x-real-ip']);
    expect(authIpAddressOptions.ipAddressHeaders).toEqual(['x-real-ip']);
  });

  it('does not trust client-settable forwarding headers', () => {
    expect(CLIENT_IP_HEADERS).not.toContain('x-forwarded-for');
  });

  it('keeps IP tracking enabled so rate limits stay per client', () => {
    expect(authIpAddressOptions.disableIpTracking).toBeUndefined();
  });

  it('passes the IP options to better-auth', () => {
    expect(mockBetterAuth).toHaveBeenCalledTimes(1);
    const advanced = getAuthOptions().advanced;
    expect(isRecord(advanced)).toBe(true);
    if (!isRecord(advanced)) return;

    expect(advanced.ipAddress).toEqual({ ipAddressHeaders: ['x-real-ip'] });
  });
});
