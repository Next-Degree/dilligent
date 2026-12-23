import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..', '..');

interface Rule {
  regex: RegExp;
  negate: boolean;
}

// Docker's .dockerignore semantics (moby/patternmatcher): patterns are relative
// to the context root, `**` spans directories, the last matching rule wins, and
// a rule matching a parent directory also matches everything below it.
function toRegex(pattern: string): RegExp {
  let source = '';
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i] ?? '';
    if (pattern.startsWith('**/', i)) {
      source += '(?:.*/)?';
      i += 2;
    } else if (pattern.startsWith('**', i)) {
      source += '.*';
      i += 1;
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

function loadRules(): Rule[] {
  return readFileSync(join(root, '.dockerignore'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const negate = line.startsWith('!');
      const pattern = (negate ? line.slice(1) : line).replace(/^\/+/, '').replace(/\/+$/, '');
      return { regex: toRegex(pattern), negate };
    });
}

function isExcluded(params: { rules: Rule[]; path: string }): boolean {
  const parts = params.path.split('/');
  const candidates = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
  let excluded = false;
  for (const rule of params.rules) {
    if (candidates.some((candidate) => rule.regex.test(candidate))) excluded = !rule.negate;
  }
  return excluded;
}

describe('.dockerignore keeps env files out of the build context', () => {
  const rules = loadRules();

  test.each([
    '.env',
    'apps/app/.env',
    'apps/portal/.env',
    'packages/db/.env',
    'apps/app/.env.production',
    'apps/api/.env.local',
  ])('excludes %p', (path) => {
    expect(isExcluded({ rules, path })).toBe(true);
  });

  test.each([
    'apps/app/.env.example',
    'apps/app/.env.test.local.example',
    'packages/db/.env.example',
    'apps/app/package.json',
    'packages/db/prisma/schema.prisma',
  ])('keeps %p', (path) => {
    expect(isExcluded({ rules, path })).toBe(false);
  });
});

// Upstream feeds NEXT_PUBLIC_* values to the build from a BuildKit secret mount.
// Railway's Dockerfile builder only accepts cache mounts, so our images take
// them as build args instead and must never read an env file at all.
describe.each(['Dockerfile', 'apps/app/Dockerfile', 'apps/portal/Dockerfile'])(
  '%s keeps env files out of the image',
  (path) => {
    const dockerfile = readFileSync(join(root, path), 'utf8');

    test('never copies an env file explicitly', () => {
      expect(dockerfile).not.toMatch(/^\s*(?:COPY|ADD)[^\n]*\.env/m);
    });

    test('uses no mount type Railway rejects', () => {
      expect(dockerfile).not.toMatch(/--mount=type=(?!cache\b)/);
    });

    test('declares only public values as build args', () => {
      const args = [...dockerfile.matchAll(/^ARG\s+(\w+)/gm)].map((match) => match[1]);
      for (const arg of args) expect(arg).toMatch(/^NEXT_PUBLIC_/);
    });
  },
);
