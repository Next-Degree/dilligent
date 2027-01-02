import { RE2JS } from 're2js';
import type { z } from 'zod';
import type { AggregateStep, Condition, DSLStep } from './types';

const maxPatternLength = 1024;

function checkCondition(condition?: Condition | AggregateStep['condition']): void {
  if (!condition) return;
  if ('op' in condition) {
    if (condition.op === 'not') checkCondition(condition.condition);
    else condition.conditions?.forEach(checkCondition);
    return;
  }
  if (condition.operator === 'matches') compileMatchPattern(condition.value);
}

// Inspect every pattern before emitting evidence, even in branches and loops
// that won't run. Legacy rows may omit unrelated fields required on new saves.
export function validateStoredPatterns(steps: DSLStep[]): void {
  for (const step of steps) {
    switch (step.type) {
      case 'aggregate':
        checkCondition(step.filter);
        checkCondition(step.condition);
        break;
      case 'forEach':
        checkCondition(step.filter);
        step.conditions?.forEach(checkCondition);
        if (step.steps) validateStoredPatterns(step.steps);
        break;
      case 'branch':
        checkCondition(step.condition);
        if (step.then) validateStoredPatterns(step.then);
        if (step.else) validateStoredPatterns(step.else);
        break;
    }
  }
}

export function compileMatchPattern(value: unknown) {
  if (typeof value !== 'string' || value.length > maxPatternLength) {
    throw new Error(`matches requires a string of at most ${maxPatternLength} characters`);
  }
  try {
    return RE2JS.compile(value);
  } catch {
    throw new Error('Invalid or unsupported RE2 pattern for matches');
  }
}

export function validateMatchPattern(
  comparison: { operator: string; value?: unknown },
  ctx: z.RefinementCtx,
) {
  if (comparison.operator !== 'matches') return;
  try {
    compileMatchPattern(comparison.value);
  } catch (error) {
    ctx.addIssue({
      code: 'custom',
      path: ['value'],
      message: error instanceof Error ? error.message : 'Invalid match pattern',
    });
  }
}
