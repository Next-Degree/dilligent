/**
 * Magic link emails must point at the API's confirmation page, never at the
 * one-time verify endpoint. Email scanners open links before users do, and a
 * GET on verify uses up the token.
 */

const mockMagicLink = jest.fn((options: unknown) => ({
  id: 'magic-link',
  options,
}));
const mockMagicLinkEmail = jest.fn((props: unknown) => ({ props }));
const mockTriggerEmail = jest.fn((email: unknown) => Promise.resolve(email));
const originalSecret = process.env.SECRET_KEY;

// load-env is auth.server's first import, so this runs before it validates
// SECRET_KEY at module load.
jest.mock('../config/load-env', () => {
  process.env.SECRET_KEY = 'test-secret-key-at-least-16-chars';
  return {};
});
jest.mock('@trycompai/email', () => ({
  ChangeEmailConfirmationEmail: jest.fn(),
  MagicLinkEmail: (props: unknown) => mockMagicLinkEmail(props),
  OTPVerificationEmail: jest.fn(),
  VerifyEmail: jest.fn(),
}));
jest.mock('../email/trigger-email', () => ({
  triggerEmail: (email: unknown) => mockTriggerEmail(email),
}));
jest.mock('../email/templates/invite-member', () => ({
  InviteEmail: jest.fn(),
}));
jest.mock('@db', () => ({ db: {} }));
jest.mock('better-auth/social-providers', () => ({
  github: jest.fn(),
  google: jest.fn(),
  microsoft: jest.fn(),
}));
jest.mock('./mcp-oauth-plugin', () => ({
  buildMcpOAuthPlugins: jest.fn(() => []),
}));
jest.mock('better-auth', () => ({ betterAuth: jest.fn(() => ({})) }));
jest.mock('better-auth/adapters/prisma', () => ({
  prismaAdapter: jest.fn(() => ({})),
}));
jest.mock('better-auth/plugins', () => ({
  admin: jest.fn(() => ({})),
  bearer: jest.fn(() => ({})),
  emailOTP: jest.fn(() => ({})),
  magicLink: mockMagicLink,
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
  MAGIC_LINK_CONFIRM_PATH,
  buildMagicLinkConfirmUrl,
  getAppUrl,
  pickMagicLinkParams,
} from './magic-link-confirm-url';

const API_ORIGIN = 'https://api.example.com';
const VERIFY_URL =
  `${API_ORIGIN}/api/auth/magic-link/verify` +
  '?token=tok_123' +
  '&callbackURL=https%3A%2F%2Fapp.example.com%2Finvite%2Finv_1' +
  '&errorCallbackURL=https%3A%2F%2Fapp.example.com%2Fauth%3FinviteCode%3Dinv_1';

type SendMagicLink = (data: { email: string; url: string }) => Promise<void>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getSendMagicLink(): SendMagicLink {
  const options: unknown = mockMagicLink.mock.calls[0]?.[0];
  if (!isRecord(options) || typeof options.sendMagicLink !== 'function') {
    throw new Error('magicLink was not configured with sendMagicLink');
  }
  const send = options.sendMagicLink;
  return (data) => Promise.resolve(send(data));
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
    return;
  }
  process.env[name] = value;
}

afterAll(() => {
  restoreEnv('SECRET_KEY', originalSecret);
});

describe('buildMagicLinkConfirmUrl', () => {
  it('points at the confirmation page on the API that issued the token', () => {
    const url = new URL(buildMagicLinkConfirmUrl({ verifyUrl: VERIFY_URL }));

    expect(url.origin).toBe(API_ORIGIN);
    expect(url.pathname).toBe('/v1/auth/magic-link');
    expect(url.pathname).toBe(MAGIC_LINK_CONFIRM_PATH);
  });

  it('forwards the token and callback URLs unchanged', () => {
    const url = new URL(buildMagicLinkConfirmUrl({ verifyUrl: VERIFY_URL }));

    expect(url.searchParams.get('token')).toBe('tok_123');
    expect(url.searchParams.get('callbackURL')).toBe(
      'https://app.example.com/invite/inv_1',
    );
    expect(url.searchParams.get('errorCallbackURL')).toBe(
      'https://app.example.com/auth?inviteCode=inv_1',
    );
    expect(url.searchParams.has('newUserCallbackURL')).toBe(false);
  });

  it('drops query params the verify endpoint does not use', () => {
    const url = new URL(
      buildMagicLinkConfirmUrl({
        verifyUrl: `${VERIFY_URL}&utm_source=x&redirect=https%3A%2F%2Fevil.example`,
      }),
    );

    expect(url.searchParams.has('utm_source')).toBe(false);
    expect(url.searchParams.has('redirect')).toBe(false);
  });

  it('throws when the verify URL has no token', () => {
    expect(() =>
      buildMagicLinkConfirmUrl({
        verifyUrl: `${API_ORIGIN}/api/auth/magic-link/verify`,
      }),
    ).toThrow('no token');
  });
});

describe('pickMagicLinkParams', () => {
  it('keeps only non-empty string values of the forwarded params', () => {
    expect(
      pickMagicLinkParams({
        token: 'tok_123',
        callbackURL: '',
        errorCallbackURL: ['a', 'b'],
        newUserCallbackURL: { nested: 'x' },
        redirect: 'https://evil.example',
      }),
    ).toEqual({ token: 'tok_123' });
  });
});

describe('getAppUrl', () => {
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const originalAuthUrl = process.env.BETTER_AUTH_URL;

  afterEach(() => {
    restoreEnv('NEXT_PUBLIC_APP_URL', originalAppUrl);
    restoreEnv('BETTER_AUTH_URL', originalAuthUrl);
  });

  it('uses NEXT_PUBLIC_APP_URL first', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com';
    process.env.BETTER_AUTH_URL = 'https://auth.example.com';

    expect(getAppUrl()).toBe('https://app.example.com');
  });

  it('falls back to BETTER_AUTH_URL, then the production app', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.BETTER_AUTH_URL = 'https://auth.example.com';
    expect(getAppUrl()).toBe('https://auth.example.com');

    delete process.env.BETTER_AUTH_URL;
    expect(getAppUrl()).toBe('https://app.withpickle.dev');
  });
});

describe('sendMagicLink', () => {
  beforeEach(() => {
    mockMagicLinkEmail.mockClear();
    mockTriggerEmail.mockClear();
  });

  it('emails the API confirmation page with the token', async () => {
    await getSendMagicLink()({ email: 'user@example.com', url: VERIFY_URL });

    const props: unknown = mockMagicLinkEmail.mock.calls[0]?.[0];
    if (!isRecord(props)) throw new Error('MagicLinkEmail was not rendered');
    expect(props.email).toBe('user@example.com');
    const url = new URL(String(props.url));
    expect(`${url.origin}${url.pathname}`).toBe(
      `${API_ORIGIN}/v1/auth/magic-link`,
    );
    expect(url.searchParams.get('token')).toBe('tok_123');
    expect(mockTriggerEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'user@example.com' }),
    );
  });

  it('never puts the API verify endpoint in the email', async () => {
    await getSendMagicLink()({ email: 'user@example.com', url: VERIFY_URL });

    const props: unknown = mockMagicLinkEmail.mock.calls[0]?.[0];
    if (!isRecord(props)) throw new Error('MagicLinkEmail was not rendered');
    expect(String(props.url)).not.toContain('/magic-link/verify');
  });
});
