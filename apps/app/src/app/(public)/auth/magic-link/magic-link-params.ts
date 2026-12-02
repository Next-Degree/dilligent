/**
 * Query params the magic link confirmation page accepts and forwards to the
 * API's verify endpoint. Anything else in the URL is ignored.
 */
const MAGIC_LINK_PARAM_KEYS = [
  'token',
  'callbackURL',
  'newUserCallbackURL',
  'errorCallbackURL',
] as const;

type MagicLinkParamKey = (typeof MAGIC_LINK_PARAM_KEYS)[number];

export type MagicLinkParams = Partial<Record<MagicLinkParamKey, string>>;

type SearchParams = Record<string, string | string[] | undefined>;

export function pickMagicLinkParams(searchParams: SearchParams): MagicLinkParams {
  const params: MagicLinkParams = {};
  for (const key of MAGIC_LINK_PARAM_KEYS) {
    const value = searchParams[key];
    if (typeof value === 'string' && value.length > 0) {
      params[key] = value;
    }
  }
  return params;
}

/**
 * Builds the API verify URL the "Sign in" button navigates to. better-auth
 * validates the callback URLs against its trusted origins, sets the session
 * cookie, and redirects to callbackURL (or errorCallbackURL on failure).
 *
 * Returns null when there is no token to verify.
 */
export function buildMagicLinkVerifyUrl({
  apiUrl,
  params,
}: {
  apiUrl: string;
  params: MagicLinkParams;
}): string | null {
  if (!params.token) {
    return null;
  }

  const url = new URL('/api/auth/magic-link/verify', apiUrl);
  for (const key of MAGIC_LINK_PARAM_KEYS) {
    const value = params[key];
    if (value) {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}
