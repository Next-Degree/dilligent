import { Reflector } from '@nestjs/core';
import type { Response } from 'express';

jest.mock('@db', () => ({ db: {} }));
jest.mock('../../auth/auth.server', () => ({
  auth: { api: { getSession: jest.fn() } },
}));
jest.mock('@trycompai/auth', () => ({
  statement: { vendor: ['create', 'read', 'update', 'delete'] },
  BUILT_IN_ROLE_PERMISSIONS: {},
}));

import { AUDIT_READ_KEY } from '../../audit/skip-audit-log.decorator';
import { PERMISSIONS_KEY } from '../../auth/permission.guard';
import { VendorsExportController } from './vendors-export.controller';

describe('VendorsExportController', () => {
  const exportCsv = jest.fn().mockResolvedValue('csv-body');
  const controller = new VendorsExportController({ exportCsv });

  it('requires vendor:read and opts into read audit logging', () => {
    const reflector = new Reflector();
    // Read the handler through its descriptor: a bare `Class.prototype.method`
    // reference trips the unbound-method lint rule.
    const metadataOf = (key: string, method: keyof VendorsExportController) => {
      const handler: unknown = Object.getOwnPropertyDescriptor(
        VendorsExportController.prototype,
        method,
      )?.value;
      if (typeof handler !== 'function') throw new Error(`${method} missing`);
      return reflector.get<unknown>(key, handler);
    };
    expect(metadataOf(PERMISSIONS_KEY, 'exportVendorsCsv')).toEqual([
      { resource: 'vendor', actions: ['read'] },
    ]);
    expect(metadataOf(AUDIT_READ_KEY, 'exportVendorsCsv')).toBe(true);
  });

  it('sends the organization vendor list as a CSV attachment', async () => {
    const headers: Record<string, string> = {};
    const res = {
      setHeader: jest.fn((name: string, value: string) => {
        headers[name] = value;
      }),
      send: jest.fn(),
    };

    await controller.exportVendorsCsv('org_1', res as unknown as Response);

    expect(exportCsv).toHaveBeenCalledWith({ organizationId: 'org_1' });
    expect(headers['Content-Type']).toBe('text/csv; charset=utf-8');
    expect(headers['Content-Disposition']).toMatch(
      /^attachment; filename="vendors-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(res.send).toHaveBeenCalledWith('csv-body');
  });
});
