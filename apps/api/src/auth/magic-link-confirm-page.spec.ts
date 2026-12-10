import { createHash } from 'node:crypto';
import {
  MAGIC_LINK_PAGE_CSP,
  escapeHtml,
  renderIncompleteLinkPage,
  renderMagicLinkConfirmPage,
} from './magic-link-confirm-page';

const PARAMS = {
  token: 'tok_123',
  callbackURL: 'https://app.example.com/invite/inv_1',
  errorCallbackURL: 'https://app.example.com/auth?inviteCode=inv_1',
};

function cspDirective(name: string): string[] {
  const directive = MAGIC_LINK_PAGE_CSP.split(';')
    .map((part) => part.trim().split(/\s+/))
    .find(([directiveName]) => directiveName === name);
  return directive ? directive.slice(1) : [];
}

function inlineBlocks(html: string, tag: 'script' | 'style'): string[] {
  const pattern = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  return [...html.matchAll(pattern)].map((match) => match[1] ?? '');
}

function hashSource(content: string): string {
  return `'sha256-${createHash('sha256').update(content).digest('base64')}'`;
}

describe('renderMagicLinkConfirmPage', () => {
  const html = renderMagicLinkConfirmPage(PARAMS);

  it('submits the params to the verify endpoint only from a form', () => {
    expect(html).toContain(
      '<form id="f" method="get" action="/api/auth/magic-link/verify">',
    );
    expect(html).toContain(
      '<input type="hidden" name="token" value="tok_123">',
    );
    expect(html).toContain(
      '<input type="hidden" name="errorCallbackURL" value="https://app.example.com/auth?inviteCode=inv_1">',
    );
    expect(html).toContain('<button type="submit">Sign in</button>');
  });

  it('has no link a scanner could follow to use the token', () => {
    expect(html).not.toMatch(/href=/);
    expect(html).not.toMatch(/magic-link\/verify\?/);
  });

  it('escapes param values so they cannot inject markup', () => {
    const page = renderMagicLinkConfirmPage({
      token: '"><script>alert(1)</script>',
    });

    expect(page).not.toContain('<script>alert(1)</script>');
    expect(page).toContain(
      'value="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"',
    );
  });
});

describe('the confirmation page sends no token to telemetry', () => {
  const html = renderMagicLinkConfirmPage(PARAMS);

  it('loads no external scripts, styles, images or frames', () => {
    expect(html).not.toMatch(/<script[^>]*\ssrc=/i);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/<iframe\b/i);
    expect(html).not.toMatch(/posthog|sentry|vercel|dub\.co|analytics/i);
  });

  it('blocks every network request in the CSP except the form submit', () => {
    expect(cspDirective('default-src')).toEqual(["'none'"]);
    expect(cspDirective('connect-src')).toEqual([]);
    expect(cspDirective('img-src')).toEqual([]);
    expect(MAGIC_LINK_PAGE_CSP).not.toContain('unsafe-inline');
    expect(MAGIC_LINK_PAGE_CSP).not.toContain('http');
  });

  it('only allows the exact inline script and style on the page', () => {
    const scripts = inlineBlocks(html, 'script');
    const styles = inlineBlocks(html, 'style');

    expect(scripts).toHaveLength(1);
    expect(styles).toHaveLength(1);
    expect(cspDirective('script-src')).toEqual([hashSource(scripts[0] ?? '')]);
    expect(cspDirective('style-src')).toEqual([hashSource(styles[0] ?? '')]);
  });
});

describe('renderIncompleteLinkPage', () => {
  it('explains the problem and links back to the app sign-in page', () => {
    const html = renderIncompleteLinkPage({
      signInUrl: 'https://app.example.com/auth',
    });

    expect(html).toContain('This sign-in link is incomplete');
    expect(html).toContain('href="https://app.example.com/auth"');
    expect(html).not.toContain('<form');
  });
});

describe('escapeHtml', () => {
  it('escapes the characters that matter in attributes and text', () => {
    expect(escapeHtml(`<a href="x" title='y'>&`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;',
    );
  });
});
