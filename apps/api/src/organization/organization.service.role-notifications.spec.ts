jest.mock('@db', () => ({
  db: {
    roleNotificationSetting: { findMany: jest.fn() },
    organizationRole: { findMany: jest.fn() },
  },
  Role: {},
}));

jest.mock('../app/s3', () => ({
  s3Client: {},
  getSignedUrl: jest.fn(),
  PutObjectCommand: jest.fn(),
  GetObjectCommand: jest.fn(),
  APP_AWS_ORG_ASSETS_BUCKET: 'bucket',
}));

jest.mock('@trycompai/auth', () => ({
  allRoles: { owner: {}, admin: {}, auditor: {}, employee: {}, contractor: {} },
}));

import { db } from '@db';
import { OrganizationService } from './organization.service';

const mockedDb = db as unknown as {
  roleNotificationSetting: { findMany: jest.Mock };
  organizationRole: { findMany: jest.Mock };
};

describe('OrganizationService.getRoleNotificationSettings: weekly digest defaults', () => {
  const service = new OrganizationService();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedDb.roleNotificationSetting.findMany.mockResolvedValue([]);
    mockedDb.organizationRole.findMany.mockResolvedValue([{ name: 'security-lead' }]);
  });

  async function getDigestByRole() {
    const { data } = await service.getRoleNotificationSettings('org_1');
    return Object.fromEntries(data.map((c) => [c.role, c.notifications.weeklyTaskDigest]));
  }

  it('defaults the digest on for owners and admins only', async () => {
    expect(await getDigestByRole()).toEqual({
      owner: true,
      admin: true,
      auditor: false,
      employee: false,
      contractor: false,
      'security-lead': false,
    });
  });

  it('keeps other notifications on by default for custom roles', async () => {
    const { data } = await service.getRoleNotificationSettings('org_1');
    const custom = data.find((c) => c.role === 'security-lead');
    expect(custom?.notifications.taskReminders).toBe(true);
    expect(custom?.notifications.taskAssignments).toBe(true);
  });

  it('shows a saved setting instead of the default', async () => {
    mockedDb.roleNotificationSetting.findMany.mockResolvedValue([
      {
        role: 'auditor',
        policyNotifications: true,
        taskReminders: false,
        taskAssignments: false,
        taskMentions: false,
        weeklyTaskDigest: true,
        findingNotifications: true,
      },
    ]);
    expect((await getDigestByRole()).auditor).toBe(true);
  });
});
