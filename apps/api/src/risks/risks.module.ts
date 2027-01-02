import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RisksExportController } from './export/risks-export.controller';
import { RisksExportService } from './export/risks-export.service';
import { RiskAcceptancesController } from './risk-acceptances.controller';
import { RiskAcceptancesService } from './risk-acceptances.service';
import { RisksController } from './risks.controller';
import { RisksService } from './risks.service';

@Module({
  imports: [AuthModule],
  // The export controller goes first: its static `export.csv` route must be
  // registered before RisksController's `GET /risks/:id`.
  controllers: [
    RisksExportController,
    RisksController,
    RiskAcceptancesController,
  ],
  providers: [RisksService, RiskAcceptancesService, RisksExportService],
  exports: [RisksService, RiskAcceptancesService],
})
export class RisksModule {}
