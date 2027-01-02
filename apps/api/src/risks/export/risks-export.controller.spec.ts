import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  VersioningType,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Response } from 'express';

jest.mock('@db', () => ({
  ...jest.requireActual('@prisma/client'),
  db: {},
}));
jest.mock('../../auth/auth.server', () => ({
  auth: { api: { getSession: jest.fn() } },
}));
jest.mock('@trycompai/auth', () => ({
  statement: { risk: ['create', 'read', 'update', 'delete'] },
  BUILT_IN_ROLE_PERMISSIONS: {},
}));

import { AUDIT_READ_KEY } from '../../audit/skip-audit-log.decorator';
import { HybridAuthGuard } from '../../auth/hybrid-auth.guard';
import { PERMISSIONS_KEY, PermissionGuard } from '../../auth/permission.guard';
import type { AuthContext } from '../../auth/types';
import { RisksController } from '../risks.controller';
import { RisksService } from '../risks.service';
import { RisksExportController } from './risks-export.controller';
import { RisksExportService } from './risks-export.service';

const baseAuth: AuthContext = {
  organizationId: 'org_1',
  authType: 'session',
  isApiKey: false,
  isPlatformAdmin: false,
  userRoles: ['auditor'],
  userId: 'usr_1',
  userEmail: 'auditor@example.com',
  memberId: 'mem_1',
};

function fakeResponse() {
  const headers: Record<string, string> = {};
  const res = {
    setHeader: jest.fn((name: string, value: string) => {
      headers[name] = value;
    }),
    send: jest.fn(),
  };
  return { res, headers };
}

describe('RisksExportController', () => {
  const exportCsv = jest.fn().mockResolvedValue('csv-body');
  const controller = new RisksExportController({ exportCsv });

  beforeEach(() => exportCsv.mockClear());

  it('requires risk:read and opts into read audit logging', () => {
    const reflector = new Reflector();
    // Read the handler through its descriptor: a bare `Class.prototype.method`
    // reference trips the unbound-method lint rule.
    const metadataOf = (key: string, method: keyof RisksExportController) => {
      const handler: unknown = Object.getOwnPropertyDescriptor(
        RisksExportController.prototype,
        method,
      )?.value;
      if (typeof handler !== 'function') throw new Error(`${method} missing`);
      return reflector.get<unknown>(key, handler);
    };
    expect(metadataOf(PERMISSIONS_KEY, 'exportRisksCsv')).toEqual([
      { resource: 'risk', actions: ['read'] },
    ]);
    expect(metadataOf(AUDIT_READ_KEY, 'exportRisksCsv')).toBe(true);
  });

  it('exports the full register for an auditor and sends it as a CSV attachment', async () => {
    const { res, headers } = fakeResponse();

    await controller.exportRisksCsv(
      'org_1',
      baseAuth,
      res as unknown as Response,
    );

    expect(exportCsv).toHaveBeenCalledWith({
      organizationId: 'org_1',
      assignmentFilter: {},
    });
    expect(headers['Content-Type']).toBe('text/csv; charset=utf-8');
    expect(headers['Content-Disposition']).toMatch(
      /^attachment; filename="risks-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(res.send).toHaveBeenCalledWith('csv-body');
  });

  it('limits restricted roles to risks assigned to them', async () => {
    const { res } = fakeResponse();

    await controller.exportRisksCsv(
      'org_1',
      { ...baseAuth, userRoles: ['employee'] },
      res as unknown as Response,
    );

    expect(exportCsv).toHaveBeenCalledWith({
      organizationId: 'org_1',
      assignmentFilter: { assigneeId: 'mem_1' },
    });
  });
});

describe('risks export routing', () => {
  let app: INestApplication;
  const exportCsv = jest.fn().mockResolvedValue('"ID"');
  const findById = jest.fn();

  class FakeAuthGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      Object.assign(context.switchToHttp().getRequest(), baseAuth);
      return true;
    }
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      // Same order as RisksModule.
      controllers: [RisksExportController, RisksController],
      providers: [
        { provide: RisksExportService, useValue: { exportCsv } },
        { provide: RisksService, useValue: { findById } },
      ],
    })
      .overrideGuard(HybridAuthGuard)
      .useClass(FakeAuthGuard)
      .overrideGuard(PermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves /v1/risks/export.csv from the export controller, not /risks/:id', async () => {
    const response = await request(app.getHttpServer()).get(
      '/v1/risks/export.csv',
    );

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(exportCsv).toHaveBeenCalled();
    expect(findById).not.toHaveBeenCalled();
  });
});
