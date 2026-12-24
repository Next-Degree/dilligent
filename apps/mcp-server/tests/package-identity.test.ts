import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import manifest from '../manifest.json';
import packageJson from '../package.json';
import { SDK_METADATA, ServerList } from '../src/lib/config.js';

// This server is a fork of Comp AI's. Upstream owns `@trycompai/mcp-server` on
// npm, and a server that defaults to their API sends them our customers' API
// keys. An upstream sync or a regeneration can bring either back.
const PACKAGE_NAME = '@next-degree/dilligent-mcp-server';

describe('package identity', () => {
  test('publishes under our own npm name', async () => {
    const genYaml = await readFile(
      new URL('../.speakeasy/gen.yaml', import.meta.url),
      'utf8',
    );

    expect(packageJson.name).toBe(PACKAGE_NAME);
    expect(manifest.name).toBe(PACKAGE_NAME);
    expect(genYaml).toContain(`packageName: '${PACKAGE_NAME}'`);
    expect(SDK_METADATA.userAgent).toContain(PACKAGE_NAME);
  });

  test('sends API keys only to the Dilligent API by default', () => {
    expect([...ServerList]).toEqual(['https://dilligent-api.withpickle.dev']);
  });
});
