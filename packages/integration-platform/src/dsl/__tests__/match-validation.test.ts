import { expect, test } from 'bun:test';
import { createCheckContext } from '../../runtime/check-context';
import { runCheck } from '../../runtime/check-runner';
import {
  interpretDeclarativeCheck,
  interpretDeclarativeDeviceSync,
  interpretDeclarativeSync,
} from '../interpreter';
import { CheckDefinitionSchema, SyncDefinitionSchema, type CheckDefinition } from '../types';
import { validateIntegrationDefinition } from '../validate';

const manifest = {
  id: 'test',
  name: 'Test',
  description: 'Account review',
  category: 'Security',
  logoUrl: 'https://example.com/logo.png',
  auth: { type: 'api_key', config: { in: 'header', name: 'X-Api-Key' } },
  capabilities: ['checks'],
  isActive: true,
} as const;
const template = { title: 'Accounts', resourceType: 'account', resourceId: 'all' };
const aggregate = {
  type: 'aggregate',
  collection: 'metadata.accounts',
  operation: 'countWhere',
  condition: { operator: 'eq', value: 0 },
  onPass: template,
  onFail: template,
} as const;
const unsupported = { field: 'name', operator: 'matches', value: '^admin(?=-)' } as const;

function execute(definition: CheckDefinition) {
  return runCheck(interpretDeclarativeCheck({ ...manifest, definition }), {
    manifest: { ...manifest, capabilities: ['checks'] },
    organizationId: 'org_test',
    connectionId: 'conn_test',
    credentials: {},
    metadata: { name: 'admin-test', accounts: [{ name: 'admin-test' }], empty: [] },
  });
}

test('a stored unsupported filter cannot pass a zero-count check', async () => {
  const definition = { steps: [{ ...aggregate, filter: unsupported }] };
  const run = await execute(definition);
  expect(run.status).toBe('error');
  expect(run.error).toContain('RE2');
  expect(run.result.passingResults).toHaveLength(0);
  const valid = await execute({
    steps: [{ ...aggregate, filter: { ...unsupported, value: '^admin-' } }],
  });
  expect(valid.status).toBe('failed');
});

test('negating an invalid match cannot produce a pass', async () => {
  const run = await execute({
    steps: [
      {
        type: 'branch',
        condition: { op: 'not', condition: { ...unsupported, field: 'metadata.name' } },
        then: [{ type: 'emit', result: 'pass', template }],
      },
    ],
  });
  expect(run.status).toBe('error');
  expect(run.result.passingResults).toHaveLength(0);
});

test('validate all stored patterns before emitting results, including empty collections', async () => {
  const run = await execute({
    steps: [
      { type: 'emit', result: 'pass', template },
      {
        ...aggregate,
        collection: 'metadata.empty',
        filter: { ...unsupported, value: 'a'.repeat(1025) },
      },
    ],
  });
  expect(run.status).toBe('error');
  expect(run.error).toContain('1024');
  expect(run.result.passingResults).toHaveLength(0);
});

test('existing checks can still use legacy templates without a resource ID', async () => {
  const definition = {
    steps: [{ ...aggregate, onFail: { title: 'Accounts', resourceType: 'account' } }],
  };
  expect(CheckDefinitionSchema.safeParse(definition).success).toBe(false);
  // Model a persisted definition from before template validation was required.
  const run = await execute(definition as CheckDefinition);
  expect(run.status).toBe('failed');
  expect(run.result.findings[0].title).toBe('Accounts');
});

test('invalid patterns in forEach filters, conditions and nested steps fail even without items', async () => {
  const loop = {
    type: 'forEach',
    collection: 'metadata.empty',
    itemAs: 'account',
    resourceType: 'account',
    resourceIdPath: 'account.name',
    onPass: template,
    onFail: template,
  } as const;
  for (const step of [
    { ...loop, conditions: [], filter: unsupported },
    { ...loop, conditions: [unsupported] },
    { ...loop, conditions: [], steps: [{ ...aggregate, filter: unsupported }] },
  ]) {
    const run = await execute({ steps: [step] });
    expect(run.status).toBe('error');
    expect(run.error).toContain('RE2');
  }
});

for (const interpret of [interpretDeclarativeSync, interpretDeclarativeDeviceSync]) {
  test(`${interpret.name} checks stored patterns before collecting sync data`, async () => {
    const { ctx, getResults } = createCheckContext({
      manifest: { ...manifest, capabilities: ['checks'] },
      organizationId: 'org_test',
      connectionId: 'conn_test',
      credentials: {},
      metadata: { employees: [], devices: [] },
    });
    const sync = interpret({
      definition: {
        steps: [
          { type: 'emit', result: 'pass', template },
          {
            type: 'branch',
            condition: { field: 'metadata.name', operator: 'exists' },
            then: [{ ...aggregate, filter: unsupported }],
          },
        ],
        employeesPath: 'metadata.employees',
        devicesPath: 'metadata.devices',
        isDirectorySource: false,
      },
    });
    await expect(sync.run(ctx)).rejects.toThrow(/RE2/);
    expect(getResults().passingResults).toHaveLength(0);
  });
}

test('reject invalid patterns when saving checks and sync definitions', () => {
  for (const value of [unsupported.value, 'a'.repeat(1025), '[', 42, undefined]) {
    const definition = {
      steps: [{ ...aggregate, filter: { op: 'not', condition: { ...unsupported, value } } }],
    };
    expect(CheckDefinitionSchema.safeParse(definition).success).toBe(false);
    expect(SyncDefinitionSchema.safeParse(definition).success).toBe(false);
    const result = validateIntegrationDefinition({
      ...manifest,
      slug: 'test',
      authConfig: manifest.auth,
      checks: [{ checkSlug: 'test', name: 'Test', description: 'Accounts', definition }],
    });
    expect(result.success).toBe(false);
    expect(result.errors?.[0]?.path).toContain('filter.condition.value');
  }
  expect(
    CheckDefinitionSchema.safeParse({
      steps: [{ ...aggregate, condition: unsupported }],
    }).success,
  ).toBe(false);
});
