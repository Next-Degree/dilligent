import type { CheckVariable, CheckVariableValues } from '../../types';
import { pickDefaultBranch } from './client';
import type { NeonBranch } from './types';

/**
 * Which branch speaks for a project.
 *
 * Neon's `default` flag is not a reliable stand-in for "production": teams
 * point it at an anonymized branch so preview branches fork from scrubbed data
 * rather than from production. This variable lets the customer name the
 * production branch explicitly; when it is blank the checks keep using the
 * default flag, which is the right answer for most projects.
 */
export const productionBranchVariable: CheckVariable = {
  id: 'production_branch',
  label: 'Production branch',
  type: 'text',
  required: false,
  placeholder: 'main',
  helpText:
    "Name or id (br-...) of the branch holding production data. Leave blank to use each project's default branch. If projects name production differently, list several separated by commas; each project uses the first one it has. A project with none of them fails rather than falling back to its default branch.",
};

/**
 * The configured branch names/ids, in priority order. Empty means "use the
 * default flag", and only a missing or blank value means that.
 *
 * The Configure sheet always saves text, but the variables API also accepts
 * numbers and booleans. Those are stringified rather than dropped: dropping
 * them would read as blank and quietly check the default branch, which is the
 * branch the customer set this variable to avoid. A stringified value that
 * names no branch fails as "not found" instead.
 */
export function parseProductionBranches(variables: CheckVariableValues | undefined): string[] {
  const raw = variables?.production_branch;
  if (raw === undefined || raw === null) return [];

  // Split list items on commas too, so the same text means the same thing
  // whether it was saved as a string or as a list.
  const values = (Array.isArray(raw) ? raw : [raw]).flatMap((value) => String(value).split(','));
  return values.map((value) => value.trim()).filter((value) => value.length > 0);
}

export type BranchSelectedBy = 'production_branch' | 'default_flag';

export interface SelectedBranch {
  branch: NeonBranch;
  selectedBy: BranchSelectedBy;
}

export type BranchSelection =
  SelectedBranch | { branch: undefined; reason: 'not-found' | 'no-default' | 'no-branches' };

/**
 * The branch a check should evidence.
 *
 * A configured production branch that a project lacks is a failure, never a
 * cue to fall back to the default flag: the customer told us the default is
 * not production, so reading it would evidence the wrong data.
 */
export function selectBranch({
  branches,
  requested,
}: {
  branches: NeonBranch[];
  requested: string[];
}): BranchSelection {
  if (branches.length === 0) return { branch: undefined, reason: 'no-branches' };

  if (requested.length > 0) {
    for (const wanted of requested) {
      const match = branches.find((branch) => branch.id === wanted || branch.name === wanted);
      if (match) return { branch: match, selectedBy: 'production_branch' };
    }
    return { branch: undefined, reason: 'not-found' };
  }

  const fallback = pickDefaultBranch(branches);
  return fallback
    ? { branch: fallback, selectedBy: 'default_flag' }
    : { branch: undefined, reason: 'no-default' };
}

/** The label checks use for the selected branch in titles and descriptions. */
export const branchRole = (selectedBy: BranchSelectedBy): string =>
  selectedBy === 'production_branch' ? 'production branch' : 'default branch';

/**
 * Shared wording for a project whose branch could not be selected, so the
 * three checks describe the same situation the same way.
 */
export function describeMissingBranch({
  projectName,
  reason,
  branchCount,
  requested,
}: {
  projectName: string;
  reason: 'not-found' | 'no-default' | 'no-branches';
  branchCount: number;
  requested: string[];
}): { summary: string; description: string; remediation: string } {
  if (reason === 'no-branches') {
    return {
      summary: 'project has no branches',
      description: `Neon project "${projectName}" has no branches.`,
      remediation: 'Confirm this project is still in use; delete it if it is not.',
    };
  }

  if (reason === 'not-found') {
    const names = requested.map((value) => `"${value}"`).join(', ');
    return {
      summary: `none of the configured production branches (${names}) exist`,
      description: `This automation is set to check production branch ${names}, but none of the ${branchCount} branch(es) in "${projectName}" match by name or id. The default branch is not used in its place, because it was configured as not being production.`,
      remediation:
        'Correct the "Production branch" setting on this automation, or exclude this project with the project filter if it has no production branch.',
    };
  }

  return {
    summary: `no default branch flagged among ${branchCount} branch(es)`,
    description: `Neon flagged no default branch among the ${branchCount} branch(es) in "${projectName}", so there is no branch that speaks for the project.`,
    remediation:
      'Set the "Production branch" setting on this automation, or set a default branch in Neon Console > Branches (or POST /projects/{project_id}/branches/{branch_id}/set_as_default), then re-run the check.',
  };
}
