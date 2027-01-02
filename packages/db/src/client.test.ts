import { describe, expect, it } from 'bun:test';
import type { PeerCertificate } from 'node:tls';
import { resolvePostgresConfig, resolveSslConfig } from './ssl-config';

describe('database TLS', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    it(`preserves local development on ${host}`, () => {
      expect(resolveSslConfig(`postgresql://u:p@${host}:5432/db`, {})).toBeUndefined();
    });
  }

  it('requires default hostname and chain verification even with the old opt-out', () => {
    expect(
      resolveSslConfig('postgresql://db.example.com/db', {
        PRISMA_ALLOW_INSECURE_TLS: '1',
      }),
    ).toEqual({ rejectUnauthorized: true });
    expect(resolveSslConfig('invalid', {})).toEqual({ rejectUnauthorized: true });
  });

  it('verifies the explicit proxy identity while still requiring the chain', () => {
    const ssl = resolveSslConfig('postgresql://nlb.example.com/db', {
      PRISMA_TLS_SERVER_NAME: 'proxy.example.com',
    });
    expect(ssl?.rejectUnauthorized).toBe(true);
    const check = ssl?.checkServerIdentity;
    if (!check) throw new Error('Expected a hostname verifier');
    const certificate = { subjectaltname: 'DNS:proxy.example.com' } as PeerCertificate;
    expect(check('nlb.example.com', certificate)).toBeUndefined();
    expect(
      check('nlb.example.com', { subjectaltname: 'DNS:other.example.com' } as PeerCertificate),
    ).toBeInstanceOf(Error);
  });

  for (const [first, second] of [
    ['postgres', 'direct'],
    ['direct', 'postgres'],
    ['direct', 'direct'],
  ]) {
    it(`rejects duplicate sslnegotiation values (${first}, ${second})`, () => {
      const url = `postgresql://nlb.example.com/db?sslnegotiation=${first}&sslnegotiation=${second}`;
      expect(() => resolvePostgresConfig(url)).toThrow(/duplicate sslnegotiation/i);
    });
  }

  it('preserves the proxy verifier with direct SSL negotiation', () => {
    const config = resolvePostgresConfig('postgresql://db.example.com/db?sslnegotiation=direct');
    expect(config).toMatchObject({
      connectionString: 'postgresql://db.example.com/db',
      sslnegotiation: 'direct',
      ssl: { rejectUnauthorized: true },
    });
  });

  it('prevents connection string options from replacing the verified TLS config', () => {
    const result = resolvePostgresConfig(
      'postgresql://db.example.com/db?ssl=0&sslmode=disable&x=1',
    );
    expect(result.connectionString).toBe('postgresql://db.example.com/db?x=1');
    expect(result.ssl?.rejectUnauthorized).toBe(true);
    expect(() => resolvePostgresConfig('postgresql://localhost/db?host=remote')).toThrow();
    expect(() => resolvePostgresConfig('postgresql://remote/db?sslrootcert=file')).toThrow();
  });
});
