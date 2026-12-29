import { CredentialRepository } from '../integration-platform/repositories/credential.repository';
import { ConnectionRepository } from '../integration-platform/repositories/connection.repository';
import { CredentialVaultService } from '../integration-platform/services/credential-vault.service';
import { encrypt, decrypt } from './encryption.util';

jest.mock('@db', () => ({ db: {} }));

describe('stored secrets and integration credentials', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('preserves the existing 16-byte format and rejects short tags in both readers', async () => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      ENCRYPTION_KEY: 'unit-test-only',
    });
    const vault = new CredentialVaultService(
      new CredentialRepository(),
      new ConnectionRepository(),
    );
    const secret = encrypt('value');
    expect(Buffer.from(secret.tag, 'base64')).toHaveLength(16);
    await expect(vault.decrypt({ ...secret })).resolves.toBe('value');
    expect(decrypt(await vault.encrypt('value'))).toBe('value');
    const tag = Buffer.from(secret.tag, 'base64')
      .subarray(0, 12)
      .toString('base64');
    expect(() => decrypt({ ...secret, tag })).toThrow();
    await expect(vault.decrypt({ ...secret, tag })).rejects.toThrow();
  });
});
