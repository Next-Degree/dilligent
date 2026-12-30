import { describe, expect, it, vi } from 'vitest';
import { getUnsubscribedEmails, isUserUnsubscribed } from './check-unsubscribe';
import { isPlatformAdminBlocked } from './platform-admin-email';

const ORG_ID = 'org_123';

function orgLookup(isInternal: boolean | null) {
  return {
    findUnique: vi.fn().mockResolvedValue(isInternal === null ? null : { isInternal }),
  };
}

describe('isPlatformAdminBlocked', () => {
  it('allows platform admins in an internal org', async () => {
    const db = { organization: orgLookup(true) };
    expect(await isPlatformAdminBlocked({ db, organizationId: ORG_ID })).toBe(false);
  });

  it('blocks platform admins in a customer org', async () => {
    const db = { organization: orgLookup(false) };
    expect(await isPlatformAdminBlocked({ db, organizationId: ORG_ID })).toBe(true);
  });

  it('blocks when the org is not found', async () => {
    const db = { organization: orgLookup(null) };
    expect(await isPlatformAdminBlocked({ db, organizationId: ORG_ID })).toBe(true);
  });

  it('blocks when there is no org to check', async () => {
    const db = { organization: orgLookup(true) };
    expect(await isPlatformAdminBlocked({ db })).toBe(true);
    expect(db.organization.findUnique).not.toHaveBeenCalled();
  });

  it('blocks when the org lookup throws', async () => {
    const db = { organization: { findUnique: vi.fn().mockRejectedValue(new Error('pool timeout')) } };
    expect(await isPlatformAdminBlocked({ db, organizationId: ORG_ID })).toBe(true);
  });

  it('blocks when the db cannot look up orgs', async () => {
    expect(await isPlatformAdminBlocked({ db: {}, organizationId: ORG_ID })).toBe(true);
  });
});

function createSingleDb({ isInternal, role }: { isInternal: boolean; role: string }) {
  return {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        emailNotificationsUnsubscribed: false,
        emailPreferences: null,
        role,
      }),
    },
    member: { findMany: vi.fn().mockResolvedValue([{ role: 'owner', deactivated: false, isActive: true }]) },
    roleNotificationSetting: { findMany: vi.fn().mockResolvedValue([]) },
    organization: orgLookup(isInternal),
  };
}

describe('isUserUnsubscribed: platform admins', () => {
  it('sends to a platform admin who is an owner of an internal org', async () => {
    const db = createSingleDb({ isInternal: true, role: 'admin' });
    expect(await isUserUnsubscribed(db, 'staff@example.test', 'weeklyTaskDigest', ORG_ID)).toBe(
      false,
    );
  });

  it('still applies role settings to a platform admin in an internal org', async () => {
    const db = createSingleDb({ isInternal: true, role: 'admin' });
    db.member.findMany.mockResolvedValue([{ role: 'employee', deactivated: false, isActive: true }]);
    expect(await isUserUnsubscribed(db, 'staff@example.test', 'weeklyTaskDigest', ORG_ID)).toBe(
      true,
    );
  });

  it('blocks a platform admin in a customer org', async () => {
    const db = createSingleDb({ isInternal: false, role: 'admin' });
    expect(await isUserUnsubscribed(db, 'staff@example.test', 'weeklyTaskDigest', ORG_ID)).toBe(
      true,
    );
  });

  it('blocks a platform admin when no org is given', async () => {
    const db = createSingleDb({ isInternal: true, role: 'admin' });
    expect(await isUserUnsubscribed(db, 'staff@example.test')).toBe(true);
  });

  it('blocks a platform admin when the org lookup throws', async () => {
    const db = createSingleDb({ isInternal: false, role: 'admin' });
    db.organization.findUnique.mockRejectedValue(new Error('pool timeout'));
    expect(await isUserUnsubscribed(db, 'staff@example.test', 'weeklyTaskDigest', ORG_ID)).toBe(
      true,
    );
  });

  it('does not look up the org for regular users', async () => {
    const db = createSingleDb({ isInternal: false, role: 'user' });
    expect(await isUserUnsubscribed(db, 'user@example.test', 'weeklyTaskDigest', ORG_ID)).toBe(
      false,
    );
    expect(db.organization.findUnique).not.toHaveBeenCalled();
  });
});

describe('getUnsubscribedEmails: platform admins', () => {
  const users = [
    { email: 'staff@example.test', role: 'admin' },
    { email: 'owner@example.test', role: 'user' },
  ];

  function createBatchDb(isInternal: boolean) {
    return {
      user: {
        findMany: vi.fn().mockResolvedValue(
          users.map((u) => ({ ...u, emailNotificationsUnsubscribed: false, emailPreferences: null })),
        ),
      },
      member: {
        findMany: vi
          .fn()
          .mockResolvedValue(users.map((u) => ({ role: 'owner', deactivated: false, isActive: true, user: { email: u.email } }))),
      },
      roleNotificationSetting: { findMany: vi.fn().mockResolvedValue([]) },
      organization: orgLookup(isInternal),
    };
  }

  const emails = users.map((u) => u.email);

  it('sends to platform admins in an internal org', async () => {
    const result = await getUnsubscribedEmails(createBatchDb(true), emails, 'policyNotifications', ORG_ID);
    expect(result.size).toBe(0);
  });

  it('blocks platform admins in a customer org', async () => {
    const result = await getUnsubscribedEmails(createBatchDb(false), emails, 'policyNotifications', ORG_ID);
    expect([...result]).toEqual(['staff@example.test']);
  });

  it('blocks only the platform admin when the org lookup throws', async () => {
    const db = createBatchDb(true);
    db.organization.findUnique.mockRejectedValue(new Error('pool timeout'));
    const result = await getUnsubscribedEmails(db, emails, 'policyNotifications', ORG_ID);
    expect([...result]).toEqual(['staff@example.test']);
  });

  it('looks up the org once per batch', async () => {
    const db = createBatchDb(true);
    await getUnsubscribedEmails(db, emails, 'policyNotifications', ORG_ID);
    expect(db.organization.findUnique).toHaveBeenCalledTimes(1);
  });
});
