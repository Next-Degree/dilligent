'use client';

import { useApiSWR } from '@/hooks/use-api-swr';
import { FindingArea } from '@db';
import {
  Checkbox,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@trycompai/design-system';
import { useMemo } from 'react';

export type TargetKind =
  | 'task'
  | 'policy'
  | 'vendor'
  | 'risk'
  | 'member'
  | 'device'
  | 'evidenceFormType'
  | 'area';

const AREA_OPTIONS: { value: FindingArea; label: string }[] = [
  { value: FindingArea.people, label: 'People' },
  { value: FindingArea.documents, label: 'Documents' },
  { value: FindingArea.compliance, label: 'Compliance' },
  { value: FindingArea.risks, label: 'Risks (general)' },
  { value: FindingArea.vendors, label: 'Vendors (general)' },
  { value: FindingArea.policies, label: 'Policies (general)' },
];

/** Target kinds linked to frameworks, with the noun used in the "show all" label. */
const FRAMEWORK_SCOPED_KINDS: Partial<Record<TargetKind, string>> = {
  task: 'tasks',
  policy: 'policies',
  evidenceFormType: 'document types',
};

export function isFrameworkScopedKind(kind: TargetKind): boolean {
  return kind in FRAMEWORK_SCOPED_KINDS;
}

type Option = { id: string; label: string };

interface FindingTargetPickerProps {
  kind: TargetKind;
  value: string;
  onChange: (value: string) => void;
  endpointOverrides?: Partial<Record<TargetKind, string | null>>;
  /** False until the org's frameworks have been fetched. */
  frameworksLoaded: boolean;
  /** Instances of the finding's framework. Framework-linked targets are narrowed to these. */
  frameworkInstanceIds: string[];
  /** Bypass the framework filter. Owned by the parent so it outlives this picker, like `value`. */
  showAll: boolean;
  onShowAllChange: (showAll: boolean) => void;
}

export function FindingTargetPicker({
  kind,
  value,
  onChange,
  endpointOverrides,
  frameworksLoaded,
  frameworkInstanceIds,
  showAll,
  onShowAllChange,
}: FindingTargetPickerProps) {
  if (kind === 'area') {
    return (
      <div className="w-full">
        <label className="text-sm font-medium">Area</label>
        <Select
          value={value || FindingArea.people}
          onValueChange={(v) => onChange(v ?? '')}
        >
          <SelectTrigger>
            {AREA_OPTIONS.find((a) => a.value === (value || FindingArea.people))?.label}
          </SelectTrigger>
          <SelectContent>
            {AREA_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <EntityPicker
      kind={kind}
      value={value}
      onChange={onChange}
      endpointOverrides={endpointOverrides}
      frameworksLoaded={frameworksLoaded}
      frameworkInstanceIds={frameworkInstanceIds}
      showAll={showAll}
      onShowAllChange={onShowAllChange}
    />
  );
}

function EntityPicker({
  kind,
  value,
  onChange,
  endpointOverrides,
  frameworksLoaded,
  frameworkInstanceIds,
  showAll,
  onShowAllChange,
}: Omit<FindingTargetPickerProps, 'kind'> & { kind: Exclude<TargetKind, 'area'> }) {
  const hasOverride = endpointOverrides !== undefined && kind in endpointOverrides;
  // Overrides mean the sheet targets another org, whose data the current org's
  // framework instances can't filter — even for kinds left on their default.
  const isFrameworkScoped =
    endpointOverrides === undefined && isFrameworkScopedKind(kind);

  const endpoint = useMemo(() => {
    // An explicit override (including `null`) wins over the default. `null`
    // means "no admin endpoint exists for this kind", so skip fetching.
    if (hasOverride) return endpointOverrides?.[kind] ?? null;
    const baseEndpoint = endpointForKind(kind);
    if (!isFrameworkScoped || showAll) return baseEndpoint;
    // Wait for the frameworks so the full list doesn't flash first.
    if (!frameworksLoaded) return null;
    if (frameworkInstanceIds.length === 0) return baseEndpoint;
    const params = new URLSearchParams({
      frameworkInstanceIds: frameworkInstanceIds.join(','),
    });
    return `${baseEndpoint}?${params.toString()}`;
  }, [
    kind,
    hasOverride,
    endpointOverrides,
    isFrameworkScoped,
    showAll,
    frameworksLoaded,
    frameworkInstanceIds,
  ]);
  const { data } = useApiSWR<unknown>(endpoint, { refreshInterval: 0 });
  const options = useMemo<Option[]>(
    () => extractOptions(kind, data),
    [kind, data],
  );

  const handleShowAllChange = (checked: boolean) => {
    onShowAllChange(checked);
    // The selected item may not be in the narrowed list.
    if (!checked) onChange('');
  };

  return (
    <div className="w-full">
      <label className="text-sm font-medium">Select {labelForKind(kind)}</label>
      <Select value={value} onValueChange={(v) => onChange(v ?? '')}>
        <SelectTrigger>
          <span className="block max-w-full truncate text-left">
            {options.find((o) => o.id === value)?.label ?? `Select…`}
          </span>
        </SelectTrigger>
        <SelectContent>
          {options.length === 0 && <SelectItem value="__none" disabled>No options</SelectItem>}
          {options.map((opt) => (
            <SelectItem key={opt.id} value={opt.id}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {isFrameworkScoped && frameworkInstanceIds.length > 0 && (
        // Items that aren't linked to a framework only show up in the full list.
        <label className="mt-1 flex min-h-10 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={showAll} onCheckedChange={handleShowAllChange} />
          Show {FRAMEWORK_SCOPED_KINDS[kind]} from all frameworks
        </label>
      )}
    </div>
  );
}

function endpointForKind(kind: Exclude<TargetKind, 'area'>): string | null {
  switch (kind) {
    case 'task':
      return '/v1/tasks';
    case 'policy':
      return '/v1/policies';
    case 'vendor':
      return '/v1/vendors';
    case 'risk':
      return '/v1/risks';
    case 'member':
      return '/v1/people';
    case 'device':
      return '/v1/devices';
    case 'evidenceFormType':
      return '/v1/evidence-forms';
    default:
      return null;
  }
}

function extractOptions(
  kind: Exclude<TargetKind, 'area'>,
  data: unknown,
): Option[] {
  if (!data) return [];
  // `useApiSWR` wraps responses as { data: T }. Different endpoints return
  // T as either an array, a { data: [...] } envelope, or a { data: { data: [...] } }
  // double-envelope. Normalise all three here.
  const payload = (data as { data?: unknown }).data;
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { data?: unknown })?.data)
      ? ((payload as { data: unknown[] }).data)
      : Array.isArray(
            ((payload as { data?: { data?: unknown } })?.data as { data?: unknown })?.data,
          )
        ? (
            (payload as { data: { data: unknown[] } }).data.data
          )
        : [];

  return list
    .map((raw): Option | null => {
      const item = raw as Record<string, unknown>;

      // Document types use `type` as the ID (matches Finding.evidenceFormType).
      if (kind === 'evidenceFormType') {
        const type = typeof item.type === 'string' ? item.type : null;
        if (!type) return null;
        const title =
          (typeof item.title === 'string' && item.title) || type;
        return { id: type, label: title };
      }

      const id = typeof item.id === 'string' ? item.id : null;
      if (!id) return null;

      if (kind === 'member') {
        const user = item.user as
          | { name?: string; email?: string }
          | undefined;
        return { id, label: user?.name || user?.email || id };
      }

      const label =
        (typeof item.name === 'string' && item.name) ||
        (typeof item.title === 'string' && item.title) ||
        (typeof item.hostname === 'string' && item.hostname) ||
        id;
      return { id, label: String(label) };
    })
    .filter((x): x is Option => x !== null);
}

function labelForKind(kind: Exclude<TargetKind, 'area'>): string {
  switch (kind) {
    case 'task':
      return 'task';
    case 'policy':
      return 'policy';
    case 'vendor':
      return 'vendor';
    case 'risk':
      return 'risk';
    case 'member':
      return 'person';
    case 'device':
      return 'device';
    case 'evidenceFormType':
      return 'document type';
  }
}
