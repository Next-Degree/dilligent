export interface RoleNotificationRecord {
  policyNotifications: boolean;
  taskReminders: boolean;
  taskAssignments: boolean;
  taskMentions: boolean;
  weeklyTaskDigest: boolean;
  findingNotifications: boolean;
}

// Portal-only roles should not receive app notifications by default.
const PORTAL_ONLY_ROLES = new Set(['employee', 'contractor']);
const PORTAL_ONLY_DEFAULTS: RoleNotificationRecord = {
  policyNotifications: true,
  taskReminders: false,
  taskAssignments: false,
  taskMentions: false,
  weeklyTaskDigest: false,
  findingNotifications: false,
};

// The weekly digest lists every open task in the org, so by default only the
// people who run the compliance program get it. Every other role (auditor,
// employee, contractor, custom roles) is off unless the org turns it on in its
// role notification settings.
export const WEEKLY_DIGEST_DEFAULT_ROLES: ReadonlySet<string> = new Set(['owner', 'admin']);

/**
 * Built-in defaults, used only when the org has saved no role notification
 * settings for any of the member's roles.
 *
 * Returns true when the defaults turn the notification off for this member.
 * Returns false when the defaults allow it, in which case the caller still
 * checks the user's personal preferences.
 */
export function isDisabledByRoleDefaults({
  roles,
  field,
}: {
  roles: string[];
  field: keyof RoleNotificationRecord;
}): boolean {
  if (field === 'weeklyTaskDigest') {
    return !roles.some((role) => WEEKLY_DIGEST_DEFAULT_ROLES.has(role));
  }

  const allPortalOnly = roles.every((role) => PORTAL_ONLY_ROLES.has(role));
  if (!allPortalOnly) return false;

  return !PORTAL_ONLY_DEFAULTS[field];
}
