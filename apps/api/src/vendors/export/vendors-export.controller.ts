import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditRead } from '../../audit/skip-audit-log.decorator';
import { OrganizationId } from '../../auth/auth-context.decorator';
import { HybridAuthGuard } from '../../auth/hybrid-auth.guard';
import { PermissionGuard } from '../../auth/permission.guard';
import { RequirePermission } from '../../auth/require-permission.decorator';
import { csvExportFilename } from '../../utils/csv';
import { VendorsExportService } from './vendors-export.service';

// Registered before VendorsController in VendorsModule so `export.csv` is not
// captured by `GET /v1/vendors/:id`.
@ApiTags('Vendors')
@Controller({ path: 'vendors', version: '1' })
@UseGuards(HybridAuthGuard, PermissionGuard)
@ApiSecurity('apikey')
export class VendorsExportController {
  constructor(private readonly vendorsExportService: VendorsExportService) {}

  @Get('export.csv')
  @RequirePermission('vendor', 'read')
  @AuditRead()
  @ApiOperation({
    summary: 'Export the vendor list as CSV',
    description:
      'Downloads all vendors as CSV: classification, sub-processor flag, assignee, owner, ratings, levels and treatment. Commercial fields are not included.',
  })
  @ApiProduces('text/csv')
  @ApiOkResponse({ description: 'CSV file of the vendor list' })
  async exportVendorsCsv(
    @OrganizationId() organizationId: string,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.vendorsExportService.exportCsv({ organizationId });

    const filename = csvExportFilename({ prefix: 'vendors' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }
}
