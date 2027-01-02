import {
  VENDOR_CSV_HEADERS,
  toVendorCsvRow,
  type VendorCsvSource,
} from './vendor-csv';

function buildVendor(
  overrides: Partial<VendorCsvSource> = {},
): VendorCsvSource {
  return {
    id: 'vnd_1',
    name: 'Acme Cloud',
    website: 'https://acme.example',
    description: 'Hosting',
    category: 'infrastructure',
    deliveryModels: ['saas', 'api_service'],
    dataServiceTypes: [],
    dataFlowRoles: ['processor'],
    isSubProcessor: true,
    status: 'not_assessed',
    source: 'discovered',
    inherentProbability: 'very_likely',
    inherentImpact: 'severe',
    residualProbability: 'possible',
    residualImpact: 'moderate',
    treatmentStrategy: 'transfer',
    treatmentStrategyDescription: 'Contractual DPA',
    createdAt: new Date('2026-02-01T00:00:00Z'),
    updatedAt: new Date('2026-02-02T00:00:00Z'),
    assignee: { user: { name: 'Grace Hopper', email: 'grace@example.com' } },
    owner: null,
    tasks: [],
    ...overrides,
  };
}

function cell(row: unknown[], header: (typeof VENDOR_CSV_HEADERS)[number]) {
  return row[VENDOR_CSV_HEADERS.indexOf(header)];
}

describe('toVendorCsvRow', () => {
  it('produces one cell per header', () => {
    expect(toVendorCsvRow(buildVendor())).toHaveLength(
      VENDOR_CSV_HEADERS.length,
    );
  });

  it('leaves commercial fields out of the export', () => {
    const headers = VENDOR_CSV_HEADERS.join(' ').toLowerCase();
    for (const word of ['cost', 'seat', 'contract', 'renewal', 'notice']) {
      expect(headers).not.toContain(word);
    }
  });

  it('labels enums, lists and flags', () => {
    const row = toVendorCsvRow(buildVendor());
    expect(cell(row, 'Status')).toBe('Not assessed');
    expect(cell(row, 'Source')).toBe('Discovered');
    expect(cell(row, 'Sub-processor')).toBe('Yes');
    expect(cell(row, 'Data service types')).toBe('');
    expect(String(cell(row, 'Delivery models'))).toContain(', ');
    expect(cell(row, 'Treatment strategy')).toBe('Transfer');
  });

  it('computes inherent and residual levels with the shared risk bands', () => {
    // very_likely (5) x severe (5) = 25 -> score 10 -> Very high.
    // possible (3) x moderate (3) = 9 -> score 4 -> Low.
    const row = toVendorCsvRow(buildVendor({ status: 'assessed' }));
    expect(cell(row, 'Inherent likelihood')).toBe('Very likely');
    expect(cell(row, 'Inherent impact')).toBe('Severe');
    expect(cell(row, 'Inherent level')).toBe('Very high');
    expect(cell(row, 'Residual likelihood')).toBe('Possible');
    expect(cell(row, 'Residual impact')).toBe('Moderate');
    expect(cell(row, 'Residual level')).toBe('Low');
  });

  it('leaves ratings blank for an unassessed vendor, matching the table', () => {
    const row = toVendorCsvRow(buildVendor({ status: 'not_assessed' }));
    for (const header of [
      'Inherent likelihood',
      'Inherent impact',
      'Inherent level',
      'Residual likelihood',
      'Residual impact',
      'Residual level',
      'Current level',
    ] as const) {
      expect(cell(row, header)).toBe('');
    }
    expect(row).toHaveLength(VENDOR_CSV_HEADERS.length);
  });

  it('computes the current level from linked task progress', () => {
    // Transfer with no linked work stays at inherent: 25 -> score 10.
    const noTasks = toVendorCsvRow(buildVendor({ status: 'assessed' }));
    expect(cell(noTasks, 'Current level')).toBe('Very high');

    // All tasks done: target very_likely (5) x major (4) = 20 -> score 8.
    const done = toVendorCsvRow(
      buildVendor({ status: 'assessed', tasks: [{ status: 'done' }] }),
    );
    expect(cell(done, 'Current level')).toBe('High');
  });

  it('still rates a vendor whose assessment is in progress', () => {
    const row = toVendorCsvRow(buildVendor({ status: 'in_progress' }));
    expect(cell(row, 'Inherent level')).toBe('Very high');
  });

  it('fills assignee and leaves an unset owner and website empty', () => {
    const row = toVendorCsvRow(buildVendor({ website: null }));
    expect(cell(row, 'Assignee')).toBe('Grace Hopper');
    expect(cell(row, 'Assignee email')).toBe('grace@example.com');
    expect(cell(row, 'Owner')).toBe('');
    expect(cell(row, 'Owner email')).toBe('');
    expect(cell(row, 'Website')).toBe('');
  });
});
