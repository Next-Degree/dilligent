import { checkServerIdentity } from 'node:tls';

export type SslConfig =
  | {
      rejectUnauthorized: true;
      checkServerIdentity?: typeof checkServerIdentity;
    }
  | undefined;

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocalhostUrl(connectionString: string): boolean {
  try {
    const url = new URL(connectionString);
    return !url.searchParams.has('host') && localHosts.has(url.hostname);
  } catch {
    return false;
  }
}

// Keep the published helper's existing call signature for downstream clients.
export function resolveSslConfig(
  databaseUrl: string,
  env: Partial<NodeJS.ProcessEnv> = process.env,
): SslConfig {
  if (isLocalhostUrl(databaseUrl)) return undefined;
  const expectedHost = env.PRISMA_TLS_SERVER_NAME?.trim();
  if (!expectedHost) return { rejectUnauthorized: true };

  // pg sets SNI to the connection host. A TCP load balancer can forward to
  // a proxy whose certificate names the proxy instead of the load balancer.
  return {
    rejectUnauthorized: true,
    checkServerIdentity: (_host, cert) => checkServerIdentity(expectedHost, cert),
  };
}

export function resolvePostgresConfig(databaseUrl: string) {
  const url = new URL(databaseUrl);
  if (url.searchParams.has('host')) throw new Error('Set the database host in the URL authority');
  // URLSearchParams.get reads the first value, but pg uses the last.
  const negotiation = url.searchParams.getAll('sslnegotiation');
  if (negotiation.length > 1) throw new Error('Duplicate sslnegotiation options');
  const ssl = resolveSslConfig(databaseUrl);
  if (!ssl) return { connectionString: databaseUrl, ssl };

  // pg-connection-string can replace the entire ssl object when parsing these options.
  for (const key of ['sslcert', 'sslkey', 'sslrootcert']) {
    if (url.searchParams.has(key)) throw new Error(`Unsupported database URL option: ${key}`);
  }
  url.searchParams.delete('ssl');
  url.searchParams.delete('sslmode');
  // In a URL, pg converts direct negotiation to ssl=true, losing the proxy verifier.
  if (negotiation[0] === 'direct') {
    url.searchParams.delete('sslnegotiation');
    return { connectionString: url.toString(), ssl, sslnegotiation: 'direct' as const };
  }
  return { connectionString: url.toString(), ssl };
}
