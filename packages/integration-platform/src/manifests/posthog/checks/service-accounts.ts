/**
 * PostHog service accounts: organization-owned identities for CI jobs, scripts and agents.
 *
 * The members endpoint returns them next to people, but nobody can verify their mailbox or
 * enrol them in 2FA, so the person rules would fail them forever. Both checks record them
 * under their own `service_account` resource type instead: the access stays in the audit
 * trail, and person-scoped consumers, which read `resourceType: 'user'`, never see them.
 */

import type { CheckContext } from '../../../types';
import { normalizeEmail } from '../client';
import type { PostHogOrganizationMember } from '../types';

const SERVICE_ACCOUNT_DOMAIN = 'service.posthog.com';

/**
 * PostHog sends no service-account flag on a member, so this matches the address it
 * generates: `user-<the account's own uuid>@service.posthog.com`. Requiring the uuid to
 * match, not just the domain, keeps any other address subject to the person rules.
 */
export function isServiceAccount(member: PostHogOrganizationMember): boolean {
  const uuid = member.user?.uuid?.toLowerCase();
  if (!uuid) return false;
  return normalizeEmail(member.user.email) === `user-${uuid}@${SERVICE_ACCOUNT_DOMAIN}`;
}

export function recordServiceAccount(options: {
  ctx: CheckContext;
  email: string;
  name: string;
  role: string;
  organizationName: string;
  evidence: Record<string, unknown>;
}): void {
  const { ctx, email, name, role, organizationName, evidence } = options;

  ctx.pass({
    title: 'Service Account',
    description:
      `${name} is a PostHog service account with ${role} access to ${organizationName}. ` +
      'It does not belong to a person, so email verification and 2FA do not apply.',
    resourceType: 'service_account',
    resourceId: email,
    evidence: { ...evidence, isServiceAccount: true },
  });
}
