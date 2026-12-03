import { TASK_TEMPLATES } from '../../../task-mappings';
import type { CheckContext, IntegrationCheck } from '../../../types';
import { remediationForReadFailure, toHttpReadFailure } from '../../http-read-failure';
import { API_VERIFIED } from '../attestation';
import {
  branchRole,
  describeMissingBranch,
  parseProductionBranches,
  productionBranchVariable,
  selectBranch,
} from '../branch-selection';
import type { BranchSelectedBy } from '../branch-selection';
import { fetchNeonBackupSchedule, listNeonBranches } from '../client';
import { limitProjects, projectEvidence, resolveNeonScope } from '../scope';
import type { NeonBackupScheduleEntry, NeonBranch } from '../types';
import { projectScopeVariables, toDays } from '../variables';

const remediation = (role: string) =>
  `Set a daily backup schedule on the project's ${role} in Neon Console > Branches > Backups, or PUT a \`daily\` entry to /projects/{project_id}/branches/{branch_id}/backup_schedule. Scheduled snapshots require a paid Neon plan.`;

const MISSING_TITLE = {
  'not-found': 'Production branch not found',
  'no-default': 'No default branch',
  'no-branches': 'No branch to back up',
} as const;

const isDaily = (entry: NeonBackupScheduleEntry): boolean =>
  typeof entry.frequency === 'string' && entry.frequency.trim().toLowerCase() === 'daily';

const describeSchedule = (schedule: NeonBackupScheduleEntry[]) =>
  schedule.map((entry) => ({
    frequency: entry.frequency ?? null,
    hour: entry.hour ?? null,
    day: entry.day ?? null,
    month: entry.month ?? null,
    retentionSeconds: entry.retention_seconds ?? null,
    retentionDays: toDays(entry.retention_seconds),
  }));

const branchEvidence = (branch: NeonBranch, selectedBy: BranchSelectedBy) => ({
  branchSelectedBy: selectedBy,
  branchId: branch.id,
  branchName: branch.name ?? null,
  branchProtected: branch.protected ?? null,
  branchState: branch.current_state ?? null,
});

/**
 * Daily Database Backups (Neon)
 *
 * Reads the backup schedule on each project's production branch and requires
 * a daily entry. The production branch is the one named in the
 * `production_branch` variable, or the default branch when that is blank.
 * Neon schedules snapshots per branch, and the branch count is recorded so a
 * reviewer can see what else exists.
 *
 * Maps to: Backup logs
 */
export const dailyBackupsCheck: IntegrationCheck = {
  id: 'daily-backups',
  name: 'Daily Database Backups',
  description: "Verify each Neon project's production branch has a daily backup schedule",
  service: 'backups',
  taskMapping: TASK_TEMPLATES.backupLogs,
  defaultSeverity: 'high',
  variables: [...projectScopeVariables, productionBranchVariable],

  run: async (ctx: CheckContext) => {
    ctx.log('Starting Neon daily backup check');

    const scope = await resolveNeonScope(ctx);
    if (!scope) return;

    const projects = limitProjects(ctx, scope);
    const requested = parseProductionBranches(ctx.variables);
    let dailyCount = 0;

    for (const project of projects) {
      const name = project.name ?? project.id;
      const base = { ...projectEvidence(project), checkedAt: scope.checkedAt };

      let branches: NeonBranch[];
      try {
        branches = await listNeonBranches(ctx, project.id);
      } catch (error) {
        const failure = toHttpReadFailure(error);
        ctx.fail({
          title: `Backup schedule unknown: ${name}`,
          description: `Could not list branches for this project: ${failure.error}`,
          resourceType: 'neon_project',
          resourceId: project.id,
          severity: 'medium',
          remediation: remediationForReadFailure(
            failure,
            'Confirm the Neon API key still has access to this project, then re-run the check.',
          ),
          evidence: { ...base, error: failure.error, denied: failure.denied },
        });
        continue;
      }

      const selection = selectBranch({ branches, requested });
      if (!selection.branch) {
        // No substitute branch: guessing one would let this check pass on a
        // branch nobody asked about.
        const missing = describeMissingBranch({
          projectName: name,
          reason: selection.reason,
          branchCount: branches.length,
          requested,
        });
        ctx.fail({
          title: `${MISSING_TITLE[selection.reason]}: ${name}`,
          description: missing.description,
          resourceType: 'neon_project',
          resourceId: project.id,
          severity: 'medium',
          remediation: missing.remediation,
          evidence: {
            ...base,
            branchCount: branches.length,
            branchIds: branches.map((candidate) => candidate.id),
            requestedProductionBranches: requested,
          },
        });
        continue;
      }

      const { branch, selectedBy } = selection;
      const role = branchRole(selectedBy);

      let schedule: NeonBackupScheduleEntry[];
      try {
        schedule = (await fetchNeonBackupSchedule(ctx, project.id, branch.id)).schedule ?? [];
      } catch (error) {
        const failure = toHttpReadFailure(error);
        ctx.fail({
          title: `Backup schedule unknown: ${name}`,
          description: `Could not read the backup schedule for branch "${branch.name ?? branch.id}": ${failure.error}`,
          resourceType: 'neon_project',
          resourceId: project.id,
          severity: 'high',
          remediation: remediationForReadFailure(failure, remediation(role)),
          evidence: {
            ...base,
            ...branchEvidence(branch, selectedBy),
            error: failure.error,
            denied: failure.denied,
          },
        });
        continue;
      }

      const evidence = {
        verification: API_VERIFIED,
        ...base,
        ...branchEvidence(branch, selectedBy),
        branchCount: branches.length,
        schedule: describeSchedule(schedule),
        historyRetentionSeconds: project.history_retention_seconds ?? null,
      };

      const daily = schedule.find(isDaily);
      if (daily) {
        dailyCount++;
        ctx.pass({
          title: `Daily backups enabled: ${name}`,
          description: `Neon takes a daily snapshot of the ${role} "${branch.name ?? branch.id}"${typeof daily.hour === 'number' ? ` at ${String(daily.hour).padStart(2, '0')}:00 UTC` : ''}.`,
          resourceType: 'neon_project',
          resourceId: project.id,
          evidence,
        });
        continue;
      }

      const frequencies = schedule
        .map((entry) => entry.frequency)
        .filter((value): value is string => typeof value === 'string');

      ctx.fail({
        title: `No daily backups: ${name}`,
        description:
          frequencies.length > 0
            ? `The ${role} of "${name}" is backed up ${frequencies.join(', ')} — no daily snapshot is scheduled.`
            : `No backup schedule is configured on the ${role} "${branch.name ?? branch.id}" of "${name}".`,
        resourceType: 'neon_project',
        resourceId: project.id,
        severity: 'high',
        remediation: remediation(role),
        evidence,
      });
    }

    ctx.log(
      `Neon daily backup check complete: ${dailyCount}/${projects.length} project(s) with daily backups`,
    );
  },
};
