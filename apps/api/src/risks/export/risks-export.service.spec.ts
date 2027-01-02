const mockFindMany = jest.fn();

jest.mock('@db', () => ({
  db: { risk: { findMany: (...args: unknown[]) => mockFindMany(...args) } },
}));

import { CSV_UTF8_BOM } from '../../utils/csv';
import { RisksExportService } from './risks-export.service';

describe('RisksExportService', () => {
  const service = new RisksExportService();

  beforeEach(() => {
    mockFindMany.mockReset();
  });

  it('scopes to the organization, excludes archived risks and applies the assignment filter', async () => {
    mockFindMany.mockResolvedValue([]);

    await service.exportCsv({
      organizationId: 'org_1',
      assignmentFilter: { assigneeId: 'mem_1' },
    });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org_1',
          status: { not: 'archived' },
          AND: [{ assigneeId: 'mem_1' }],
        },
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  it('returns a header-only CSV when there are no risks', async () => {
    mockFindMany.mockResolvedValue([]);

    const csv = await service.exportCsv({
      organizationId: 'org_1',
      assignmentFilter: {},
    });

    expect(csv.startsWith(`${CSV_UTF8_BOM}"ID","Title",`)).toBe(true);
    expect(csv.split('\r\n')).toHaveLength(1);
  });

  it('writes one row per risk and neutralises formula injection', async () => {
    mockFindMany.mockResolvedValue([
      {
        id: 'rsk_1',
        title: '=HYPERLINK("http://evil")',
        description: 'd',
        category: 'other',
        department: null,
        status: 'open',
        likelihood: 'possible',
        impact: 'moderate',
        residualLikelihood: 'possible',
        residualImpact: 'moderate',
        treatmentStrategy: 'accept',
        treatmentStrategyDescription: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        assignee: null,
        tasks: [],
      },
    ]);

    const csv = await service.exportCsv({
      organizationId: 'org_1',
      assignmentFilter: {},
    });
    const lines = csv.split('\r\n');

    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"\'=HYPERLINK(""http://evil"")"');
  });
});
