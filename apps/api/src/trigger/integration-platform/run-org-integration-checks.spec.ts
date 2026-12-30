const mockDb = {
  task: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  findingException: { findMany: jest.fn() },
  integrationConnection: { findMany: jest.fn() },
  integrationCheckRun: { findFirst: jest.fn() },
  member: { findMany: jest.fn() },
};

jest.mock('@db', () => ({ db: mockDb }));

const isUserUnsubscribedMock = jest.fn().mockResolvedValue(false);
jest.mock('@trycompai/email', () => ({
  isUserUnsubscribed: (...args: unknown[]) => isUserUnsubscribedMock(...args),
}));

const triggerEmailMock = jest.fn().mockResolvedValue({ id: 'email_1' });
jest.mock('../../email/trigger-email', () => ({
  triggerEmail: (...args: unknown[]) => triggerEmailMock(...args),
}));

// Return the props so tests can inspect the bundled task list passed to the
// email template.
jest.mock('../../email/templates/automation-bulk-failures', () => ({
  AutomationBulkFailuresEmail: (props: unknown) => ({ __email: 'bulk', props }),
}));

// Importing the runner evaluates queue()/task() at module load — stub them.
// runTaskIntegrationChecks is only referenced inside the task body (not load).
jest.mock('@trigger.dev/sdk', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  queue: jest.fn(() => ({ name: 'q' })),
  task: (config: unknown) => config,
}));
jest.mock('./run-task-integration-checks', () => ({
  runTaskIntegrationChecks: { batchTriggerAndWait: jest.fn() },
}));

const applyTaskCheckStatusMock = jest.fn();
jest.mock('../../integration-platform/utils/apply-task-check-status', () => ({
  applyTaskCheckStatus: (...args: unknown[]) =>
    applyTaskCheckStatusMock(...args),
}));

import {
  applyStatusesAndCollectFailures,
  runOrgIntegrationChecks,
  sendBundledFailureEmails,
  type FailedTaskSummary,
  type OrgTaskCheck,
} from './run-org-integration-checks';
import { runTaskIntegrationChecks } from './run-task-integration-checks';

function recipientEmails(): string[] {
  return triggerEmailMock.mock.calls.map((call) => call[0].to as string);
}

function emailedTaskTitles(callIndex = 0): string[] {
  const react = triggerEmailMock.mock.calls[callIndex][0].react as {
    props: { tasks: Array<{ title: string }> };
  };
  return react.props.tasks.map((t) => t.title);
}

