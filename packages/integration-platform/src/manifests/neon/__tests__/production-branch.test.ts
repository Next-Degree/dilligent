import { describe, expect, it } from 'bun:test';
import { parseProductionBranches, selectBranch } from '../branch-selection';
import { bucketEncryptionCheck, dailyBackupsCheck, logRetentionCheck } from '../checks';
import type { NeonFixture } from './harness';
import { findByResourceId, makeBranch, makeNeonContext, makeProject } from './harness';

const DAY = 86_400;

/**
 * The shape that motivated the variable: production lives on `main`, but the
 * default flag sits on an anonymized branch so previews fork from scrubbed
 * data. Only `main` carries a backup schedule.
 */
const anonDefault = (overrides: Partial<NeonFixture> = {}): NeonFixture => ({
  organizations: [],
  projects: [makeProject({ id: 'prj-a', name: 'alpha', history_retention_seconds: DAY })],
  branches: {
    'prj-a': [
      makeBranch({ id: 'br-anon', name: 'anon/20261201T050814Z', default: true }),
      makeBranch({ id: 'br-main', name: 'main', default: false, protected: true }),
    ],
  },
  backupSchedule: {
    'prj-a:br-anon': [],
    'prj-a:br-main': [{ frequency: 'daily', hour: 0, retention_seconds: 30 * DAY }],
  },
  ...overrides,
});

describe('parseProductionBranches', () => {
  it('treats a blank or missing value as "use the default flag"', () => {
    expect(parseProductionBranches(undefined)).toEqual([]);
    expect(parseProductionBranches({ production_branch: '' })).toEqual([]);
    expect(parseProductionBranches({ production_branch: ' , ' })).toEqual([]);
  });

  it('splits a comma separated list in priority order, trimming whitespace', () => {
    expect(parseProductionBranches({ production_branch: ' main , production ' })).toEqual([
      'main',
      'production',
    ]);
  });

  it('splits list items on commas the same way as a text value', () => {
    expect(parseProductionBranches({ production_branch: ['main, prod', 'staging'] })).toEqual([
      'main',
      'prod',
      'staging',
    ]);
  });

  it('stringifies non-text values instead of treating them as blank', () => {
    // A value saved through the variables API can be a number or boolean.
    // Dropping it would read as "blank" and check the anonymized default.
    expect(parseProductionBranches({ production_branch: 2024 })).toEqual(['2024']);
    expect(parseProductionBranches({ production_branch: true })).toEqual(['true']);
  });
});

describe('selectBranch', () => {
  const branches = [
    makeBranch({ id: 'br-anon', name: 'anon', default: true }),
    makeBranch({ id: 'br-main', name: 'main', default: false }),
  ];

  it('falls back to the default flag only when nothing is configured', () => {
    expect(selectBranch({ branches, requested: [] })).toMatchObject({
      branch: { id: 'br-anon' },
      selectedBy: 'default_flag',
    });
  });

  it('matches a configured branch by name or by id', () => {
    expect(selectBranch({ branches, requested: ['main'] }).branch?.id).toBe('br-main');
    expect(selectBranch({ branches, requested: ['br-main'] }).branch?.id).toBe('br-main');
  });

  it('uses the first configured name the project actually has', () => {
    expect(selectBranch({ branches, requested: ['production', 'main'] }).branch?.id).toBe(
      'br-main',
    );
  });

  it('never falls back to the default when a configured branch is missing', () => {
    expect(selectBranch({ branches, requested: ['production'] })).toEqual({
      branch: undefined,
      reason: 'not-found',
    });
  });
});

