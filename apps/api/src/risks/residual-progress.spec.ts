// Exhaustive parity with the app's CURRENT RISK math lives in
// apps/app/src/lib/current-risk-parity.spec.ts (the app is an ES module, so
// only its Vitest suite can import both implementations).
// Use the real Prisma enums without constructing the client (needs no DB).
jest.mock('@db', () => jest.requireActual('@prisma/client'));

import { Impact, Likelihood, RiskTreatmentType, TaskStatus } from '@db';
import { currentSeverityScore, taskCompletion } from './residual-progress';

describe('taskCompletion', () => {
  it('counts done and not relevant tasks as complete', () => {
    expect(taskCompletion([])).toBe(0);
    expect(
      taskCompletion([
        { status: TaskStatus.done },
        { status: TaskStatus.not_relevant },
        { status: TaskStatus.failed },
        { status: TaskStatus.todo },
      ]),
    ).toBe(0.5);
  });
});

describe('currentSeverityScore', () => {
  const breach = {
    likelihood: Likelihood.likely,
    impact: Impact.major,
    strategy: RiskTreatmentType.mitigate,
  };

  it('stays at the inherent score with no linked work', () => {
    // likely (4) x major (4) = 16 -> score 7.
    expect(currentSeverityScore({ ...breach, tasks: [] })).toBe(7);
  });

  it('interpolates toward the mitigate target by completion', () => {
    // Target possible (3) x moderate (3) = 9 -> score 4.
    // Half done: 7 - (7 - 4) * 0.5 = 5.5 -> rounds to 6.
    expect(
      currentSeverityScore({
        ...breach,
        tasks: [{ status: TaskStatus.done }, { status: TaskStatus.todo }],
      }),
    ).toBe(6);
    expect(
      currentSeverityScore({ ...breach, tasks: [{ status: TaskStatus.done }] }),
    ).toBe(4);
  });

  it('never reduces an accepted risk', () => {
    expect(
      currentSeverityScore({
        ...breach,
        strategy: RiskTreatmentType.accept,
        tasks: [{ status: TaskStatus.done }],
      }),
    ).toBe(7);
  });

  it('pins an avoided risk to the floor once its work is done', () => {
    expect(
      currentSeverityScore({
        ...breach,
        strategy: RiskTreatmentType.avoid,
        tasks: [{ status: TaskStatus.done }],
      }),
    ).toBe(1);
  });
});
