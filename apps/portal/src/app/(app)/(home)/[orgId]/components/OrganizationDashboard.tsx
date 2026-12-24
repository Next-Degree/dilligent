import { portalPolicySelect, portalPolicyWhere } from '@/lib/portal-policy-access';
import { getRequiredTrainingGroups } from '@/lib/training/required-groups';
import { toPortalMember, toPortalPolicyView } from '@/lib/portal-policy-view';
import type { Device, Member } from '@db';

import { db } from '@db/server';
import { evidenceFormDefinitionList } from '@trycompai/company';
import { NoAccessMessage } from '../../components/NoAccessMessage';
import type { FleetPolicy, Host } from '../types';
import { EmployeeTasksList } from './EmployeeTasksList';
import { sortPoliciesByName } from './policy/sort-policies-by-name';

const portalForms = evidenceFormDefinitionList
  .filter((f) => f.portalAccessible)
  .map(({ type, title, description }) => ({ type, title, description }));

interface OrganizationDashboardProps {
  organizationId: string;
  member: Pick<Member, 'id' | 'organizationId' | 'department'>;
  fleetPolicies: FleetPolicy[];
  host: Host | null;
  agentDevices: Device[];
}

export async function OrganizationDashboard({
  organizationId,
  member,
  fleetPolicies,
  host,
  agentDevices,
}: OrganizationDashboardProps) {
  // Fetch policies specific to the selected organization
  const policies = sortPoliciesByName(
    (
      await db.policy.findMany({
        where: {
          ...portalPolicyWhere({ organizationId, department: member.department }),
          isRequiredToSign: true,
        },
        select: portalPolicySelect,
      })
    )
      .filter((policy) => !policy.currentVersion || policy.currentVersion.policyId === policy.id)
      .map((policy) => toPortalPolicyView({ policy, memberId: member.id })),
  );

  // Fetch training video completions specific to the member
  const trainingVideos = await db.employeeTrainingVideoCompletion.findMany({
    where: {
      memberId: member.id,
    },
  });

  const [org, trainingGroups] = await Promise.all([
    db.organization.findUnique({
      where: { id: organizationId },
    }),
    getRequiredTrainingGroups(organizationId),
  ]);

  if (!org) {
    return <NoAccessMessage />;
  }

  return (
    <EmployeeTasksList
      organizationId={organizationId}
      policies={policies}
      trainingVideos={trainingVideos}
      member={toPortalMember(member)}
      fleetPolicies={fleetPolicies}
      host={host}
      agentDevices={agentDevices}
      deviceAgentStepEnabled={org.deviceAgentStepEnabled}
      whistleblowerReportEnabled={org.whistleblowerReportEnabled}
      accessRequestFormEnabled={org.accessRequestFormEnabled}
      requiredGroupIds={trainingGroups.map((group) => group.id)}
      portalForms={portalForms}
    />
  );
}
