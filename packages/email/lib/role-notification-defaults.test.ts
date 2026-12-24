import { describe, expect, it, vi } from 'vitest';
import { getUnsubscribedEmails, isUserUnsubscribed } from './check-unsubscribe';
import { isDisabledByRoleDefaults, type RoleNotificationRecord } from './role-notification-defaults';

const ORG_ID = 'org_123';

const ALL_ON: RoleNotificationRecord = {
  policyNotifications: true,
  taskReminders: true,
  taskAssignments: true,
  taskMentions: true,
  weeklyTaskDigest: true,
  findingNotifications: true,
};

describe('isDisabledByRoleDefaults', () => {
  it.each([
    [['owner'], false],
    [['admin'], false],
    [['auditor'], true],
    [['employee'], true],
    [['contractor'], true],
    [['security-lead'], true],
    [['admin', 'auditor'], false],
    [['auditor', 'employee'], true],
  ])('weekly digest for roles %j: disabled = %s', (roles, expected) => {
    expect(isDisabledByRoleDefaults({ roles, field: 'weeklyTaskDigest' })).toBe(expected);
  });

  it('keeps auditors on for other notification types', () => {
    expect(isDisabledByRoleDefaults({ roles: ['auditor'], field: 'taskReminders' })).toBe(false);
    expect(isDisabledByRoleDefaults({ roles: ['auditor'], field: 'taskAssignments' })).toBe(false);
  });

  it('keeps custom roles on for other notification types', () => {
    expect(isDisabledByRoleDefaults({ roles: ['security-lead'], field: 'taskMentions' })).toBe(
      false,
    );
  });

  it('keeps the portal-only defaults for employees and contractors', () => {
    expect(isDisabledByRoleDefaults({ roles: ['employee'], field: 'policyNotifications' })).toBe(
      false,
    );
    expect(isDisabledByRoleDefaults({ roles: ['contractor'], field: 'taskReminders' })).toBe(true);
  });
});

function createSingleDb({
  role,
  roleSettings = [],
  emailPreferences = null,
}: {
  role: string;
  roleSettings?: RoleNotificationRecord[];
  emailPreferences?: Record<string, boolean> | null;
}) {
  return {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        emailNotificationsUnsubscribed: false,
        emailPreferences,
        role: 'user',
      }),
    },
    member: { findMany: vi.fn().mockResolvedValue([{ role, deactivated: false, isActive: true }]) },
    roleNotificationSetting: { findMany: vi.fn().mockResolvedValue(roleSettings) },
  };
}

describe('isUserUnsubscribed: weekly digest', () => {
  it.each([
    ['owner', false],
    ['admin', false],
    ['auditor', true],
    ['employee', true],
    ['security-lead', true],
    ['admin,auditor', false],
  ])('role %s with no saved settings: unsubscribed = %s', async (role, expected) => {
    const db = createSingleDb({ role });
    expect(await isUserUnsubscribed(db, 'user@example.test', 'weeklyTaskDigest', ORG_ID)).toBe(
      expected,
    );
  });

  it('sends to an auditor when the org turned the digest on for auditors', async () => {
    const db = createSingleDb({ role: 'auditor', roleSettings: [ALL_ON] });
    expect(await isUserUnsubscribed(db, 'user@example.test', 'weeklyTaskDigest', ORG_ID)).toBe(
      false,
    );
  });

  it('still honors an owner who opted out personally', async () => {
    const db = createSingleDb({ role: 'owner', emailPreferences: { weeklyTaskDigest: false } });
    expect(await isUserUnsubscribed(db, 'user@example.test', 'weeklyTaskDigest', ORG_ID)).toBe(
      true,
    );
  });

  it('leaves task reminders on for an auditor with no saved settings', async () => {
    const db = createSingleDb({ role: 'auditor' });
    expect(await isUserUnsubscribed(db, 'user@example.test', 'taskReminders', ORG_ID)).toBe(false);
  });
});

describe('getUnsubscribedEmails: weekly digest', () => {
  const members = [
    { role: 'owner', user: { email: 'owner@example.test' } },
    { role: 'admin', user: { email: 'admin@example.test' } },
    { role: 'auditor', user: { email: 'auditor@example.test' } },
    { role: 'security-lead', user: { email: 'custom@example.test' } },
  ];
  const emails = members.map((m) => m.user.email);

  function createBatchDb(roleSettings: Array<{ role: string } & RoleNotificationRecord>) {
    return {
      user: {
        findMany: vi.fn().mockResolvedValue(
          emails.map((email) => ({
            email,
            emailNotificationsUnsubscribed: false,
            emailPreferences: null,
            role: 'user',
          })),
        ),
      },
      member: { findMany: vi.fn().mockResolvedValue(
          members.map((m) => ({ ...m, deactivated: false, isActive: true })),
        ) },
      roleNotificationSetting: { findMany: vi.fn().mockResolvedValue(roleSettings) },
    };
  }

  it('only owners and admins get it when the org saved no settings', async () => {
    const result = await getUnsubscribedEmails(
      createBatchDb([]),
      emails,
      'weeklyTaskDigest',
      ORG_ID,
    );
    expect([...result].sort()).toEqual(['auditor@example.test', 'custom@example.test']);
  });

  it('honors a saved setting that turns the digest on for auditors', async () => {
    const result = await getUnsubscribedEmails(
      createBatchDb([{ role: 'auditor', ...ALL_ON }]),
      emails,
      'weeklyTaskDigest',
      ORG_ID,
    );
    expect(result.has('auditor@example.test')).toBe(false);
  });
});
