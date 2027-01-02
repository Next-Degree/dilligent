import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (file: string) => readFileSync(resolve(import.meta.dir, '../..', file), 'utf8');

test('standalone MCP dependency ranges match the release lockfile', () => {
  const manifest = JSON.parse(read('apps/mcp-server/package.json'));
  const packages = JSON.parse(read('apps/mcp-server/package-lock.json')).packages;
  const locked = packages[''];
  expect(manifest.dependencies).toEqual(locked.dependencies);
  expect(manifest.devDependencies).toEqual(locked.devDependencies);
  expect(manifest.overrides.zod).toEqual(manifest.dependencies.zod);
  expect(Object.keys(packages).filter((path) => path.endsWith('/zod'))).toEqual(['node_modules/zod']);
  expect(Bun.semver.satisfies(packages['node_modules/zod'].version, '>=4.6.6')).toBe(true);
  expect(read('apps/mcp-server/.npmrc')).toContain('min-release-age=7');
});

test('MCP CI and publishing install from the lockfile and rebuild only Bun', () => {
  for (const [file, job] of [
    ['security-regressions.yml', 'regressions'],
    ['sdk_publish.yaml', 'publish'],
  ]) {
    const workflow = Bun.YAML.parse(read(`.github/workflows/${file}`));
    const commands = workflow.jobs[job].steps
      .map((step: { run?: string }) => step.run?.trim())
      .filter(Boolean)
      .join('\n');
    expect(commands).toContain('npm ci --ignore-scripts\nnpm rebuild bun');
  }
});

const signing = {
  unix: [
    'MAC_CSC_LINK',
    'MAC_CSC_KEY_PASSWORD',
    'APPLE_ID',
    'APPLE_APP_SPECIFIC_PASSWORD',
    'APPLE_TEAM_ID',
  ],
  windows: ['ESIGNER_USERNAME', 'ESIGNER_PASSWORD', 'ESIGNER_CREDENTIAL_ID', 'ESIGNER_TOTP_SECRET'],
};

for (const [platform, names] of Object.entries(signing)) {
  test(`only main passes the named ${platform} signing secrets`, () => {
    const release = Bun.YAML.parse(read('.github/workflows/device-agent-release.yml'));
    const build = Bun.YAML.parse(read(`.github/workflows/device-agent-build-${platform}.yml`));
    const passed = release.jobs[`build-${platform}`].secrets;
    const declared = (build.on ?? build.true).workflow_call.secrets;
    expect(Object.keys(passed).sort()).toEqual([...names].sort());
    expect(Object.keys(declared).sort()).toEqual([...names].sort());
    for (const name of names) {
      expect(passed[name]).toBe(
        "${{ github.ref == 'refs/heads/main' && secrets." + name + " || '' }}",
      );
    }
  });
}

for (const path of [
  'Dockerfile',
  'apps/app/Dockerfile',
  'apps/framework-editor/Dockerfile',
  'apps/portal/Dockerfile',
]) {
  test(`${path} starts with an unprivileged final user`, () => {
    const stage = read(path)
      .split(/^FROM /m)
      .at(-1);
    expect(stage?.match(/^USER .+$/gm)?.at(-1)).toMatch(/^USER (node|bun)$/);
  });
}

test('local postgres uses restricted mounts and binds to loopback', () => {
  const db = Bun.YAML.parse(read('packages/db/docker-compose.yml')).services.postgres;
  expect(db.read_only).toBe(true);
  expect(db.security_opt).toContain('no-new-privileges:true');
  expect(db.ports).toEqual(['127.0.0.1:5432:5432']);
  expect(db.tmpfs).toContain('/var/run/postgresql');
  expect(db.volumes).toContain('postgres_data:/var/lib/postgresql/data');
});
