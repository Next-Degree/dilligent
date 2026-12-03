import { describe, expect, it } from 'vitest';
import { buildAuthErrorCallbackUrl } from './auth-callback';

describe('buildAuthErrorCallbackUrl', () => {
  const origin = window.location.origin;

  it('returns to the sign-in page by default', () => {
    expect(buildAuthErrorCallbackUrl()).toBe(`${origin}/auth`);
  });

  it('keeps the invite code so the user can request a new link', () => {
    expect(buildAuthErrorCallbackUrl({ inviteCode: 'inv_1' })).toBe(
      `${origin}/auth?inviteCode=inv_1`,
    );
  });

  it('keeps a safe redirect path', () => {
    expect(buildAuthErrorCallbackUrl({ redirectTo: '/org_1/policies' })).toBe(
      `${origin}/auth?redirectTo=%2Forg_1%2Fpolicies`,
    );
  });

  it('drops an unsafe redirect', () => {
    expect(buildAuthErrorCallbackUrl({ redirectTo: 'https://evil.example' })).toBe(
      `${origin}/auth`,
    );
  });

  it('prefers the invite code over a redirect', () => {
    expect(buildAuthErrorCallbackUrl({ inviteCode: 'inv_1', redirectTo: '/org_1' })).toBe(
      `${origin}/auth?inviteCode=inv_1`,
    );
  });
});
