import { AppOnboarding } from '@/components/app-onboarding';
import { ExportCsvButton } from '@/components/ExportCsvButton';
import { serverApi } from '@/lib/api-server';
import { HStack, PageHeader, PageLayout } from '@trycompai/design-system';
import { CreateVendorSheet } from '../components/create-vendor-sheet';
import { VendorsTabs } from '../components/VendorsTabs';
import { selectInternalPeople, type OrgPerson } from '../lib/org-people';
import { VendorsTable } from './components/VendorsTable';

interface VendorsApiResponse {
  data: Array<Record<string, unknown>>;
  count: number;
}

interface PeopleApiResponse {
  data: OrgPerson[];
}

interface OnboardingApiResponse {
  triggerJobId: string | null;
}

interface DiscoveredCountApiResponse {
  count: number;
}

export default async function Page({
  params,
}: {
  params: Promise<{ orgId: string }>;
}) {
  const { orgId } = await params;

  const [vendorsResult, peopleResult, onboardingResult, discoveredCountResult] =
    await Promise.all([
      serverApi.get<VendorsApiResponse>('/v1/vendors'),
      serverApi.get<PeopleApiResponse>('/v1/people'),
      serverApi.get<OnboardingApiResponse>('/v1/organization/onboarding'),
      serverApi.get<DiscoveredCountApiResponse>('/v1/vendors/discovered/pending-count'),
    ]);

  const pendingDiscoveredCount = discoveredCountResult.data?.count ?? 0;

  const vendors = vendorsResult.data?.data ?? [];
  const people = peopleResult.data?.data ?? [];
  // Same Assignee set as the vendor detail page: internal (built-in) roles.
  const assignees = selectInternalPeople(people);

  // GET /v1/organization/onboarding returns { triggerJobId, ... } flat (no data wrapper)
  const onboardingRunId = onboardingResult.data?.triggerJobId ?? null;
  const isEmpty = vendors.length === 0;
  const isOnboardingActive = Boolean(onboardingRunId);

  // Show AppOnboarding only if empty AND onboarding is not active
  if (isEmpty && !isOnboardingActive) {
    return (
      <PageLayout
        header={
          <PageHeader
            title="Vendors"
            actions={<CreateVendorSheet assignees={assignees} organizationId={orgId} />}
          />
        }
      >
        <AppOnboarding
          title={'Vendor Management'}
          description={'Manage your vendors and ensure your organization is protected.'}
          cta={'Add vendor'}
          imageSrcLight="/onboarding/vendor-light.webp"
          imageSrcDark="/onboarding/vendor-dark.webp"
          imageAlt="Vendor Management"
          sheetName="createVendorSheet"
          faqs={[
            {
              questionKey: 'What is vendor management?',
              answerKey:
                'Vendor management is the process of managing, and controlling relationships and agreements with third-party suppliers of goods and services.',
            },
            {
              questionKey: 'Why is vendor management important?',
              answerKey:
                'It helps to ensure that you are getting the most value from your vendors, while also minimizing risks and maintaining compliance.',
            },
            {
              questionKey: 'What are the key steps in vendor management?',
              answerKey:
                'The key steps include vendor selection, contract negotiation, performance monitoring, risk management, and relationship management.',
            },
          ]}
        />
      </PageLayout>
    );
  }

  return (
    <PageLayout
      header={
        <PageHeader
          title="Vendors"
          actions={
            <HStack gap="sm" align="center">
              <ExportCsvButton
                endpoint="/v1/vendors/export.csv"
                resource="vendor"
                filenamePrefix="vendors"
                organizationId={orgId}
              />
              <CreateVendorSheet assignees={assignees} organizationId={orgId} />
            </HStack>
          }
        />
      }
    >
      <VendorsTabs orgId={orgId} pendingCount={pendingDiscoveredCount} />
      <VendorsTable
        vendors={vendors as any}
        assignees={assignees}
        onboardingRunId={onboardingRunId}
        orgId={orgId}
      />
    </PageLayout>
  );
}
