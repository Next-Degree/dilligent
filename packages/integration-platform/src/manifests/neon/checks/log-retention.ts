import { TASK_TEMPLATES } from '../../../task-mappings';
import type { CheckContext, IntegrationCheck } from '../../../types';
import { toHttpReadFailure } from '../../http-read-failure';
import { API_VERIFIED } from '../attestation';
import {
  describeMissingBranch,
  parseProductionBranches,
  productionBranchVariable,
  selectBranch,
} from '../branch-selection';
import type { BranchSelectedBy } from '../branch-selection';
import { fetchNeonBackupSchedule, listNeonBranches } from '../client';
import { limitProjects, projectEvidence, resolveNeonScope } from '../scope';
import type { NeonProject } from '../types';
import {
  MAX_HISTORY_RETENTION_DAYS,
  MAX_SNAPSHOT_RETENTION_DAYS,
  SECONDS_PER_DAY,
  minimumRetentionDaysVariable,
  parseRetentionDays,
  projectScopeVariables,
  toDays,
} from '../variables';

interface RetentionReading {
  historySeconds: number | null;
  snapshotSeconds: number | null;
  /** Why the snapshot side is missing, when it is — a plan gate reads differently from an outage. */
  snapshotError: string | null;
  /** The branch whose snapshot schedule was read, and how it was chosen. */
  snapshotBranchId: string | null;
  snapshotBranchSelectedBy: BranchSelectedBy | null;
  /**
   * Set when the configured production branch does not exist. That is a
   * setting error, not a missing signal, so it fails the project rather than
   * letting the restore window alone carry a pass.
   */
  missingProductionBranch: { description: string; remediation: string } | null;
}

/**
 * The longest window Neon is holding recoverable history for. Either source
 * satisfies "retained for at least N days": the restore history is a
 * continuous change log, and scheduled snapshots are point copies retained on
 * their own clock. Recording both, and naming which one carried the result,
 * keeps the number auditable rather than a bare boolean.
 */
function effectiveRetention(reading: RetentionReading): {
  seconds: number | null;
  source: 'restore-history' | 'snapshot-schedule' | null;
} {
  const { historySeconds: history, snapshotSeconds: snapshot } = reading;
  if (history !== null && (snapshot === null || history >= snapshot)) {
    return { seconds: history, source: 'restore-history' };
  }
  if (snapshot !== null) return { seconds: snapshot, source: 'snapshot-schedule' };
  return { seconds: null, source: null };
}

async function readRetention({
  ctx,
  project,
  requested,
}: {
  ctx: CheckContext;
  project: NeonProject;
  requested: string[];
}): Promise<RetentionReading> {
  const historySeconds =
    typeof project.history_retention_seconds === 'number'
      ? project.history_retention_seconds
      : null;

  const noBranch = {
    snapshotBranchId: null,
    snapshotBranchSelectedBy: null,
    missingProductionBranch: null,
  };

  try {
    const branches = await listNeonBranches(ctx, project.id);
    const selection = selectBranch({ branches, requested });
    if (!selection.branch) {
      // No substitute branch: reading a snapshot schedule off an arbitrary
      // branch would attribute its retention to the project. Without a
      // configured branch the restore-history leg still measures something
      // real, so the reading degrades rather than failing outright. A
      // configured branch that does not exist is flagged for the caller to fail.
      const missing = describeMissingBranch({
        projectName: project.name ?? project.id,
        reason: selection.reason,
        branchCount: branches.length,
        requested,
      });
      return {
        historySeconds,
        snapshotSeconds: null,
        snapshotError: missing.summary,
        ...noBranch,
        missingProductionBranch:
          selection.reason === 'not-found'
            ? { description: missing.description, remediation: missing.remediation }
            : null,
      };
    }

    const { branch, selectedBy } = selection;
    const { schedule } = await fetchNeonBackupSchedule(ctx, project.id, branch.id);
    const retentions = (schedule ?? [])
      .map((entry) => entry.retention_seconds)
      .filter((value): value is number => typeof value === 'number');

    return {
      historySeconds,
      snapshotSeconds: retentions.length > 0 ? Math.max(...retentions) : null,
      snapshotError: null,
      snapshotBranchId: branch.id,
      snapshotBranchSelectedBy: selectedBy,
      missingProductionBranch: null,
    };
  } catch (error) {
    // Snapshots are plan-gated, so a denial here is a missing signal rather
    // than a broken run — the restore history still answers the question.
    return {
      historySeconds,
      snapshotSeconds: null,
      snapshotError: toHttpReadFailure(error).error,
      ...noBranch,
    };
  }
}

/**
 * Logs Retained for at Least 28 Days (Neon)
 *
 * Neon's audit-log retention is set contractually (in the BAA) and is not
 * readable through the API, so this check measures the retention Neon does
 * expose per project: the point-in-time restore history window, and the
 * retention on the production branch's scheduled snapshots (the branch named
 * in `production_branch`, or the default branch when that is blank). Both are
 * recorded; the longer one decides the result.
 *
 * Maps to: Backup logs
 */