describe('applyStatusesAndCollectFailures', () => {
  const orgTask = (
    overrides: Partial<OrgTaskCheck> & { taskId: string },
  ): OrgTaskCheck => ({
    taskTitle: overrides.taskId,
    connectionId: 'c1',
    providerSlug: 'posthog',
    checkIds: ['chk'],
    ...overrides,
  });
  const applied = (changedToFailed: boolean) => ({
    status: 'failed',
    changedToFailed,
    failedCount: 2,
    totalCount: 9,
  });

  beforeEach(() => applyTaskCheckStatusMock.mockReset());

  it('sets a task fed by several integrations once, from all of their checks', async () => {
    applyTaskCheckStatusMock.mockResolvedValue(applied(true));

    const failed = await applyStatusesAndCollectFailures({
      organizationId: 'org1',
      tasks: [
        orgTask({ taskId: 't1', connectionId: 'posthog', checkIds: ['a'] }),
        orgTask({ taskId: 't1', connectionId: 'linear', checkIds: ['b', 'c'] }),
      ],
      completedTaskIds: new Set(['t1']),
      freshRunIds: new Set(['run_1']),
    });

    expect(applyTaskCheckStatusMock).toHaveBeenCalledTimes(1);
    expect(applyTaskCheckStatusMock).toHaveBeenCalledWith({
      taskId: 't1',
      organizationId: 'org1',
      checks: [
        { connectionId: 'posthog', checkId: 'a' },
        { connectionId: 'linear', checkId: 'b' },
        { connectionId: 'linear', checkId: 'c' },
      ],
      freshRunIds: new Set(['run_1']),
    });
    expect(failed).toEqual([
      { taskId: 't1', taskTitle: 't1', failedCount: 2, totalCount: 9 },
    ]);
  });

  it('does not report a task that was already failed', async () => {
    applyTaskCheckStatusMock.mockResolvedValue(applied(false));

    const failed = await applyStatusesAndCollectFailures({
      organizationId: 'org1',
      tasks: [orgTask({ taskId: 't1' })],
      completedTaskIds: new Set(['t1']),
      freshRunIds: new Set(['run_1']),
    });

    expect(failed).toEqual([]);
  });

  it('leaves a task alone when none of its workers completed', async () => {
    await applyStatusesAndCollectFailures({
      organizationId: 'org1',
      tasks: [orgTask({ taskId: 't1' })],
      completedTaskIds: new Set(),
      freshRunIds: new Set(['run_1']),
    });

    expect(applyTaskCheckStatusMock).not.toHaveBeenCalled();
  });

  it('keeps going when one task errors', async () => {
    applyTaskCheckStatusMock
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce(applied(true));

    const failed = await applyStatusesAndCollectFailures({
      organizationId: 'org1',
      tasks: [orgTask({ taskId: 't1' }), orgTask({ taskId: 't2' })],
      completedTaskIds: new Set(['t1', 't2']),
      freshRunIds: new Set(['run_1']),
    });

    expect(failed.map((task) => task.taskId)).toEqual(['t2']);
  });
});

describe('runOrgIntegrationChecks', () => {
  const run = (
    runOrgIntegrationChecks as unknown as {
      run: (payload: {
        organizationId: string;
        organizationName: string;
        tasks: OrgTaskCheck[];
      }) => Promise<{ emailed: boolean }>;
    }
  ).run;
  const batchTriggerAndWait =
    runTaskIntegrationChecks.batchTriggerAndWait as unknown as jest.Mock;

  it('uses the real status rule: a check disabled before its worker started sends no email', async () => {
    const { applyTaskCheckStatus } = jest.requireActual<
      typeof import('../../integration-platform/utils/apply-task-check-status')
    >('../../integration-platform/utils/apply-task-check-status');
    applyTaskCheckStatusMock.mockImplementation(applyTaskCheckStatus);
    mockDb.findingException.findMany.mockResolvedValue([]);
    mockDb.integrationConnection.findMany.mockResolvedValue([
      { id: 'c1', metadata: { disabledTaskChecks: { t1: ['chk'] } } },
    ]);
    mockDb.integrationCheckRun.findFirst.mockResolvedValue({
      id: 'old_run',
      status: 'failed',
      passedCount: 0,
      failedCount: 1,
      errorMessage: null,
    });
    mockDb.task.findUnique.mockResolvedValue({
      status: 'done',
      frequency: null,
    });
    // The worker skipped the disabled check, so it succeeded with no runs.
    batchTriggerAndWait.mockResolvedValue({
      runs: [
        { ok: true, output: { success: true, taskId: 't1', checkRunIds: [] } },
      ],
    });

    const result = await run({
      organizationId: 'org1',
      organizationName: 'Acme',
      tasks: [
        {
          taskId: 't1',
          taskTitle: 'Task 1',
          connectionId: 'c1',
          providerSlug: 'posthog',
          checkIds: ['chk'],
        },
      ],
    });

    expect(result.emailed).toBe(false);
    expect(mockDb.task.update).not.toHaveBeenCalled();
    expect(triggerEmailMock).not.toHaveBeenCalled();
  });
});

