/**
 * Magic link emails point at a confirmation page served by the API instead of
 * the API's verify endpoint.
 *
 * Verify is a one-time GET: whoever opens the link first uses up the token.
 * Corporate email scanners (Microsoft Safe Links, Mimecast, etc.) open links
 * before the recipient does, so users got "invalid link" or hit the rate
 * limit. The confirmation page only calls verify when the user clicks
 * "Sign in", which scanners don't do.
 *
 * The page lives on the API, not the app, so the token never reaches the
 * app's browser analytics (PostHog, Vercel, Dub, Sentry), and it is always
 * served by the same API that issued the token.
 */

export const MAGIC_LINK_CONFIRM_PATH = '/v1/auth/magic-link';
export const MAGIC_LINK_VERIFY_PATH = '/api/auth/magic-link/verify';

/** Query params the confirmation page forwards to the verify endpoint. */
export const FORWARDED_PARAMS = [
  'token',
  'callbackURL',
  'newUserCallbackURL',
  'errorCallbackURL',
] as const;

export type MagicLinkParams = Partial<
  Record<(typeof FORWARDED_PARAMS)[number], string>
>;

export function getAppUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.BETTER_AUTH_URL ??
    'https://app.withpickle.dev'
  );
}

/** Keeps only the forwarded params, and only when they are non-empty strings. */
export function pickMagicLinkParams(
  query: Record<string, unknown>,
): MagicLinkParams {
  const params: MagicLinkParams = {};
  for (const key of FORWARDED_PARAMS) {
    const value = query[key];
    if (typeof value === 'string' && value.length > 0) {
      params[key] = value;
    }
  }
  return params;
}

/**
 * Turns better-auth's verify URL into the confirmation page URL on the same
 * origin, so the page always talks to the API that issued the token.
 */
export function buildMagicLinkConfirmUrl({
  verifyUrl,
}: {
  verifyUrl: string;
}): string {
  const source = new URL(verifyUrl);
  const params = pickMagicLinkParams(
    Object.fromEntries(source.searchParams.entries()),
  );
  if (!params.token) {
    throw new Error('Magic link verify URL has no token');
  }

  const confirmUrl = new URL(MAGIC_LINK_CONFIRM_PATH, source.origin);
  for (const [key, value] of Object.entries(params)) {
    confirmUrl.searchParams.set(key, value);
  }
  return confirmUrl.toString();
}
