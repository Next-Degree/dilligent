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