describe('sendBundledFailureEmails', () => {
  const failedTasks: FailedTaskSummary[] = [
    { taskId: 't1', taskTitle: 'Task 1', failedCount: 2, totalCount: 10 },
    { taskId: 't2', taskTitle: 'Task 2', failedCount: 1, totalCount: 5 },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    isUserUnsubscribedMock.mockResolvedValue(false);
    // Assignee of t1; t2 unassigned.
    mockDb.task.findMany.mockResolvedValue([
      {
        assignee: {
          user: { id: 'u_assignee', name: 'Ann', email: 'ann@x.com' },
        },
      },
      { assignee: null },
    ]);
    // admin + owner + an employee (excluded) + a substring-only custom role
    // (must be excluded by EXACT token matching) + the assignee again (deduped).
    mockDb.member.findMany.mockResolvedValue([
      {
        role: 'admin',
        user: { id: 'u_admin', name: 'Adam', email: 'adam@x.com' },
      },
      {
        role: 'owner',
        user: { id: 'u_owner', name: 'Oli', email: 'oli@x.com' },
      },
      {
        role: 'employee',
        user: { id: 'u_emp', name: 'Eve', email: 'eve@x.com' },
      },
      {
        role: 'co-owner',
        user: { id: 'u_sub', name: 'Sub', email: 'sub@x.com' },
      },
      {
        role: 'admin,auditor',
        user: { id: 'u_assignee', name: 'Ann', email: 'ann@x.com' },
      },
    ]);
  });

  it('sends ONE bundled email per recipient (assignees ∪ admins/owners, deduped)', async () => {
    await sendBundledFailureEmails({
      organizationId: 'org1',
      organizationName: 'Acme',
      failedTasks,
    });

    // assignee + admin + owner; employee + substring-only "co-owner" excluded;
    // assignee not double-sent.
    expect(recipientEmails().sort()).toEqual(
      ['adam@x.com', 'ann@x.com', 'oli@x.com'].sort(),
    );
    // EXACT-token matching: "co-owner" must NOT be treated as owner.
    expect(recipientEmails()).not.toContain('sub@x.com');
    // Every recipient gets the FULL list of failed tasks.
    expect(emailedTaskTitles(0)).toEqual(['Task 1', 'Task 2']);
    expect(triggerEmailMock.mock.calls[0][0].subject).toBe(
      '2 tasks failed automated checks in Acme',
    );
  });

  it('queries members WITHOUT a platform user.role filter (notifies admin/owner regardless of platform role)', async () => {
    await sendBundledFailureEmails({
      organizationId: 'org1',
      organizationName: 'Acme',
      failedTasks,
    });

    expect(mockDb.member.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org1', deactivated: false, isActive: true },
      }),
    );
  });

  it('skips unsubscribed recipients', async () => {
    isUserUnsubscribedMock.mockImplementation((_db, email: string) =>
      Promise.resolve(email === 'adam@x.com'),
    );

    await sendBundledFailureEmails({
      organizationId: 'org1',
      organizationName: 'Acme',
      failedTasks,
    });

    expect(recipientEmails().sort()).toEqual(['ann@x.com', 'oli@x.com'].sort());
  });

  it('sends nothing when there are no failed tasks', async () => {
    await sendBundledFailureEmails({
      organizationId: 'org1',
      organizationName: 'Acme',
      failedTasks: [],
    });

    expect(triggerEmailMock).not.toHaveBeenCalled();
    expect(mockDb.task.findMany).not.toHaveBeenCalled();
  });

  it('swallows a recipient-resolution failure (best-effort) instead of throwing', async () => {
    // A DB blip here must NOT propagate out of the runner — otherwise the whole
    // org run would fail and retry, and the email would be lost permanently.
    mockDb.task.findMany.mockRejectedValue(new Error('db down'));

    await expect(
      sendBundledFailureEmails({
        organizationId: 'org1',
        organizationName: 'Acme',
        failedTasks,
      }),
    ).resolves.toBeUndefined();

    expect(triggerEmailMock).not.toHaveBeenCalled();
  });
});
