import type { Impact, Likelihood, RiskTreatmentType, TaskStatus } from '@db';
import { getRiskScore } from './risk-level';

// Server-side mirror of the "current risk" math in
// apps/app/src/lib/suggested-residual.ts and the currentSeverityScore helpers
// in RisksTable / VendorsTable. Keep the logic LITERALLY identical: the CSV's
// "Current level" must match the CURRENT RISK column users see in the tables.
// apps/app/src/lib/current-risk-parity.spec.ts runs both implementations over
// every input and fails if they ever disagree. Enum values are written as literals so this
// module never loads the Prisma client at runtime (same as risk-level.ts).
//
// Note: this is NOT the stored residualLikelihood / residualImpact. The table
// interpolates from inherent toward the strategy's projected target as linked
// tasks complete.

const LIKELIHOOD_ORDER: Likelihood[] = [
  'very_unlikely',
  'unlikely',
  'possible',
  'likely',
  'very_likely',
];

const IMPACT_ORDER: Impact[] = [
  'insignificant',
  'minor',
  'moderate',
  'major',
  'severe',
];

function stepDownLikelihood(current: Likelihood, steps: number): Likelihood {
  const idx = LIKELIHOOD_ORDER.indexOf(current);
  return LIKELIHOOD_ORDER[Math.max(0, idx - steps)];
}

function stepDownImpact(current: Impact, steps: number): Impact {
  const idx = IMPACT_ORDER.indexOf(current);
  return IMPACT_ORDER[Math.max(0, idx - steps)];
}

/** Share of linked tasks that are done or not relevant; 0 with no tasks. */
export function taskCompletion(tasks: { status: TaskStatus }[]): number {
  if (tasks.length === 0) return 0;
  const done = tasks.filter(
    (t) => t.status === 'done' || t.status === 'not_relevant',
  ).length;
  return done / tasks.length;
}

/**
 * The residual the strategy would produce at full execution. With no linked
 * work, every strategy except Accept stays at inherent.
 */
function previewResidual({
  inherentLikelihood,
  inherentImpact,
  strategy,
  hasLinkedWork = true,
}: {
  inherentLikelihood: Likelihood;
  inherentImpact: Impact;
  strategy: RiskTreatmentType;
  hasLinkedWork?: boolean;
}): { likelihood: Likelihood; impact: Impact } {
  if (!hasLinkedWork && strategy !== 'accept') {
    return { likelihood: inherentLikelihood, impact: inherentImpact };
  }
  switch (strategy) {
    case 'accept':
      return { likelihood: inherentLikelihood, impact: inherentImpact };
    case 'avoid':
      return { likelihood: 'very_unlikely', impact: 'insignificant' };
    case 'transfer':
      return {
        likelihood: inherentLikelihood,
        impact: stepDownImpact(inherentImpact, 1),
      };
    case 'mitigate':
    default:
      return {
        likelihood: stepDownLikelihood(inherentLikelihood, 1),
        impact: stepDownImpact(inherentImpact, 1),
      };
  }
}

/** Linear interpolation between inherent and target score by completion. */
function interpolatedResidualScore({
  inherentScore,
  targetScore,
  completion,
}: {
  inherentScore: number;
  targetScore: number;
  completion: number;
}): number {
  const lerp = inherentScore - (inherentScore - targetScore) * completion;
  return Math.round(lerp);
}

/** The 1-10 score shown in the risk and vendor tables' CURRENT RISK column. */
export function currentSeverityScore({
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
    completion: taskCompletion(tasks),
  });
}
