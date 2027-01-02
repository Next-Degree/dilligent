// The CSV export handlers write the response with `@Res()` and return
// nothing. This proves the global AuditLogInterceptor still records each
// download, so a refactor of either side can't silently drop the audit trail.

const mockAuditLogCreate = jest.fn().mockResolvedValue({});

jest.mock('@db', () => ({
  ...jest.requireActual('@prisma/client'),
  db: {
    auditLog: {
      create: (...args: unknown[]) => mockAuditLogCreate(...args),
    },
    member: { findMany: jest.fn().mockResolvedValue([]) },
  },
}));
jest.mock('../auth/auth.server', () => ({
  auth: { api: { getSession: jest.fn() } },
}));
jest.mock('@trycompai/auth', () => ({
  statement: { risk: ['read'], vendor: ['read'] },
  BUILT_IN_ROLE_PERMISSIONS: {},
}));

import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  VersioningType,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ActingUserResolver } from '../auth/acting-user.service';
import { HybridAuthGuard } from '../auth/hybrid-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RisksExportController } from '../risks/export/risks-export.controller';
import { RisksExportService } from '../risks/export/risks-export.service';
import { VendorsExportController } from '../vendors/export/vendors-export.controller';
import { VendorsExportService } from '../vendors/export/vendors-export.service';
import { AuditLogInterceptor } from './audit-log.interceptor';

class AuditorSessionGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    Object.assign(context.switchToHttp().getRequest(), {
      organizationId: 'org_1',
      authType: 'session',
      isApiKey: false,
      userId: 'usr_auditor',
      memberId: 'mem_auditor',
      userRoles: ['auditor'],
    });
    return true;
  }
}

/** Audit rows are persisted fire-and-forget after the response is sent. */
async function waitForAuditWrite(): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (mockAuditLogCreate.mock.calls.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('CSV export audit logging', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [RisksExportController, VendorsExportController],
      providers: [
        {
          provide: RisksExportService,
          useValue: { exportCsv: jest.fn().mockResolvedValue('"ID"') },
        },
        {
          provide: VendorsExportService,
          useValue: { exportCsv: jest.fn().mockResolvedValue('"ID"') },
        },
        { provide: ActingUserResolver, useValue: { resolve: jest.fn() } },
        { provide: APP_INTERCEPTOR, useClass: AuditLogInterceptor },
      ],
    })
      .overrideGuard(HybridAuthGuard)
      .useClass(AuditorSessionGuard)
      .overrideGuard(PermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();
  });

  beforeEach(() => mockAuditLogCreate.mockClear());

  afterAll(async () => {
    await app.close();
  });

  it.each([
    ['/v1/risks/export.csv', 'risk', 'Exported risk register CSV'],
    ['/v1/vendors/export.csv', 'vendor', 'Exported vendor list CSV'],
  ])(
    'records a read audit entry for %s',
    async (path, resource, description) => {
      const response = await request(app.getHttpServer()).get(path);
      expect(response.status).toBe(200);

      await waitForAuditWrite();

      expect(mockAuditLogCreate).toHaveBeenCalledTimes(1);
      expect(mockAuditLogCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId: 'org_1',
          userId: 'usr_auditor',
          memberId: 'mem_auditor',
          description,
          data: expect.objectContaining({ path, resource, permission: 'read' }),
        }),
      });
    },
  );
});