describe('dailyBackupsCheck with production_branch', () => {
  it('fails on the anonymized default branch when no production branch is set', async () => {
    const recorded = makeNeonContext(anonDefault());
    await dailyBackupsCheck.run(recorded.ctx);

    expect(findByResourceId(recorded.fails, 'prj-a')?.title).toBe('No daily backups: alpha');
  });

  it('passes on the configured production branch instead of the default', async () => {
    const recorded = makeNeonContext(anonDefault(), { production_branch: 'main' });
    await dailyBackupsCheck.run(recorded.ctx);

    const result = findByResourceId(recorded.passes, 'prj-a');
    expect(result?.description).toContain('production branch "main"');
    expect(result?.evidence).toMatchObject({
      branchId: 'br-main',
      branchSelectedBy: 'production_branch',
      branchProtected: true,
    });
    expect(recorded.fails).toHaveLength(0);
  });

  it('fails, without reading the default, when the configured branch does not exist', async () => {
    const recorded = makeNeonContext(anonDefault(), { production_branch: 'production' });
    await dailyBackupsCheck.run(recorded.ctx);

    const failure = findByResourceId(recorded.fails, 'prj-a');
    expect(failure?.title).toBe('Production branch not found: alpha');
    expect(failure?.description).toContain('"production"');
    expect(failure?.evidence).toMatchObject({ requestedProductionBranches: ['production'] });
    expect(recorded.requests.some((path) => path.includes('backup_schedule'))).toBe(false);
    expect(recorded.passes).toHaveLength(0);
  });

  it('fails rather than checking the default when the value is not text', async () => {
    const recorded = makeNeonContext(anonDefault(), { production_branch: 2024 });
    await dailyBackupsCheck.run(recorded.ctx);

    expect(findByResourceId(recorded.fails, 'prj-a')?.title).toBe(
      'Production branch not found: alpha',
    );
    expect(recorded.passes).toHaveLength(0);
  });

  it('names the production branch when it has no daily schedule', async () => {
    const recorded = makeNeonContext(
      anonDefault({ backupSchedule: { 'prj-a:br-main': [{ frequency: 'weekly', day: 7 }] } }),
      { production_branch: 'main' },
    );
    await dailyBackupsCheck.run(recorded.ctx);

    const failure = findByResourceId(recorded.fails, 'prj-a');
    expect(failure?.description).toContain('The production branch of "alpha"');
    expect(failure?.remediation).toContain("project's production branch");
  });

  it('lists the setting as a variable so it shows in the Configure sheet', () => {
    expect(dailyBackupsCheck.variables?.map((variable) => variable.id)).toContain(
      'production_branch',
    );
  });
});

describe('logRetentionCheck with production_branch', () => {
  it("reads snapshot retention from the production branch, not the default's", async () => {
    const recorded = makeNeonContext(anonDefault(), { production_branch: 'main' });
    await logRetentionCheck.run(recorded.ctx);

    const result = findByResourceId(recorded.passes, 'prj-a');
    expect(result?.evidence).toMatchObject({
      satisfiedBy: 'snapshot-schedule',
      snapshotRetentionDays: 30,
      snapshotBranchId: 'br-main',
      snapshotBranchSelectedBy: 'production_branch',
    });
  });

  it('fails on a mistyped production branch even when the restore window alone would pass', async () => {
    const recorded = makeNeonContext(
      anonDefault({
        projects: [
          makeProject({ id: 'prj-a', name: 'alpha', history_retention_seconds: 30 * DAY }),
        ],
      }),
      { production_branch: 'mian' },
    );
    await logRetentionCheck.run(recorded.ctx);

    const failure = findByResourceId(recorded.fails, 'prj-a');
    expect(failure?.title).toBe('Production branch not found: alpha');
    expect(failure?.description).toContain('"mian"');
    expect(failure?.evidence).toMatchObject({
      snapshotBranchId: null,
      requestedProductionBranches: ['mian'],
      historyRetentionDays: 30,
    });
    expect(recorded.passes).toHaveLength(0);
    expect(recorded.requests.some((path) => path.includes('backup_schedule'))).toBe(false);
  });
});

describe('bucketEncryptionCheck with production_branch', () => {
  it('lists buckets on the production branch', async () => {
    const recorded = makeNeonContext(
      anonDefault({
        storage: { 'prj-a:br-main': { enabled: true } },
        buckets: { 'prj-a:br-main': [{ name: 'uploads', access_level: 'private' }] },
      }),
      { production_branch: 'main' },
    );
    await bucketEncryptionCheck.run(recorded.ctx);

    expect(findByResourceId(recorded.passes, 'prj-a/uploads')?.evidence).toMatchObject({
      branchId: 'br-main',
      branchSelectedBy: 'production_branch',
    });
  });

  it('reports unknown when the configured branch is absent', async () => {
    const recorded = makeNeonContext(anonDefault(), { production_branch: 'production' });
    await bucketEncryptionCheck.run(recorded.ctx);

    const failure = findByResourceId(recorded.fails, 'prj-a');
    expect(failure?.title).toBe('Bucket encryption unknown: alpha');
    expect(failure?.description).toContain('"production"');
    expect(recorded.requests.some((path) => path.includes('/storage'))).toBe(false);
  });
});
