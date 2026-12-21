import { Injectable } from '@nestjs/common';
import { db } from '@db';
import { buildCsv } from '../../utils/csv';
import {
  VENDOR_CSV_HEADERS,
  VENDOR_CSV_SELECT,
  toVendorCsvRow,
} from './vendor-csv';

@Injectable()
export class VendorsExportService {
  /** Every vendor in the organization as CSV, same scope as the list endpoint. */
  async exportCsv({
    organizationId,
  }: {
    organizationId: string;
  }): Promise<string> {
    const vendors = await db.vendor.findMany({
      where: { organizationId },
      select: VENDOR_CSV_SELECT,
      orderBy: { createdAt: 'desc' },
    });

    return buildCsv({
      headers: VENDOR_CSV_HEADERS,
      rows: vendors.map(toVendorCsvRow),
    });
  }
}
