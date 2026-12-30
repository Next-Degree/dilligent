interface FakeRun {
  id: string;
  connectionId: string;
  checkId: string;
  status: string;
  passedCount: number;
  failedCount: number;
  errorMessage: string | null;
}
interface RunQuery {
  where: {
    connectionId: string;
    checkId: string;
    OR?: unknown;
  };
}

let runs: FakeRun[] = [];
/** Connections returned as active, with their metadata. Defaults to all. */
let activeConnections: Array<{ id: string; metadata: unknown }> | null = null;
let task = { status: 'done', frequency: null as string | null };
const update = jest.fn();
const countExcepted = jest.fn();
const findExceptions = jest.fn();

jest.mock('@db', () => ({
  db: {
    findingException: { findMany: () => findExceptions() },
    integrationConnection: {
      findMany: ({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve(
          activeConnections ??
            where.id.in.map((id) => ({ id, metadata: null })),
        ),
    },
    integrationCheckRun: {
      // Newest first. `OR` marks the "last run that completed" lookup.
      findFirst: ({ where }: RunQuery) =>
        Promise.resolve(
          runs.find(
            (run) =>
              run.connectionId === where.connectionId &&
              run.checkId === where.checkId &&
              (!where.OR || run.status === 'success' || run.failedCount > 0),
          ) ?? null,
        ),
    },
    integrationCheckResult: { count: (args: unknown) => countExcepted(args) },
    task: {
      findUnique: () => Promise.resolve(task),
      update: (args: { data: { status: string } }) => {
        update(args);
        task = { ...task, status: args.data.status };
        return Promise.resolve(task);
      },
    },
  },
}));

import { applyTaskCheckStatus } from './apply-task-check-status';

const run = (connectionId: string, overrides: Partial<FakeRun> = {}) => ({
  id: `run_${connectionId}`,
  connectionId,
  checkId: 'chk',
  status: 'success',
  passedCount: 3,
  failedCount: 0,
  errorMessage: null,
  ...overrides,
});
const failing = (connectionId: string) =>
  run(connectionId, { status: 'failed', failedCount: 2 });
const errored = (connectionId: string) =>
  run(connectionId, {
    status: 'failed',
    passedCount: 0,
    errorMessage: 'HTTP 503',
  });

const apply = (
  connectionIds: string[],
  {
    heldThisRun,
    freshRunIds = runs.map(({ id }) => id),
  }: { heldThisRun?: number; freshRunIds?: string[] } = {},
) =>
  applyTaskCheckStatus({
    taskId: 't1',
    organizationId: 'org1',
    checks: connectionIds.map((connectionId) => ({
      connectionId,
      checkId: 'chk',
    })),
    freshRunIds: new Set(freshRunIds),
    heldThisRun,
  });

describe('applyTaskCheckStatus', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    runs = [];
    activeConnections = null;
    task = { status: 'done', frequency: null };
    findExceptions.mockResolvedValue([]);
    countExcepted.mockResolvedValue(0);
  });

  it.each([
    ['first', ['posthog', 'linear', 'github']],
    ['last', ['linear', 'github', 'posthog']],
  ])(
    'fails the task and reports it once across daily runs when the failing check is %s',
    async (_position, order) => {
      runs = [run('linear'), failing('posthog'), run('github')];

      const reported: boolean[] = [];
      for (let day = 0; day < 3; day++) {
        reported.push((await apply(order)).changedToFailed);
        expect(task.status).toBe('failed');
      }

      expect(reported).toEqual([true, false, false]);
      expect(update).toHaveBeenCalledTimes(1);
    },
  );

  it('counts results across every integration', async () => {
    runs = [run('linear'), failing('posthog')];

    expect(await apply(['linear', 'posthog'])).toMatchObject({
      failedCount: 2,
      totalCount: 8,
    });
  });

  it('marks the task done with a review date once every check passes', async () => {
    task = { status: 'failed', frequency: 'monthly' };
    runs = [run('linear'), run('posthog')];

    expect((await apply(['linear', 'posthog'])).status).toBe('done');
    expect(update.mock.calls[0][0].data.reviewDate).toBeInstanceOf(Date);
  });

  it('ignores failures marked out of scope', async () => {
    task = { status: 'failed', frequency: null };
    runs = [failing('posthog'), run('linear')];
    findExceptions.mockResolvedValue(
      ['a', 'b'].map((resourceId) => ({
        id: `fex_${resourceId}`,
        connectionId: 'posthog',
        checkId: 'chk',
        resourceId,
        reason: 'service account',
      })),
    );
    countExcepted.mockResolvedValue(2);

    expect((await apply(['posthog', 'linear'])).status).toBe('done');
    expect(countExcepted).toHaveBeenCalledWith({
      where: {
        checkRunId: 'run_posthog',
        passed: false,
        resourceId: { in: ['a', 'b'] },
      },
    });
  });

  it('keeps a known failure when the check errors on the next run', async () => {
    task = { status: 'failed', frequency: null };
    runs = [errored('posthog'), failing('posthog'), run('linear')];

    expect((await apply(['posthog', 'linear'])).status).toBe('failed');
    expect(update).not.toHaveBeenCalled();
  });

  it('does not mark a task done from an old pass when its only check errors', async () => {
    task = { status: 'todo', frequency: null };
    runs = [errored('posthog'), run('posthog')];

    expect((await apply(['posthog'])).status).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('leaves the status alone while a check is held', async () => {
    task = { status: 'failed', frequency: null };
    runs = [run('neon', { status: 'inconclusive' }), run('linear')];

    expect((await apply(['neon', 'linear'])).status).toBeNull();
    expect((await apply(['linear'], { heldThisRun: 1 })).status).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('ignores an old failure from a check disabled after scheduling', async () => {
    runs = [failing('posthog')];
    activeConnections = [
      { id: 'posthog', metadata: { disabledTaskChecks: { t1: ['chk'] } } },
    ];

    expect(await apply(['posthog'], { freshRunIds: [] })).toMatchObject({
      status: null,
      changedToFailed: false,
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('ignores an old failure from a connection that is no longer active', async () => {
    runs = [failing('posthog')];
    activeConnections = [];

    expect((await apply(['posthog'])).status).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('does not mark a task done from old passes when this run collected nothing', async () => {
    task = { status: 'todo', frequency: null };
    // A recorded a transport error; B failed before writing a run, so its
    // latest stored run is yesterday's pass.
    runs = [errored('a'), run('b')];

    expect(
      (await apply(['a', 'b'], { freshRunIds: ['run_a'] })).status,
    ).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps an old unresolved failure even when another check newly passes', async () => {
    runs = [failing('posthog'), run('linear')];

    expect(
      (await apply(['posthog', 'linear'], { freshRunIds: ['run_linear'] }))
        .status,
    ).toBe('failed');
  });
});
