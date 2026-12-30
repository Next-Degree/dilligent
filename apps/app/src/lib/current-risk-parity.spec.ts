import { Impact, Likelihood, RiskTreatmentType, TaskStatus } from '@db';
import { describe, expect, it } from 'vitest';
// The API's mirror of this math, used by the risk and vendor CSV exports'
// "Current level" column. The API's Jest can't load this ES module package,
// so parity is checked from here.
import { currentSeverityScore as apiCurrentSeverityScore } from '../../../api/src/risks/residual-progress';
import { getRiskScore } from './risk-score';
import {
  interpolatedResidualScore,
  previewResidual,
  suggestedResidual,
} from './suggested-residual';

/** Same composition as currentSeverityScore in RisksTable and VendorsTable. */
function tableCurrentSeverityScore({
  likelihood,
  impact,
  strategy,
  tasks,
}: {
  likelihood: Likelihood;
  impact: Impact;
  strategy: RiskTreatmentType;
  tasks: { status: TaskStatus }[];
}): number {
  const inherent = getRiskScore(likelihood, impact);
  const target = previewResidual({
    inherentLikelihood: likelihood,
    inherentImpact: impact,
    strategy,
    hasLinkedWork: tasks.length > 0,
  });
  return interpolatedResidualScore({
    inherentScore: inherent.score,
    targetScore: getRiskScore(target.likelihood, target.impact).score,
    completion: suggestedResidual({ likelihood, impact, strategy, tasks }).completion,
  });
}

const TASK_MIXES: { status: TaskStatus }[][] = [
  [],
  [{ status: TaskStatus.todo }],
  [{ status: TaskStatus.done }],
  [{ status: TaskStatus.not_relevant }],
  [{ status: TaskStatus.done }, { status: TaskStatus.in_progress }],
  [{ status: TaskStatus.done }, { status: TaskStatus.failed }, { status: TaskStatus.in_review }],
  [{ status: TaskStatus.done }, { status: TaskStatus.done }, { status: TaskStatus.todo }],
];

describe('current risk score parity (app table vs API CSV export)', () => {
  it('agrees for every rating, strategy and task mix', () => {
    let compared = 0;
    for (const likelihood of Object.values(Likelihood)) {
      for (const impact of Object.values(Impact)) {
        for (const strategy of Object.values(RiskTreatmentType)) {
          for (const tasks of TASK_MIXES) {
            const input = { likelihood, impact, strategy, tasks };
            expect({ input, score: apiCurrentSeverityScore(input) }).toEqual({
              input,
              score: tableCurrentSeverityScore(input),
            });
            compared += 1;
          }
        }
      }
    }
    expect(compared).toBe(5 * 5 * 4 * TASK_MIXES.length);
  });
});
