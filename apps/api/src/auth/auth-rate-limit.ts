import type { BetterAuthRateLimitOptions } from 'better-auth';

/**
 * Rate limit for `/get-session`, above better-auth's default of 100 per 10s.
 *
 * The app's server-side session checks all reach the API from the app
 * server's IP, so they share one bucket. The app treats a 429 as "not
 * signed in" and redirects to /auth, so hitting the default limit logs
 * users out. The endpoint needs a valid session cookie and can't be
 * brute-forced, so the limit only guards against load.
 */
export const GET_SESSION_RATE_LIMIT = { window: 10, max: 600 };

export const authRateLimitOptions: BetterAuthRateLimitOptions = {
  customRules: {
    '/get-session': GET_SESSION_RATE_LIMIT,
  },
};
