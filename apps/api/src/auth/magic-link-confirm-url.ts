/**
 * Magic link emails point at a confirmation page in the app instead of the
 * API's verify endpoint.
 *
 * Verify is a one-time GET: whoever opens the link first uses up the token.
 * Corporate email scanners (Microsoft Safe Links, Mimecast, etc.) open links
 * before the recipient does, so users got "invalid link" or hit the rate
 * limit. The confirmation page only calls verify when the user clicks
 * "Sign in", which scanners don't do.
 */

export const MAGIC_LINK_CONFIRM_PATH = '/auth/magic-link';

/** Query params the confirmation page forwards to the verify endpoint. */
const FORWARDED_PARAMS = [
  'token',
  'callbackURL',
  'newUserCallbackURL',
  'errorCallbackURL',
] as const;

export function getAppUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.BETTER_AUTH_URL ??
    'https://app.withpickle.dev'
  );
}

export function buildMagicLinkConfirmUrl({
  verifyUrl,
  appUrl,
}: {
  verifyUrl: string;
  appUrl: string;
}): string {
  const source = new URL(verifyUrl);
  if (!source.searchParams.get('token')) {
    throw new Error('Magic link verify URL has no token');
  }

  const confirmUrl = new URL(MAGIC_LINK_CONFIRM_PATH, appUrl);
  for (const key of FORWARDED_PARAMS) {
    const value = source.searchParams.get(key);
    if (value) {
      confirmUrl.searchParams.set(key, value);
    }
  }
  return confirmUrl.toString();
}
