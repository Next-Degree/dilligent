import type { BetterAuthAdvancedOptions } from 'better-auth';

/**
 * Header better-auth reads the client IP from for rate limiting and session
 * tracking.
 *
 * Production runs on Railway, whose edge sets `X-Real-IP` to the connecting
 * client's address. better-auth's default (`x-forwarded-for`) is only trusted
 * when it holds a single address. When it can't resolve an IP, better-auth
 * falls back to one bucket per path shared by every client. Email link
 * scanners then exhaust the 5 req/min magic link limit for everyone and real
 * users get "Too many requests".
 *
 * List only headers the proxy sets and overwrites. Any header a client can
 * pass through unchanged lets it pick its own rate-limit key.
 */
export const CLIENT_IP_HEADERS = ['x-real-ip'];

export const authIpAddressOptions: NonNullable<
  BetterAuthAdvancedOptions['ipAddress']
> = {
  ipAddressHeaders: CLIENT_IP_HEADERS,
};
