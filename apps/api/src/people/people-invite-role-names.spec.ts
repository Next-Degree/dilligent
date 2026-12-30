import { Test, TestingModule } from '@nestjs/testing';
import { PeopleInviteService } from './people-invite.service';
import { TimelinesService } from '../timelines/timelines.service';
import type { AuthContext } from '../auth/types';

const invitationCreate = jest.fn();
const memberCreate = jest.fn();
const memberUpdate = jest.fn();

jest.mock('@db', () => ({
  BackgroundCheckStatus: {
    completed: 'completed',
    completed_with_flags: 'completed_with_flags',
  },
  db: {
    organization: { findUnique: jest.fn() },
    user: {
      findFirst: jest.fn(),
      findMany: jest.fn(async () => []),
      create: jest.fn(),
      update: jest.fn(),
    },
    member: {
      findFirst: jest.fn(),
      create: (...args: unknown[]) => memberCreate(...args),
      update: (...args: unknown[]) => memberUpdate(...args),
    },
    invitation: {
      create: (...args: unknown[]) => invitationCreate(...args),
    },
    employeeTrainingVideoCompletion: { createMany: jest.fn() },
    frameworkInstance: { findFirst: jest.fn() },
    organizationRole: { findMany: jest.fn() },
  },
}));

jest.mock('@trycompai/auth', () => ({
  BUILT_IN_ROLE_PERMISSIONS: {
    owner: { member: ['create', 'read', 'update', 'delete'], app: ['read'] },
    admin: { member: ['create', 'read', 'update', 'delete'], app: ['read'] },
    auditor: { member: ['create', 'read'], app: ['read'] },
    employee: { policy: ['read'] },
    contractor: { policy: ['read'] },
  },
  BUILT_IN_ROLE_OBLIGATIONS: {
    owner: {},
    admin: {},
    auditor: {},
    employee: { compliance: true },
    contractor: { compliance: true },
  },
  isRestrictedRole: (role: string) =>
    role === 'employee' || role === 'contractor',
  parseRoleObligations: (value: unknown) =>
    value && typeof value === 'object' ? value : {},
  parseRolePermissions: (value: unknown) =>
    value && typeof value === 'object' ? value : null,
}));

jest.mock('./utils/cancel-removed-member-invitations');
jest.mock('../email/trigger-email', () => ({
  triggerEmail: jest.fn().mockResolvedValue({ id: 'trigger_123' }),
}));

jest.mock('../frameworks/frameworks-timeline.helper', () => ({
  checkAutoCompletePhases: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../email/templates/invite-member', () => ({
  InviteEmail: jest.fn().mockReturnValue('app-email'),
}));

jest.mock('@trycompai/email', () => ({
  InvitePortalEmail: jest.fn().mockReturnValue('portal-email'),
}));

import { db } from '@db';

const mockDb = db as jest.Mocked<typeof db>;

const CALLER = 'user_caller';
const sessionAuth: AuthContext = {
  organizationId: 'org_123',
  authType: 'session',
  isApiKey: false,
  isPlatformAdmin: false,
  userId: CALLER,
  userRoles: null,
};
const apiKeyAuth = (apiKeyScopes: string[]): AuthContext => ({
  organizationId: 'org_123',
  authType: 'api-key',
  isApiKey: true,
  isPlatformAdmin: false,
  userRoles: null,
  apiKeyScopes,
});

/** Route the caller's own membership lookup apart from the invitee lookup. */
function mockMembers({
  callerRole = 'auditor',
  target = null,
}: { callerRole?: string; target?: object | null } = {}) {
  (mockDb.member.findFirst as jest.Mock).mockImplementation(
    async ({ where }: { where: { userId?: string } }) =>
      where.userId === CALLER ? { role: callerRole } : target,
  );
}

