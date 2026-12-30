import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from './proxy';

function request(path: string): NextRequest {
  return new NextRequest(new URL(path, 'https://app.example.com'));
}

function redirectLocation(response: Response): string | null {
  return response.headers.get('location');
}

describe('proxy auth gating', () => {
  it('lets a signed-out user open the magic link confirmation page', async () => {
    const response = await proxy(request('/auth/magic-link?token=tok_123'));

    expect(redirectLocation(response)).toBeNull();
  });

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
