import { ForbiddenException, HttpException } from '@nestjs/common';
import {
  type CallerAuthority,
  resolveActorAuthority,
} from './caller-authority';
import {
  assertCanManageHeldRoles,
  authorizeTargetRoles,
  parseTargetRoles,
} from './member-creation-authorization';
import { OWNER_ROLE, parseRoles } from './parse-roles';

export { parseRoles } from './parse-roles';

interface AuthorizeRoleChangeParams {
  organizationId: string;
  caller: CallerAuthority;
  targetMember: { userId: string; role: string };
  newRole: string;
}

const withoutOwner = (roles: string[]) =>
  roles.filter((role) => role !== OWNER_ROLE);

/**
 * Authorization for changing an existing member's roles: PATCH
 * /v1/people/:id, and invite when it re-adds someone who is already a member.
 *
 * Enforces:
 *  - The caller needs member:update.
 *  - Callers cannot change their OWN roles.
 *  - The 'owner' role can only be granted/revoked via /organization/transfer-ownership.
 *  - Only an owner can change the roles of an owner.
 *  - Added roles pass the shared role rules (`authorizeTargetRoles`), and a
 *    non-owner must also have authority over every role the member holds now.
 */
export async function authorizeRoleChange({
  organizationId,
  caller,
  targetMember,
  newRole,
}: AuthorizeRoleChangeParams): Promise<void> {
  if (!caller.permissions.member?.includes('update')) {
    throw new ForbiddenException('Caller lacks permission to update members');
  }
  if (caller.userId && targetMember.userId === caller.userId) {
    throw new ForbiddenException(
      'You cannot change your own role. Use /organization/transfer-ownership to change ownership.',
    );
  }

  const existingRoles = parseRoles(targetMember.role);
  const newRoles = [...parseTargetRoles([newRole])];
  const existingHasOwner = existingRoles.includes(OWNER_ROLE);
  if (newRoles.includes(OWNER_ROLE) !== existingHasOwner) {
    throw new ForbiddenException(
      'Owner role can only be assigned via /organization/transfer-ownership',
    );
  }
  const callerIsOwner = caller.roles.includes(OWNER_ROLE);
  if (existingHasOwner && !callerIsOwner) {
    throw new ForbiddenException(
      'Only an owner can change the roles of an owner',
    );
  }

  // Ownership is unchanged from here on. Roles being added get the full
  // checks; roles the member already holds only need to be within the
  // caller's authority, so stale or legacy names don't block an edit.
  const added = withoutOwner(newRoles).filter(
    (role) => !existingRoles.includes(role),
  );
  if (added.length) {
    await authorizeTargetRoles({ organizationId, roles: added, caller });
  }
  if (callerIsOwner) return;

  try {
    await assertCanManageHeldRoles({
      organizationId,
      roles: existingRoles,
      caller,
    });
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    throw new ForbiddenException(
      `You cannot change the roles of this member. ${error.message}`,
    );
  }
}

/** Who is asking. Session callers carry a userId; API keys carry only scopes. */
export interface MemberActor {
  userId?: string;
  roles?: string[] | null;
  isApiKey?: boolean;
  apiKeyScopes?: string[];
}

/** Build the actor from a request AuthContext — one place, both endpoints. */
export function toMemberActor(authContext: {
  userId?: string;
  userRoles: string[] | null;
  isApiKey: boolean;
  apiKeyScopes?: string[];
}): MemberActor {
  return {
    userId: authContext.userId,
    roles: authContext.userRoles,
    isApiKey: authContext.isApiKey,
    apiKeyScopes: authContext.apiKeyScopes,
  };
}

/**
 * Reinstating a removed or inactive member re-grants every role the dormant row
 * still holds, so it is a role assignment and must clear the same ceiling as
 * `authorizeRoleChange`: the caller must have authority over each stored role,
 * and only an owner may restore a member who holds the owner role. Refuses
 * (403) rather than downgrading, mirroring the role-edit path.
 */
export async function authorizeRoleRestoration({
  organizationId,
  targetMember,
  actor,
}: {
  organizationId: string;
  targetMember: { id: string; userId: string; role: string };
  actor?: MemberActor;
}): Promise<void> {
  const restoredRoles = parseRoles(targetMember.role);
  const caller = await resolveActorAuthority({ organizationId, actor });
  if (caller.roles.includes(OWNER_ROLE)) return;
  if (restoredRoles.includes(OWNER_ROLE)) {
    throw new ForbiddenException(
      'Only an owner can reinstate a member who holds the owner role',
    );
  }

  try {
    await assertCanManageHeldRoles({
      organizationId,
      roles: restoredRoles,
      caller,
    });
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    throw new ForbiddenException(
      `You cannot reinstate this member. ${error.message}`,
    );
  }
}
