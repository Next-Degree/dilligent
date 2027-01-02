const mockFindMany = jest.fn();

jest.mock('@db', () => ({
  db: { vendor: { findMany: (...args: unknown[]) => mockFindMany(...args) } },
}));

import { CSV_UTF8_BOM } from '../../utils/csv';
import { VendorsExportService } from './vendors-export.service';

describe('VendorsExportService', () => {
  const service = new VendorsExportService();

  beforeEach(() => mockFindMany.mockReset());

  it('scopes the query to the organization', async () => {
    mockFindMany.mockResolvedValue([]);

    await service.exportCsv({ organizationId: 'org_1' });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org_1' },
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  it('never selects commercial fields', async () => {
    mockFindMany.mockResolvedValue([]);

    await service.exportCsv({ organizationId: 'org_1' });

    const { select } = mockFindMany.mock.calls[0][0];
    for (const field of [
      'costCents',
      'costModel',
      'totalSeats',
      'usedSeats',
      'renewalDate',
      'contractTerm',
      'noticePeriodDays',
    ]) {
      expect(select).not.toHaveProperty(field);
    }
  });

  it('returns a BOM-prefixed, header-only CSV when there are no vendors', async () => {
    mockFindMany.mockResolvedValue([]);

    const csv = await service.exportCsv({ organizationId: 'org_1' });

    expect(csv.startsWith(`${CSV_UTF8_BOM}"ID","Name",`)).toBe(true);
    expect(csv.split('\r\n')).toHaveLength(1);
  });
});
