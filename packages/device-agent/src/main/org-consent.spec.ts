import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECK_INTERVAL_MS } from '../shared/constants';

const { showMessageBoxSync } = vi.hoisted(() => ({
  showMessageBoxSync: vi.fn((_options: { detail: string }) => 0),
}));

vi.mock('electron', () => ({
  app: { focus: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: { showMessageBoxSync },
}));
vi.mock('./logger', () => ({ log: vi.fn() }));
vi.mock('./store', () => ({
  approveOrganization: vi.fn(),
  getApprovedOrganizationIds: () => [],
}));

import { chooseOrganizationsToReport } from './org-consent';

describe('chooseOrganizationsToReport', () => {
  beforeEach(() => showMessageBoxSync.mockClear());

  it('states how often the agent really reports', () => {
    chooseOrganizationsToReport({
      userId: 'usr_1',
      organizations: [{ organizationId: 'org_1', organizationName: 'Acme' }],
    });

    const hours = CHECK_INTERVAL_MS / (60 * 60 * 1000);
    expect(showMessageBoxSync.mock.calls[0][0].detail).toContain(`every ${hours} hours`);
  });
});
