import type { Impact, Likelihood } from '@db';
import { humanizeEnum } from '../../utils/export-cells';
import { LEVEL_LABEL, ratingLevel } from '../risk-level';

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
