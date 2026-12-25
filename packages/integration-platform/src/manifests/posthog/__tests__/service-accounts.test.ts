import { describe, expect, it } from 'bun:test';
import { twoFactorAuthCheck } from '../checks/two-factor-auth';
import { validAccountsCheck } from '../checks/valid-accounts';
import type { PostHogOrganizationMember } from '../types';
import { createMockContext, member, organization } from './mock-context';

const ACME = organization({ id: 'org-acme' });
const UUID = '00000000-0000-4000-8000-000000000001';
const SERVICE_EMAIL = `user-${UUID}@service.posthog.com`;

/** The shape PostHog returns for a service account: never verified, no 2FA, no login. */
const serviceAccount = (email = SERVICE_EMAIL): PostHogOrganizationMember =>
  member({
    id: 'membership-1',
    is_2fa_enabled: false,
    last_login: null,
    user: {
      uuid: UUID,
      first_name: 'CI Deploys',
      last_name: '',
      email,
      is_email_verified: null,
    },
  });

const contextWith = (members: PostHogOrganizationMember[]) =>
  createMockContext({
    organizations: [ACME],
    organizationDetail: { 'org-acme': ACME },
    members: { 'org-acme': members },
    variables: { allowed_email_domains: 'acme.com' },
  });

for (const check of [validAccountsCheck, twoFactorAuthCheck]) {
  describe(`${check.id} with service accounts`, () => {
    it('records a service account without failing it or reporting it as a person', async () => {
      const ctx = contextWith([serviceAccount(), member({ id: 'ada' })]);

      await check.run(ctx);

      expect(ctx._fails).toHaveLength(0);
      const row = ctx._passes.find((pass) => pass.resourceId === SERVICE_EMAIL);
      expect(row?.resourceType).toBe('service_account');
      expect(row?.evidence).toMatchObject({ name: 'CI Deploys', isServiceAccount: true });
      const people = ctx._passes.filter((pass) => pass.resourceType === 'user');
      expect(people.map((pass) => pass.resourceId)).toEqual(['ada@acme.com']);
    });

    it.each([
      'user-00000000-0000-4000-8000-000000000002@service.posthog.com',
      'someone@service.posthog.com',
      `user-${UUID}@service.posthog.com.evil.test`,
      `user-${UUID}@posthog.com`,
    ])('still fails a lookalike address: %s', async (email) => {
      const ctx = contextWith([serviceAccount(email)]);

      await check.run(ctx);

      expect(ctx._fails.map((fail) => fail.resourceId)).toEqual([email]);
    });
  });
}
