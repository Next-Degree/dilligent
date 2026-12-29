import { RISK_CSV_HEADERS, toRiskCsvRow, type RiskCsvSource } from './risk-csv';

function cell(row: unknown[], header: (typeof RISK_CSV_HEADERS)[number]) {
  return row[RISK_CSV_HEADERS.indexOf(header)];
}

function buildRisk(overrides: Partial<RiskCsvSource> = {}): RiskCsvSource {
  return {
    id: 'rsk_1',
    title: 'Data breach',
    description: 'Customer data exposed',
    category: 'technology',
    department: 'it',
    status: 'open',
    likelihood: 'likely',
    impact: 'major',
    residualLikelihood: 'unlikely',
    residualImpact: 'minor',
    treatmentStrategy: 'mitigate',
    treatmentStrategyDescription: 'Encrypt at rest',
    createdAt: new Date('2026-01-02T10:00:00Z'),
    updatedAt: new Date('2026-03-04T10:00:00Z'),
    assignee: { user: { name: 'Ada Lovelace', email: 'ada@example.com' } },
    tasks: [],
    ...overrides,
  };
}

describe('toRiskCsvRow', () => {
  it('produces one cell per header', () => {
    expect(toRiskCsvRow(buildRisk())).toHaveLength(RISK_CSV_HEADERS.length);
  });

  it('maps a risk to labelled cells', () => {
    // Inherent: likely (4) x major (4) = 16 -> score 7 -> High.
    // Residual: unlikely (2) x minor (2) = 4 -> score 2 -> Very low.
    // Current: no linked tasks, so it stays at the inherent score -> High.
    expect(toRiskCsvRow(buildRisk())).toEqual([
      'rsk_1',
      'Data breach',
      'Customer data exposed',
      'Technology',
      'it',
      'Open',
      'Ada Lovelace',
      'ada@example.com',
      'Likely',
      'Major',
      'High',
      'Unlikely',
      'Minor',
      'Very low',
      'High',
      'Mitigate',
      'Encrypt at rest',
      '2026-01-02',
      '2026-03-04',
    ]);
  });

  it('falls back to the owner email when the name is blank', () => {
    const row = toRiskCsvRow(
      buildRisk({ assignee: { user: { name: '  ', email: 'x@example.com' } } }),
    );
    expect(row[6]).toBe('x@example.com');
  });

  it('leaves owner and optional fields empty when unset', () => {
    const row = toRiskCsvRow(
      buildRisk({
        assignee: null,
        department: null,
        treatmentStrategyDescription: null,
      }),
    );
    expect(cell(row, 'Department')).toBe('');
    expect(cell(row, 'Owner')).toBe('');
    expect(cell(row, 'Owner email')).toBe('');
    expect(cell(row, 'Treatment description')).toBe('');
  });

  it('moves the current level toward the target as linked tasks complete', () => {
    // Mitigate target: possible (3) x moderate (3) = 9 -> score 4.
    // Half done: 7 - (7 - 4) * 0.5 = 5.5 -> 6 -> Medium. All done: 4 -> Low.
    const half = toRiskCsvRow(
      buildRisk({ tasks: [{ status: 'done' }, { status: 'todo' }] }),
    );
    expect(cell(half, 'Current level')).toBe('Medium');

    const finished = toRiskCsvRow(
      buildRisk({ tasks: [{ status: 'done' }, { status: 'not_relevant' }] }),
    );
    expect(cell(finished, 'Current level')).toBe('Low');
    // The stored residual columns are unaffected by task progress.
    expect(cell(finished, 'Residual level')).toBe('Very low');
  });
});
