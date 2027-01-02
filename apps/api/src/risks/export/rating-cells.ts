import type { Impact, Likelihood, RiskTreatmentType, TaskStatus } from '@db';
import { humanizeEnum } from '../../utils/export-cells';
import { currentSeverityScore } from '../residual-progress';
import { LEVEL_LABEL, getRiskLevelFromScore, ratingLevel } from '../risk-level';

/** Likelihood, impact and level cells for one rating, e.g. Likely / Major / High. */
export function ratingCells({
  likelihood,
  impact,
}: {
  likelihood: Likelihood;
  impact: Impact;
}): [string, string, string] {
  return [
    humanizeEnum(likelihood),
    humanizeEnum(impact),
    LEVEL_LABEL[ratingLevel(likelihood, impact)],
  ];
}

/** Placeholder for a rating that has not been assessed yet. */
export const UNRATED_CELLS: [string, string, string] = ['', '', ''];

/**
 * Level matching the tables' CURRENT RISK column: inherent moved toward the
 * strategy's target by linked-task completion.
 */
export function currentLevelCell(input: {
  likelihood: Likelihood;
  impact: Impact;
  strategy: RiskTreatmentType;
  tasks: { status: TaskStatus }[];
}): string {
  return LEVEL_LABEL[getRiskLevelFromScore(currentSeverityScore(input))];
}