describe('PeopleInviteService role names', () => {
  let service: PeopleInviteService;

  const baseParams = {
    organizationId: 'org_123',
    authContext: sessionAuth,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PeopleInviteService,
        { provide: TimelinesService, useValue: {} },
      ],
    }).compile();

    service = module.get<PeopleInviteService>(PeopleInviteService);
    jest.clearAllMocks();
    (mockDb.organizationRole.findMany as jest.Mock).mockResolvedValue([]);
    (mockDb.organization.findUnique as jest.Mock).mockResolvedValue({
      name: 'Test Org',
    });
    (mockDb.user.findFirst as jest.Mock).mockResolvedValue(null);
    mockMembers();
    invitationCreate.mockResolvedValue({ id: 'inv_1' });
  });

  it('refuses a comma-joined element that holds a privileged role for a new address', async () => {
    const results = await service.inviteMembers({
      ...baseParams,
      invites: [{ email: 'new@example.com', roles: ['owner,employee'] }],
    });

    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('transfer-ownership');
    expect(invitationCreate).not.toHaveBeenCalled();
  });

  it('refuses a comma-joined element that holds a privileged role for an existing member', async () => {
    (mockDb.user.findFirst as jest.Mock).mockResolvedValue({
      id: 'user_other',
      email: 'member@example.com',
      emailVerified: true,
    });
    mockMembers({
      target: {
        id: 'member_other',
        role: 'employee',
        deactivated: false,
        isActive: true,
      },
    });

    const results = await service.inviteMembers({
      ...baseParams,
      invites: [{ email: 'member@example.com', roles: ['admin, employee'] }],
    });

    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('privileged role "admin"');
    expect(memberUpdate).not.toHaveBeenCalled();
  });

  it('refuses a comma-joined privileged role from an API key scoped to member:create', async () => {
    const results = await service.inviteMembers({
      ...baseParams,
      authContext: apiKeyAuth(['member:create']),
      invites: [{ email: 'new@example.com', roles: ['employee,owner'] }],
    });

    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('transfer-ownership');
    expect(invitationCreate).not.toHaveBeenCalled();
  });

  it('refuses a comma-joined admin role from an API key scoped to member:create', async () => {
    const results = await service.inviteMembers({
      ...baseParams,
      authContext: apiKeyAuth(['member:create']),
      invites: [{ email: 'new@example.com', roles: ['employee,admin'] }],
    });

    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('privileged role "admin"');
    expect(invitationCreate).not.toHaveBeenCalled();
  });

  it('refuses an invite with no role name', async () => {
    const results = await service.inviteMembers({
      ...baseParams,
      invites: [{ email: 'new@example.com', roles: [' ', ','] }],
    });

    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('At least one valid role is required');
    expect(memberCreate).not.toHaveBeenCalled();
    expect(invitationCreate).not.toHaveBeenCalled();
  });

  it('refuses a custom role that does not exist in the organization', async () => {
    mockMembers({ callerRole: 'owner' });
    const results = await service.inviteMembers({
      ...baseParams,
      invites: [{ email: 'new@example.com', roles: ['Missing Role'] }],
    });

    expect(results[0].success).toBe(false);
    expect(results[0].error).toContain('Unknown organization role "Missing Role"');
    expect(invitationCreate).not.toHaveBeenCalled();
  });

  it('accepts a custom role that exists in the organization', async () => {
    (mockDb.organizationRole.findMany as jest.Mock).mockResolvedValue([
      {
        name: 'Compliance Lead',
        permissions: { app: ['read'] },
        obligations: {},
      },
    ]);

    const results = await service.inviteMembers({
      ...baseParams,
      invites: [{ email: 'new@example.com', roles: ['Compliance Lead'] }],
    });

    expect(results[0].success).toBe(true);
    expect(invitationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: 'Compliance Lead' }),
      }),
    );
  });

  it('stores single role names when a full member manager sends a comma-joined element', async () => {
    mockMembers({ callerRole: 'owner' });
    const results = await service.inviteMembers({
      ...baseParams,
      invites: [
        { email: 'new@example.com', roles: ['admin, auditor', 'admin'] },
      ],
    });

    expect(results[0].success).toBe(true);
    expect(invitationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: 'admin,auditor' }),
      }),
    );
  });
});
