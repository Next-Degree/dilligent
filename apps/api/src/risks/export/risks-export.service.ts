import { Injectable } from '@nestjs/common';
import { db, Prisma } from '@db';
import { buildCsv } from '../../utils/csv';
import { RISK_CSV_HEADERS, RISK_CSV_SELECT, toRiskCsvRow } from './risk-csv';

@Injectable()
export class RisksExportService {
  /**
   * The organization's risk register as CSV. Archived risks are left out, the
   * same as the ISMS Risk Treatment Plan. `assignmentFilter` narrows the rows
   * for restricted roles exactly as the list endpoint does.
   */
  async exportCsv({
    organizationId,
    assignmentFilter,
  }: {
    organizationId: string;
    assignmentFilter: Prisma.RiskWhereInput;
  }): Promise<string> {
    const risks = await db.risk.findMany({
      where: {
        organizationId,
        status: { not: 'archived' },
        AND: [assignmentFilter],
      },
      select: RISK_CSV_SELECT,
      orderBy: { createdAt: 'desc' },
    });

    return buildCsv({
      headers: RISK_CSV_HEADERS,
      rows: risks.map(toRiskCsvRow),
    });
  }
}