export const logRetentionCheck: IntegrationCheck = {
  id: 'log-retention',
  name: 'Logs Retained for at Least 28 Days',
  description:
    'Verify each Neon project retains restore history or scheduled snapshots for the required number of days',
  service: 'logging',
  taskMapping: TASK_TEMPLATES.backupLogs,
  defaultSeverity: 'medium',
  variables: [...projectScopeVariables, productionBranchVariable, minimumRetentionDaysVariable],

  run: async (ctx: CheckContext) => {
    const requiredDays = parseRetentionDays(ctx.variables);
    const requiredSeconds = requiredDays * SECONDS_PER_DAY;
    ctx.log(`Starting Neon retention check (minimum ${requiredDays} day(s))`);

    const scope = await resolveNeonScope(ctx);
    if (!scope) return;

    const projects = limitProjects(ctx, scope);
    const requested = parseProductionBranches(ctx.variables);
    let compliantCount = 0;

    for (const project of projects) {
      const name = project.name ?? project.id;
      const reading = await readRetention({ ctx, project, requested });
      const effective = effectiveRetention(reading);

      const evidence = {
        verification: API_VERIFIED,
        ...projectEvidence(project),
        requiredDays,
        historyRetentionSeconds: reading.historySeconds,
        historyRetentionDays: toDays(reading.historySeconds),
        snapshotRetentionSeconds: reading.snapshotSeconds,
        snapshotRetentionDays: toDays(reading.snapshotSeconds),
        snapshotReadError: reading.snapshotError,
        snapshotBranchId: reading.snapshotBranchId,
        snapshotBranchSelectedBy: reading.snapshotBranchSelectedBy,
        effectiveRetentionDays: toDays(effective.seconds),
        satisfiedBy: effective.source,
        auditLogRetentionNote:
          "Neon retains console/API audit logs for the duration set in your agreement with Neon; that period is not exposed by the API and is not measured here. Neon's Logs API caps any query window at 7 days, so application log retention cannot be evidenced at 28 days from the API either. What is measured here is the project's recoverable history.",
        checkedAt: scope.checkedAt,
      };

      if (reading.missingProductionBranch) {
        ctx.fail({
          title: `Production branch not found: ${name}`,
          description: reading.missingProductionBranch.description,
          resourceType: 'neon_project',
          resourceId: project.id,
          severity: 'medium',
          remediation: reading.missingProductionBranch.remediation,
          evidence: { ...evidence, requestedProductionBranches: requested },
        });
        continue;
      }

      if (effective.seconds === null) {
        ctx.fail({
          title: `Retention unknown: ${name}`,
          description: `Neon returned neither a restore history window nor a snapshot retention for "${name}", so retained history cannot be evidenced.`,
          resourceType: 'neon_project',
          resourceId: project.id,
          severity: 'medium',
          remediation:
            'Confirm the Neon API key still has access to this project and re-run the check.',
          evidence,
        });
        continue;
      }

      if (effective.seconds >= requiredSeconds) {
        compliantCount++;
        ctx.pass({
          title: `Retention meets ${requiredDays} days: ${name}`,
          description: `Neon retains ${toDays(effective.seconds)} day(s) of history for this project via its ${effective.source === 'restore-history' ? 'point-in-time restore window' : 'scheduled snapshots'}.`,
          resourceType: 'neon_project',
          resourceId: project.id,
          evidence,
        });
        continue;
      }

      ctx.fail({
        title: `Retention below ${requiredDays} days: ${name}`,
        description: `Neon retains only ${toDays(effective.seconds)} day(s) of history for "${name}", short of the ${requiredDays} day(s) required.`,
        resourceType: 'neon_project',
        resourceId: project.id,
        severity: 'medium',
        remediation:
          requiredDays > MAX_SNAPSHOT_RETENTION_DAYS
            ? // Neon caps snapshot retention_seconds at 3,024,000 and the restore
              // window below that, so no setting can clear this bar. Say so
              // instead of emitting a failure nobody can ever close.
              `No Neon setting can reach ${requiredDays} days: the restore window tops out at ${MAX_HISTORY_RETENTION_DAYS} days and scheduled snapshots at ${MAX_SNAPSHOT_RETENTION_DAYS} days. Lower the threshold on this automation to ${MAX_SNAPSHOT_RETENTION_DAYS} days or fewer, or retain evidence outside Neon.`
            : `Raise the restore window in Neon Console > Project settings > Storage (up to ${MAX_HISTORY_RETENTION_DAYS} days on the Scale plan), or raise \`retention_seconds\` on the branch's backup schedule so scheduled snapshots are kept for at least ${requiredDays} days (the schedule caps at ${MAX_SNAPSHOT_RETENTION_DAYS} days).`,
        evidence,
      });
    }

    ctx.log(
      `Neon retention check complete: ${compliantCount}/${projects.length} project(s) meet ${requiredDays} days`,
    );
  },
};
