import type { Prisma } from '@db';
import type { CsvCell } from '../../utils/csv';
import {
  MEMBER_NAME_EMAIL_SELECT,
  humanizeEnum,
  memberDisplayName,
  toIsoDate,
} from '../../utils/export-cells';
import { currentLevelCell, ratingCells } from './rating-cells';

/** Columns of the risk register CSV, in order. */
export const RISK_CSV_HEADERS = [
  'ID',
  'Title',
  'Description',
  'Category',
  'Department',
  'Status',
  'Owner',
  'Owner email',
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

export const RISK_CSV_SELECT = {
  id: true,
  title: true,
  description: true,
  category: true,
  department: true,
  status: true,
  likelihood: true,
  impact: true,
  residualLikelihood: true,
  residualImpact: true,
  treatmentStrategy: true,
  treatmentStrategyDescription: true,
  createdAt: true,
  updatedAt: true,
  assignee: MEMBER_NAME_EMAIL_SELECT,
  tasks: { select: { status: true } },
} satisfies Prisma.RiskSelect;

export type RiskCsvSource = Prisma.RiskGetPayload<{
  select: typeof RISK_CSV_SELECT;
}>;

export function toRiskCsvRow(risk: RiskCsvSource): CsvCell[] {
  return [
    risk.id,
    risk.title,
    risk.description,
    humanizeEnum(risk.category),
    risk.department ?? '',
    humanizeEnum(risk.status),
    memberDisplayName(risk.assignee),
    risk.assignee?.user.email ?? '',
    ...ratingCells({ likelihood: risk.likelihood, impact: risk.impact }),
    ...ratingCells({
      likelihood: risk.residualLikelihood,
      impact: risk.residualImpact,
    }),
    currentLevelCell({
      likelihood: risk.likelihood,
      impact: risk.impact,
      strategy: risk.treatmentStrategy,
      tasks: risk.tasks,
    }),
    humanizeEnum(risk.treatmentStrategy),
    risk.treatmentStrategyDescription ?? '',
    toIsoDate(risk.createdAt),
    toIsoDate(risk.updatedAt),
  ];
}
