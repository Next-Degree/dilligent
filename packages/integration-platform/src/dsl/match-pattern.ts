import { RE2JS } from 're2js';
import type { z } from 'zod';

const maxPatternLength = 1024;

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
