import { createHash } from 'node:crypto';
import {
  MAGIC_LINK_VERIFY_PATH,
  type MagicLinkParams,
} from './magic-link-confirm-url';

/**
 * Static HTML for the magic link confirmation page. No external scripts,
 * styles, fonts or images, and the CSP blocks network requests, so nothing on
 * this page can send the token anywhere except the verify form.
 */

const STYLES = `
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:16px;background:#fff;color:#0a0a0a;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
main{width:100%;max-width:448px}
.card{border:1px solid #e5e5e5;border-radius:6px;padding:24px 16px;text-align:center}
@media (min-width:640px){.card{padding:32px 24px}}
svg{width:40px;height:40px}
h1{font-size:20px;font-weight:500;margin:16px 0 8px}
p{margin:0;color:#525252;line-height:1.5}
.hint{font-size:13px;margin-top:20px}
button,.link{display:block;width:100%;margin-top:24px;padding:12px 16px;border-radius:4px;font:inherit;font-size:14px;text-decoration:none}
button{border:0;background:#00523c;color:#fff;cursor:pointer}
button:disabled{opacity:.7;cursor:default}
.link{border:1px solid #e5e5e5;color:#0a0a0a}
.alert{color:#b91c1c}
@media (prefers-color-scheme:dark){body{background:#0a0a0a;color:#fafafa}.card,.link{border-color:#262626}p{color:#a3a3a3}.link{color:#fafafa}.alert{color:#f87171}}
`;

// Disables the button on submit so a double click can't send the token twice,
// and re-enables it when the page is restored with the browser's Back button.
const SCRIPT = `(function(){var f=document.getElementById('f');if(!f)return;var b=f.querySelector('button');f.addEventListener('submit',function(e){if(b.disabled){e.preventDefault();return}b.disabled=true;b.textContent='Signing in\\u2026'});window.addEventListener('pageshow',function(){b.disabled=false;b.textContent='Sign in'})})();`;

function sha256(content: string): string {
  return `'sha256-${createHash('sha256').update(content).digest('base64')}'`;
}

/**
 * Only the inline script and style above may run. connect-src stays 'none'
 * (from default-src) so no analytics or fetch can leave the page. form-action
 * is left unset on purpose: browsers apply it to the verify redirect back to
 * the app, which would block sign-in.
 */
export const MAGIC_LINK_PAGE_CSP = [
  "default-src 'none'",
  `script-src ${sha256(SCRIPT)}`,
  `style-src ${sha256(STYLES)}`,
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const LOGO = `<svg viewBox="0 0 1254 1254" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Dilligent"><rect width="1254" height="1254" rx="200" fill="#D4F500"/><g transform="translate(0,1254) scale(0.1,-0.1)" fill="#052E23"><path d="M3200 10123 c-37 -14 -74 -49 -91 -87 -18 -39 -19 -90 -19 -1151 0 -698 4 -1123 10 -1144 13 -46 65 -99 110 -111 20 -6 197 -10 416 -10 371 0 382 -1 408 -21 52 -41 50 20 53 -1314 3 -1202 2 -1252 -16 -1291 -34 -74 -36 -74 -468 -74 -373 0 -379 0 -423 -22 -33 -17 -51 -35 -67 -68 l-23 -44 0 -1126 0 -1126 23 -44 c12 -25 37 -55 56 -67 l34 -23 2029 0 c2020 0 2030 0 2111 21 81 20 121 40 712 352 284 150 794 415 1097 571 272 140 291 152 348 212 78 84 87 103 171 361 39 120 137 421 219 668 82 248 198 601 259 785 60 184 142 434 182 555 l73 220 0 140 c0 134 -2 145 -38 255 -413 1270 -759 2299 -794 2360 -51 89 -125 149 -292 234 -196 100 -945 487 -1325 686 -462 241 -543 279 -620 295 -60 13 -363 15 -2095 14 -1114 0 -2032 -3 -2040 -6z m5278 -2266 c332 -332 354 -356 359 -395 3 -24 0 -55 -7 -72 -15 -37 -2794 -2808 -2829 -2821 -14 -6 -38 -7 -53 -3 -37 8 -1536 1507 -1556 1556 -28 66 -18 79 348 444 349 349 381 375 433 355 12 -5 186 -174 387 -375 363 -364 365 -366 406 -366 l42 0 1003 1011 c552 556 1013 1015 1024 1020 61 26 70 19 443 -354z"/></g></svg>`;

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

function layout(body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>Sign in | Dilligent</title>
<style>${STYLES}</style>
</head>
<body><main><div class="card">${LOGO}${body}</div></main></body>
</html>`;
}

export function renderMagicLinkConfirmPage(params: MagicLinkParams): string {
  // Hidden fields, not a link, so scanners that follow URLs in the page have
  // nothing to open. The browser builds the verify URL only on submit.
  const fields = Object.entries(params)
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`,
    )
    .join('');

  return layout(`<h1>Sign in to Dilligent</h1>
<p>Click the button below to finish signing in.</p>
<form id="f" method="get" action="${MAGIC_LINK_VERIFY_PATH}">${fields}<button type="submit">Sign in</button></form>
<p class="hint">This link works once and expires one hour after it was sent.</p>
<script>${SCRIPT}</script>`);
}

export function renderIncompleteLinkPage({
  signInUrl,
}: {
  signInUrl: string;
}): string {
  return layout(`<h1 class="alert">This sign-in link is incomplete</h1>
<p>Go back to the sign-in page and request a new link.</p>
<a class="link" href="${escapeHtml(signInUrl)}">Back to sign in</a>`);
}
