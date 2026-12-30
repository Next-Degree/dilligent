/**
 * Magic link emails must point at the app's confirmation page, never at the
 * API's one-time verify endpoint. Email scanners open links before users do,
 * and a GET on verify uses up the token.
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
} from './magic-link-confirm-url';

const APP_URL = 'https://app.example.com';
const VERIFY_URL =
  'https://api.example.com/api/auth/magic-link/verify' +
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

afterAll(() => {
  if (originalSecret === undefined) {
    delete process.env.SECRET_KEY;
    return;
  }
  process.env.SECRET_KEY = originalSecret;
});

describe('buildMagicLinkConfirmUrl', () => {
  it('points at the app confirmation page, not the API verify endpoint', () => {
    const url = new URL(
      buildMagicLinkConfirmUrl({ verifyUrl: VERIFY_URL, appUrl: APP_URL }),
    );

    expect(url.origin).toBe(APP_URL);
    expect(url.pathname).toBe(MAGIC_LINK_CONFIRM_PATH);
  });

  it('forwards the token and callback URLs unchanged', () => {
    const url = new URL(
      buildMagicLinkConfirmUrl({ verifyUrl: VERIFY_URL, appUrl: APP_URL }),
    );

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
        appUrl: APP_URL,
      }),
    );

    expect(url.searchParams.has('utm_source')).toBe(false);
    expect(url.searchParams.has('redirect')).toBe(false);
  });

  it('ignores any path on the app URL', () => {
    const url = new URL(
      buildMagicLinkConfirmUrl({
        verifyUrl: VERIFY_URL,
        appUrl: `${APP_URL}/some/path`,
      }),
    );

    expect(url.pathname).toBe(MAGIC_LINK_CONFIRM_PATH);
  });

  it('throws when the verify URL has no token', () => {
    expect(() =>
      buildMagicLinkConfirmUrl({
        verifyUrl: 'https://api.example.com/api/auth/magic-link/verify',
        appUrl: APP_URL,
      }),
    ).toThrow('no token');
  });
});

describe('getAppUrl', () => {
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (originalAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
      return;
    }
    process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
  });

  it('uses NEXT_PUBLIC_APP_URL when set', () => {
    process.env.NEXT_PUBLIC_APP_URL = APP_URL;

    expect(getAppUrl()).toBe(APP_URL);
  });
});

describe('sendMagicLink', () => {
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = APP_URL;
    mockMagicLinkEmail.mockClear();
    mockTriggerEmail.mockClear();
  });

  afterAll(() => {
    if (originalAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
      return;
    }
    process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
  });

  it('emails the confirmation page URL instead of the verify URL', async () => {
    await getSendMagicLink()({ email: 'user@example.com', url: VERIFY_URL });

    expect(mockMagicLinkEmail).toHaveBeenCalledWith({
      email: 'user@example.com',
      url: buildMagicLinkConfirmUrl({ verifyUrl: VERIFY_URL, appUrl: APP_URL }),
    });
    expect(mockTriggerEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'user@example.com' }),
    );
  });

  it('never puts the API verify endpoint in the email', async () => {
    await getSendMagicLink()({ email: 'user@example.com', url: VERIFY_URL });

    const props: unknown = mockMagicLinkEmail.mock.calls[0]?.[0];
    expect(isRecord(props)).toBe(true);
    if (!isRecord(props)) return;
    expect(String(props.url)).not.toContain('/magic-link/verify');
  });
});
