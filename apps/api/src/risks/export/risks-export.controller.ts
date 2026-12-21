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
import { AuthContext, OrganizationId } from '../../auth/auth-context.decorator';
import { HybridAuthGuard } from '../../auth/hybrid-auth.guard';
import { PermissionGuard } from '../../auth/permission.guard';
import { RequirePermission } from '../../auth/require-permission.decorator';
import type { AuthContext as AuthContextType } from '../../auth/types';
import { buildRiskAssignmentFilter } from '../../utils/assignment-filter';
import { csvExportFilename } from '../../utils/csv';
import { RisksExportService } from './risks-export.service';

// Registered before RisksController in RisksModule so `export.csv` is not
// captured by `GET /v1/risks/:id`.
@ApiTags('Risks')
@Controller({ path: 'risks', version: '1' })
@UseGuards(HybridAuthGuard, PermissionGuard)
@ApiSecurity('apikey')
export class RisksExportController {
  constructor(private readonly risksExportService: RisksExportService) {}

  @Get('export.csv')
  @RequirePermission('risk', 'read')
  @AuditRead()
  @ApiOperation({
    summary: 'Export the risk register as CSV',
    description:
      'Downloads the risk register as CSV, excluding archived risks: owners, ratings, levels and treatment. Restricted roles only receive risks assigned to them.',
  })
  @ApiProduces('text/csv')
  @ApiOkResponse({ description: 'CSV file of the risk register' })
  async exportRisksCsv(
    @OrganizationId() organizationId: string,
    @AuthContext() authContext: AuthContextType,
    @Res() res: Response,
  ): Promise<void> {
    const assignmentFilter = buildRiskAssignmentFilter(
      authContext.memberId,
      authContext.userRoles,
      { isApiKey: authContext.isApiKey },
    );

    const csv = await this.risksExportService.exportCsv({
      organizationId,
      assignmentFilter,
    });

    const filename = csvExportFilename({ prefix: 'risks' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }
}
