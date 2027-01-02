import { db } from '@db';
import {
  loadActiveExceptionSet,
  type ActiveExceptionSet,
} from '../../cloud-security/finding-exceptions';
import { isCheckDisabledForTask } from './disabled-task-checks';
import { decideTaskStatus } from './task-check-evaluation';

/** One check on one connected account that provides evidence for a task. */
export interface TaskCheckRef {
  connectionId: string;
  checkId: string;
}

export interface AppliedTaskStatus {
  /** Null when the results don't settle the status, so it was left unchanged. */
  status: 'failed' | 'done' | null;
  /** True only when this call moved the task into `failed`. */
  changedToFailed: boolean;
  /** Failing results across every check, not counting excepted ones. */
  failedCount: number;
  totalCount: number;
}

interface CheckTotals {
  failures: number;
  passing: number;
  findings: number;
  held: number;
}

const NO_TOTALS: CheckTotals = {
  failures: 0,
  passing: 0,
  findings: 0,
  held: 0,
};

/**
 * Drop checks that no longer feed the task. The caller's list can be stale: a
 * check may be disabled, or its connection removed, after a run was scheduled.
 */
async function keepActiveChecks({
  taskId,
  organizationId,
  checks,
}: {
  taskId: string;
  organizationId: string;
  checks: TaskCheckRef[];
}): Promise<TaskCheckRef[]> {
  const connections = await db.integrationConnection.findMany({
    where: {
      id: { in: [...new Set(checks.map((check) => check.connectionId))] },
      organizationId,
      status: 'active',
    },
    select: { id: true, metadata: true },
  });
  const metadataById = new Map(connections.map((c) => [c.id, c.metadata]));
  return checks.filter(
    ({ connectionId, checkId }) =>
      metadataById.has(connectionId) &&
      !isCheckDisabledForTask(metadataById.get(connectionId), taskId, checkId),
  );
}

/**
 * Totals for one check, from its latest finished run.
 *
 * Only a run from this execution counts for its passes: older ones may no
 * longer be true. A known failure counts until a completed run clears it, so
 * when the latest run errored before finding anything, the last run that
 * completed is used for its failures.
 */
async function loadCheckTotals({
  taskId,
  check,
  exceptions,
  freshRunIds,
}: {
  taskId: string;
  check: TaskCheckRef;
  exceptions: ActiveExceptionSet;
  freshRunIds: ReadonlySet<string>;
}): Promise<CheckTotals> {
  const { connectionId, checkId } = check;
  const select = {
    id: true,
    status: true,
    passedCount: true,
    failedCount: true,
    errorMessage: true,
  } as const;
  const orderBy = { createdAt: 'desc' } as const;

  const latest = await db.integrationCheckRun.findFirst({
    where: {
      taskId,
      connectionId,
      checkId,
      status: { in: ['success', 'failed', 'inconclusive'] },
    },
    orderBy,
    select,
  });
  if (!latest) return NO_TOTALS;
  if (latest.status === 'inconclusive') return { ...NO_TOTALS, held: 1 };

  const errored = !!latest.errorMessage && latest.failedCount === 0;
  const run = errored
    ? await db.integrationCheckRun.findFirst({
        where: {
          taskId,
          connectionId,
          checkId,
          OR: [
            { status: 'success' },
            { status: 'failed', failedCount: { gt: 0 } },
          ],
        },
        orderBy,
        select,
      })
    : latest;
  if (!run) return NO_TOTALS;

  const exceptedIds =
    run.failedCount > 0
      ? exceptions.exceptedResourceIds(connectionId, checkId)
      : [];
  const exceptedCount =
    exceptedIds.length > 0
      ? await db.integrationCheckResult.count({
          where: {
            checkRunId: run.id,
            passed: false,
            resourceId: { in: exceptedIds },
          },
        })
      : 0;
  const failures = Math.max(0, run.failedCount - exceptedCount);

  if (errored || !freshRunIds.has(run.id))
    return { ...NO_TOTALS, failures, findings: failures };
  return {
    failures,
    passing: run.passedCount,
    findings: run.failedCount,
    held: 0,
  };
}

/** Next review date for a task that just became done, from its frequency. */
function nextReviewDate(frequency: string | null): Date | undefined {
  const date = new Date();
  switch (frequency) {
    case 'monthly':
      date.setMonth(date.getMonth() + 1);
      return date;
    case 'quarterly':
      date.setMonth(date.getMonth() + 3);
      return date;
    case 'yearly':
      date.setFullYear(date.getFullYear() + 1);
      return date;
    default:
      return undefined;
  }
}

/**
 * Set a task's status from ALL the checks that provide evidence for it.
 *
 * Several integrations can feed one task. Deciding from a single integration's
 * run lets a passing one overwrite another's failure, which hides the failure
 * and makes it look new, and get emailed again, on every scheduled run. Call
 * this once, after the runs are stored, with every check on the task.
 */
export async function applyTaskCheckStatus({
  taskId,
  organizationId,
  checks,
  freshRunIds,
  heldThisRun = 0,
}: {
  taskId: string;
  organizationId: string;
  checks: TaskCheckRef[];
  /** Runs stored by this execution. Only these can move the task to `done`. */
  freshRunIds: ReadonlySet<string>;
  /** Checks the caller is holding that their stored run doesn't show as held. */
  heldThisRun?: number;
}): Promise<AppliedTaskStatus> {
  const exceptions = await loadActiveExceptionSet(organizationId);
  const activeChecks = await keepActiveChecks({
    taskId,
    organizationId,
    checks,
  });
  const totals = await Promise.all(
    activeChecks.map((check) =>
      loadCheckTotals({ taskId, check, exceptions, freshRunIds }),
    ),
  );
  const sum = (key: keyof CheckTotals) =>
    totals.reduce((total, check) => total + check[key], 0);

  const failedCount = sum('failures');
  const totalCount = sum('passing') + sum('findings');
  const status = decideTaskStatus(
    failedCount,
    sum('passing'),
    sum('findings'),
    sum('held') + heldThisRun,
  );
  const unchanged = { status, changedToFailed: false, failedCount, totalCount };
  if (!status) return unchanged;

  const task = await db.task.findUnique({
    where: { id: taskId, organizationId },
    select: { status: true, frequency: true },
  });
  if (!task || task.status === status) return unchanged;

  const reviewDate =
    status === 'done' ? nextReviewDate(task.frequency) : undefined;
  await db.task.update({
    where: { id: taskId, organizationId },
    data: { status, ...(reviewDate ? { reviewDate } : {}) },
  });
  return { ...unchanged, changedToFailed: status === 'failed' };
}
