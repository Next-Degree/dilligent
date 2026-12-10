export const PLATFORM_ADMIN_ROLE = 'admin';

export interface OrganizationLookupDb {
  organization?: {
    findUnique: (args: {
      where: { id: string };
      select: { isInternal: boolean };
    }) => Promise<{ isInternal: boolean } | null>;
  };
}

/**
 * Platform admins (User.role === 'admin') are support staff embedded in
 * customer orgs, so they get no notification emails there. In an internal
 * org (one the platform operator runs itself) they are regular members and
 * get email like everyone else. Mirrors the org participation rule.
 *
 * Fails closed: without an org, a way to look it up, or a successful lookup,
 * platform admins are still blocked.
 */
export async function isPlatformAdminBlocked({
  db,
  organizationId,
}: {
  db: OrganizationLookupDb;
  organizationId?: string;
}): Promise<boolean> {
  if (!organizationId || !db.organization) return true;

  try {
    const org = await db.organization.findUnique({
      where: { id: organizationId },
      select: { isInternal: true },
    });
    return !org?.isInternal;
  } catch {
    // Callers fail open on errors, so a failed lookup must not let platform
    // admins through to a customer org's email.
    return true;
  }
}
