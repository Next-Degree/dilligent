import { describe, expect, it } from 'vitest';
import { buildMagicLinkVerifyUrl, pickMagicLinkParams } from './magic-link-params';

const API_URL = 'https://api.example.com';

describe('pickMagicLinkParams', () => {
  it('keeps the token and callback URLs', () => {
    expect(
      pickMagicLinkParams({
        token: 'tok_123',
        callbackURL: 'https://app.example.com/invite/inv_1',
        newUserCallbackURL: 'https://app.example.com/setup',
        errorCallbackURL: 'https://app.example.com/auth',
      }),
    ).toEqual({
      token: 'tok_123',
      callbackURL: 'https://app.example.com/invite/inv_1',
      newUserCallbackURL: 'https://app.example.com/setup',
      errorCallbackURL: 'https://app.example.com/auth',
    });
  });

  it('drops unknown, empty and repeated params', () => {
    expect(
      pickMagicLinkParams({
        token: 'tok_123',
        callbackURL: '',
        errorCallbackURL: ['https://a.example', 'https://b.example'],
        redirect: 'https://evil.example',
      }),
    ).toEqual({ token: 'tok_123' });
  });
});

describe('buildMagicLinkVerifyUrl', () => {
  it('targets the API verify endpoint with the forwarded params', () => {
    const verifyUrl = buildMagicLinkVerifyUrl({
      apiUrl: API_URL,
      params: {
        token: 'tok_123',
        callbackURL: 'https://app.example.com/invite/inv_1',
        errorCallbackURL: 'https://app.example.com/auth?inviteCode=inv_1',
      },
    });
    expect(verifyUrl).not.toBeNull();
    const url = new URL(verifyUrl ?? '');

    expect(url.origin).toBe(API_URL);
    expect(url.pathname).toBe('/api/auth/magic-link/verify');
    expect(url.searchParams.get('token')).toBe('tok_123');
    expect(url.searchParams.get('callbackURL')).toBe('https://app.example.com/invite/inv_1');
    expect(url.searchParams.get('errorCallbackURL')).toBe(
      'https://app.example.com/auth?inviteCode=inv_1',
    );
  });

  it('returns null without a token', () => {
    expect(
      buildMagicLinkVerifyUrl({
        apiUrl: API_URL,
        params: { callbackURL: 'https://app.example.com/' },
      }),
    ).toBeNull();
  });
});
