import type { Prisma } from '@db';
import {
  dataFlowRoleLabel,
  dataServiceTypeLabel,
  vendorDeliveryModelLabel,
  vendorFunctionLabel,
} from '@trycompai/utils/vendors';
import {
  UNRATED_CELLS,
  currentLevelCell,
  ratingCells,
} from '../../risks/export/rating-cells';
import type { CsvCell } from '../../utils/csv';
import {
  MEMBER_NAME_EMAIL_SELECT,
  humanizeEnum,
  memberDisplayName,
  toIsoDate,
} from '../../utils/export-cells';

/**
 * Columns of the vendor list CSV, in order. Commercial fields (cost, seats,
 * contract term, renewal, notice period) are intentionally left out.
 */
export const VENDOR_CSV_HEADERS = [
  'ID',
  'Name',
  'Website',
  'Description',
  'Category',
  'Delivery models',
  'Data service types',
  'Data flow roles',
  'Sub-processor',
  'Status',
  'Assignee',
  'Assignee email',
  'Owner',
  'Owner email',
  'Source',
  'Inherent likelihood',
  'Inherent impact',
  'Inherent level',
  'Residual likelihood',
  'Residual impact',
  'Residual level',
  'Current level',
  'Treatment strategy',
  'Treatment description',
  'Created',
  'Updated',
] as const;

export const VENDOR_CSV_SELECT = {
  id: true,
  name: true,
  website: true,
  description: true,
  category: true,
  deliveryModels: true,
  dataServiceTypes: true,
  dataFlowRoles: true,
  isSubProcessor: true,
  status: true,
  source: true,
  inherentProbability: true,
  inherentImpact: true,
  residualProbability: true,
  residualImpact: true,
  treatmentStrategy: true,
  treatmentStrategyDescription: true,
  createdAt: true,
  updatedAt: true,
  assignee: MEMBER_NAME_EMAIL_SELECT,
  owner: MEMBER_NAME_EMAIL_SELECT,
  tasks: { select: { status: true } },
} satisfies Prisma.VendorSelect;

export type VendorCsvSource = Prisma.VendorGetPayload<{
  select: typeof VENDOR_CSV_SELECT;
}>;

function labelList({
  values,
  label,
}: {
  values: readonly string[];
  label: (value: string) => string;
}): string {
  return values.map(label).join(', ');
}

export function toVendorCsvRow(vendor: VendorCsvSource): CsvCell[] {
  // Unassessed vendors still hold the schema-default ratings; the vendor table
  // shows "—" for them, so the export leaves the rating cells blank too.
  const isAssessed = vendor.status !== 'not_assessed';
  return [
    vendor.id,
    vendor.name,
    vendor.website ?? '',
    vendor.description,
    vendorFunctionLabel(vendor.category),
    labelList({
      values: vendor.deliveryModels,
      label: vendorDeliveryModelLabel,
    }),
    labelList({ values: vendor.dataServiceTypes, label: dataServiceTypeLabel }),
    labelList({ values: vendor.dataFlowRoles, label: dataFlowRoleLabel }),
    vendor.isSubProcessor ? 'Yes' : 'No',
    humanizeEnum(vendor.status),
    memberDisplayName(vendor.assignee),
    vendor.assignee?.user.email ?? '',
    memberDisplayName(vendor.owner),
    vendor.owner?.user.email ?? '',
    humanizeEnum(vendor.source),
    ...(isAssessed
      ? ratingCells({
          likelihood: vendor.inherentProbability,
          impact: vendor.inherentImpact,
        })
      : UNRATED_CELLS),
    ...(isAssessed
      ? ratingCells({
          likelihood: vendor.residualProbability,
          impact: vendor.residualImpact,
        })
      : UNRATED_CELLS),
    isAssessed
      ? currentLevelCell({
          likelihood: vendor.inherentProbability,
          impact: vendor.inherentImpact,
          strategy: vendor.treatmentStrategy,
          tasks: vendor.tasks,
        })
      : '',
    humanizeEnum(vendor.treatmentStrategy),
    vendor.treatmentStrategyDescription ?? '',
    toIsoDate(vendor.createdAt),
    toIsoDate(vendor.updatedAt),
  ];
}
