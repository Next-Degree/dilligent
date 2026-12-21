jest.mock('../auth/auth.module', () => ({ AuthModule: class AuthModule {} }));
jest.mock('./risks.controller', () => ({
  RisksController: class RisksController {},
}));
jest.mock('./risk-acceptances.controller', () => ({
  RiskAcceptancesController: class RiskAcceptancesController {},
}));
jest.mock('./export/risks-export.controller', () => ({
  RisksExportController: class RisksExportController {},
}));
jest.mock('./risks.service', () => ({ RisksService: class RisksService {} }));
jest.mock('./risk-acceptances.service', () => ({
  RiskAcceptancesService: class RiskAcceptancesService {},
}));
jest.mock('./export/risks-export.service', () => ({
  RisksExportService: class RisksExportService {},
}));

import { MODULE_METADATA } from '@nestjs/common/constants';
import { RisksExportController } from './export/risks-export.controller';
import { RisksController } from './risks.controller';
import { RisksModule } from './risks.module';

describe('RisksModule routing', () => {
  it('registers the static CSV export route before the dynamic risk ID route', () => {
    const controllers: unknown = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      RisksModule,
    );
    if (!Array.isArray(controllers)) {
      throw new Error('RisksModule controller metadata is missing');
    }

    const exportIndex = controllers.indexOf(RisksExportController);
    expect(exportIndex).toBeGreaterThanOrEqual(0);
    expect(exportIndex).toBeLessThan(controllers.indexOf(RisksController));
  });
});
