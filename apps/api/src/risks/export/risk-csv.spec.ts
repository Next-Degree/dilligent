import { RISK_CSV_HEADERS, toRiskCsvRow, type RiskCsvSource } from './risk-csv';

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
    expect(row[4]).toBe('');
    expect(row[6]).toBe('');
    expect(row[7]).toBe('');
    expect(row[15]).toBe('');
  });
});
