import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proxy } from './proxy';

function request(path: string, cookie?: string): NextRequest {
  const headers = cookie ? { cookie } : undefined;
  return new NextRequest(new URL(path, 'https://app.example.com'), { headers });
}

function redirectLocation(response: Response): string | null {
  return response.headers.get('location');
}

describe('proxy magic link redirect', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.example.com');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends old magic links to the API confirmation page with the same params', async () => {
    const response = await proxy(
      request('/auth/magic-link?token=tok_123&callbackURL=https%3A%2F%2Fapp.example.com%2F'),
    );

    const location = new URL(redirectLocation(response) ?? '');
    expect(`${location.origin}${location.pathname}`).toBe(
      'https://api.example.com/v1/auth/magic-link',
    );
    expect(location.searchParams.get('token')).toBe('tok_123');
    expect(location.searchParams.get('callbackURL')).toBe('https://app.example.com/');
  });

  it('redirects signed-in users too, so the app never renders the token', async () => {
    const response = await proxy(
      request('/auth/magic-link?token=tok_123', 'local.session_token=abc'),
    );

    expect(redirectLocation(response)).toContain('https://api.example.com/v1/auth/magic-link');
  });
});

describe('proxy auth gating', () => {
  it('still sends a signed-out user on other /auth routes to the sign-in page', async () => {
    const response = await proxy(request('/auth/magic-link-other'));

    expect(redirectLocation(response)).toContain('/auth?');
  });

  it('still sends a signed-out user on app routes to the sign-in page', async () => {
    const response = await proxy(request('/org_1/policies'));

    expect(redirectLocation(response)).toContain('/auth?');
  });
});

describe('proxy organization in the URL', () => {
  const signedIn = (path: string) =>
    new NextRequest(`http://localhost:3000${path}`, {
      headers: {
        cookie: 'better-auth.session_token=t',
        // A browser must not choose the organization server calls act on.
        'x-url-organization-id': 'org_spoofed',
      },
    });
  const forwarded = (response: Response) =>
    response.headers.get('x-middleware-request-x-url-organization-id');

  it('forwards the organization a page URL names to server components', async () => {
    expect(forwarded(await proxy(signedIn('/org_b2/people?_rsc=1')))).toBe('org_b2');
    expect(forwarded(await proxy(signedIn('/org_b2/people?intent=x')))).toBe('org_b2');
    expect(forwarded(await proxy(signedIn('/onboarding/org_b2')))).toBe('org_b2');
    expect(forwarded(await proxy(signedIn('/org_b2/settings/billing/add-ons/x')))).toBe('org_b2');
  });

  it('forwards none, and drops a spoofed value, outside an organization URL', async () => {
    expect(forwarded(await proxy(signedIn('/setup')))).toBeNull();
    expect(forwarded(await proxy(signedIn('/no-access')))).toBeNull();
  });
});
