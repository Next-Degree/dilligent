'use client';

import { useApiSWR } from '@/hooks/use-api-swr';
import {
  DEFAULT_FINDING_TEMPLATES,
  extractFrameworkInstanceIds,
  extractOrgFrameworkTypes,
  FINDING_CATEGORY_LABELS,
  FINDING_TYPE_FRAMEWORK_OPTIONS,
  FINDING_TYPE_LABELS,
  useFindingActions,
  useFindingTemplates,
  type CreateFindingData,
  type FindingTemplate,
} from '@/hooks/use-findings-api';
import { usePermissions } from '@/hooks/use-permissions';
import { FindingArea, FindingSeverity, FindingType } from '@db';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@trycompai/ui/form';
import { useMediaQuery } from '@trycompai/ui/hooks';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Button,
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Textarea,
} from '@trycompai/design-system';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  FindingTargetPicker,
  isFrameworkScopedKind,
  type TargetKind,
} from './FindingTargetPicker';

const TARGET_OPTIONS: { value: TargetKind; label: string }[] = [
  { value: 'task', label: 'Task' },
  { value: 'policy', label: 'Policy' },
  { value: 'vendor', label: 'Vendor' },
  { value: 'risk', label: 'Risk' },
  { value: 'member', label: 'Person' },
  { value: 'device', label: 'Device' },
  { value: 'evidenceFormType', label: 'Document type' },
  { value: 'area', label: 'Area' },
];

const createFindingSchema = z.object({
  targetKind: z.custom<TargetKind>(),
  targetId: z.string().optional(),
  type: z.nativeEnum(FindingType),
  severity: z.nativeEnum(FindingSeverity),
  templateId: z.string().nullable().optional(),
  content: z.string().min(1, 'Finding content is required'),
});

type FormValues = z.infer<typeof createFindingSchema>;

function capitalizeSeverity(s: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

interface CreateFindingSheetProps {
  organizationId: string;
  /** Pre-select a target (e.g. when opening from a specific page). */
  defaultTarget?: { kind: TargetKind; id?: string };
  /** Framework to pre-select each time the sheet opens (e.g. the active list filter). */
  defaultType?: FindingType;
  /** Optional submit override (admin uses this to post to the admin org-scoped endpoint). */
  createFn?: (payload: CreateFindingData) => Promise<void>;
  /**
   * Optional override of the picker data endpoints. Used by the platform-admin
   * surface so the pickers fetch from `/v1/admin/organizations/<orgId>/...`
   * instead of the current session's org. A `null` override disables the
   * picker for that kind (e.g. when no admin endpoint exists).
   */
  endpointOverrides?: Partial<Record<TargetKind, string | null>>;
  /**
   * Target kinds to hide from the dropdown entirely. Used by the admin surface
   * to disable target types that have no admin-scoped data endpoint.
   */
  disabledTargetKinds?: TargetKind[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function CreateFindingSheet({
  defaultTarget,
  defaultType,
  createFn,
  endpointOverrides,
  disabledTargetKinds,
  open,
  onOpenChange,
  onSuccess,
}: CreateFindingSheetProps) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const defaultTargetId = defaultTarget?.id;
  // A pre-selected target may not be linked to the framework, so start unfiltered.
  const [showAllTargets, setShowAllTargets] = useState(Boolean(defaultTargetId));
  const { hasPermission } = usePermissions();
  const canCreateFinding = hasPermission('finding', 'create');

  const { data: templatesData } = useFindingTemplates();
  const { createFinding } = useFindingActions();

  // Detect which frameworks the org has enabled. Used to (a) gate the Framework
  // dropdown so an auditor can only attribute a finding to a framework the org
  // actually subscribes to, and (b) auto-select sensible defaults below.
  const { data: frameworksData } = useApiSWR<unknown>(
    '/v1/frameworks?includeScores=false',
    { refreshInterval: 0 },
  );
  const frameworksLoaded = frameworksData !== undefined;
  const orgFrameworkTypes = useMemo<FindingType[]>(
    () => extractOrgFrameworkTypes(frameworksData),
    [frameworksData],
  );

  const form = useForm<FormValues>({
    resolver: zodResolver(createFindingSchema),
    defaultValues: {
      targetKind: defaultTarget?.kind ?? 'task',
      targetId: defaultTarget?.id ?? '',
      type: FindingType.soc2,
      severity: FindingSeverity.medium,
      templateId: null,
      content: '',
    },
  });

  // Some targets are listed per framework, so one picked under the previous
  // framework may not belong to the new one.
  const handleFrameworkChange = useCallback(
    (type: FindingType) => {
      if (type === form.getValues('type')) return;
      form.setValue('type', type);
      const { targetKind: kind, targetId } = form.getValues();
      // The caller's own pre-selection is deliberate, so show it rather than drop it.
      if (targetId && targetId === defaultTargetId) {
        setShowAllTargets(true);
      } else if (isFrameworkScopedKind(kind)) {
        form.setValue('targetId', '');
      }
    },
    [form, defaultTargetId],
  );

  // On open, start from the caller's framework, falling back to one the org
  // actually subscribes to — the form defaults to SOC 2, which would be invalid
  // for an ISO-only / HIPAA-only / PCI-only org.
  useEffect(() => {
    if (!open || orgFrameworkTypes.length === 0) return;
    const preferred = defaultType ?? form.getValues('type');
    handleFrameworkChange(
      orgFrameworkTypes.includes(preferred) ? preferred : orgFrameworkTypes[0]!,
    );
  }, [open, defaultType, orgFrameworkTypes, form, handleFrameworkChange]);

  const selectedType = form.watch('type');
  const frameworkInstanceIds = useMemo(
    () => extractFrameworkInstanceIds({ payload: frameworksData, type: selectedType }),
    [frameworksData, selectedType],
  );

  const targetKind = form.watch('targetKind');
  const selectedTemplateId = form.watch('templateId');

  const availableTargetOptions = useMemo(
    () =>
      disabledTargetKinds && disabledTargetKinds.length > 0
        ? TARGET_OPTIONS.filter((o) => !disabledTargetKinds.includes(o.value))
        : TARGET_OPTIONS,
    [disabledTargetKinds],
  );

  const apiTemplates: FindingTemplate[] = templatesData?.data || [];
  const templates: FindingTemplate[] =
    apiTemplates.length > 0 ? apiTemplates : DEFAULT_FINDING_TEMPLATES;

  const selectedTemplate = useMemo(() => {
    if (!selectedTemplateId) return null;
    return templates.find((t) => t.id === selectedTemplateId) ?? null;
  }, [selectedTemplateId, templates]);

  useEffect(() => {
    if (selectedTemplate) form.setValue('content', selectedTemplate.content);
  }, [selectedTemplate, form]);

  const onSubmit = useCallback(
    async (values: FormValues) => {
      setIsSubmitting(true);
      try {
        const payload: CreateFindingData = {
          type: values.type,
          severity: values.severity,
          content: values.content,
          templateId: values.templateId?.startsWith('default_')
            ? undefined
            : values.templateId ?? undefined,
        };

        const targetId = values.targetId?.trim();
        if (values.targetKind === 'area') {
          payload.area = (targetId as FindingArea) || FindingArea.people;
        } else if (values.targetKind === 'evidenceFormType') {
          payload.evidenceFormType = targetId as CreateFindingData['evidenceFormType'];
        } else if (values.targetKind === 'task' && targetId) payload.taskId = targetId;
        else if (values.targetKind === 'policy' && targetId) payload.policyId = targetId;
        else if (values.targetKind === 'vendor' && targetId) payload.vendorId = targetId;
        else if (values.targetKind === 'risk' && targetId) payload.riskId = targetId;
        else if (values.targetKind === 'member' && targetId) payload.memberId = targetId;
        else if (values.targetKind === 'device' && targetId) payload.deviceId = targetId;

        const hasTarget =
          payload.taskId ||
          payload.policyId ||
          payload.vendorId ||
          payload.riskId ||
          payload.memberId ||
          payload.deviceId ||
          payload.evidenceFormType ||
          payload.area;

        if (!hasTarget) {
          toast.error('Please select a target for the finding');
          return;
        }

        if (createFn) {
          await createFn(payload);
        } else {
          await createFinding(payload);
        }
        toast.success('Finding created successfully');
        onOpenChange(false);
        form.reset();
        setShowAllTargets(Boolean(defaultTargetId));
        onSuccess?.();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'Failed to create finding',
        );
      } finally {
        setIsSubmitting(false);
      }
    },
    [createFinding, createFn, defaultTargetId, form, onOpenChange, onSuccess],
  );

  const groupedTemplates = useMemo<Record<string, FindingTemplate[]>>(() => {
    return templates.reduce<Record<string, FindingTemplate[]>>((acc, template) => {
      if (!acc[template.category]) acc[template.category] = [];
      acc[template.category].push(template);
      return acc;
    }, {});
  }, [templates]);

  const findingForm = (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 w-full max-w-none">
        <FormField
          control={form.control}
          name="type"
          render={({ field }) => (
            <FormItem className="w-full">
              <FormLabel>Framework</FormLabel>
              <Select
                value={field.value}
                onValueChange={(value) => {
                  if (value) handleFrameworkChange(value as FindingType);
                }}
              >
                <SelectTrigger>{FINDING_TYPE_LABELS[field.value as FindingType]}</SelectTrigger>
                <SelectContent>
                  {FINDING_TYPE_FRAMEWORK_OPTIONS.map(({ value, label }) => (
                    <SelectItem
                      key={value}
                      value={value}
                      // Gate by the org's enabled frameworks once they're
                      // loaded. While loading (frameworksLoaded === false)
                      // leave everything enabled so the dropdown doesn't
                      // flicker into a fully-disabled state on first paint.
                      disabled={
                        frameworksLoaded &&
                        !orgFrameworkTypes.includes(value as FindingType)
                      }
                    >
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="targetKind"
          render={({ field }) => (
            <FormItem className="w-full">
              <FormLabel>Link this finding to</FormLabel>
              <Select
                value={field.value}
                onValueChange={(value) => {
                  field.onChange(value as TargetKind);
                  form.setValue('targetId', '');
                  setShowAllTargets(false);
                }}
              >
                <SelectTrigger>
                  {availableTargetOptions.find((o) => o.value === field.value)?.label}
                </SelectTrigger>
                <SelectContent>
                  {availableTargetOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FindingTargetPicker
          kind={targetKind}
          value={form.watch('targetId') ?? ''}
          onChange={(v) => form.setValue('targetId', v)}
          endpointOverrides={endpointOverrides}
          frameworksLoaded={frameworksLoaded}
          frameworkInstanceIds={frameworkInstanceIds}
          showAll={showAllTargets}
          onShowAllChange={setShowAllTargets}
        />

        <FormField
          control={form.control}
          name="severity"
          render={({ field }) => (
            <FormItem className="w-full">
              <FormLabel>Severity</FormLabel>
              <Select
                value={field.value}
                onValueChange={(v) => field.onChange(v as FindingSeverity)}
              >
                <SelectTrigger>
                  {capitalizeSeverity(field.value)}
                </SelectTrigger>
                <SelectContent>
                  {(['low', 'medium', 'high', 'critical'] as FindingSeverity[]).map((s) => (
                    <SelectItem key={s} value={s}>
                      {capitalizeSeverity(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="templateId"
          render={({ field }) => (
            <FormItem className="w-full">
              <FormLabel>Finding Template (Optional)</FormLabel>
              <Select
                value={field.value || 'none'}
                onValueChange={(value) => {
                  if (!value || value === 'none') {
                    field.onChange(null);
                    form.setValue('content', '');
                  } else {
                    field.onChange(value);
                  }
                }}
              >
                <SelectTrigger>
                  <span className="block max-w-full truncate text-left">
                    {selectedTemplate ? selectedTemplate.title : 'Select a template...'}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No template — custom finding</SelectItem>
                  {Object.entries(groupedTemplates).map(([category, tpls]) => (
                    <SelectGroup key={category}>
                      <SelectLabel>
                        {FINDING_CATEGORY_LABELS[category] || category}
                      </SelectLabel>
                      {tpls.map((template) => (
                        <SelectItem key={template.id} value={template.id}>
                          {template.title}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="content"
          render={({ field }) => (
            <FormItem className="w-full">
              <FormLabel>Finding Details</FormLabel>
              <FormControl>
                <Textarea {...field} placeholder="Describe the finding in detail..." rows={6} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex justify-end pt-4">
          <Button type="submit" disabled={isSubmitting || !canCreateFinding} loading={isSubmitting}>
            Create Finding
          </Button>
        </div>
      </form>
    </Form>
  );

  if (isDesktop) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Create Finding</SheetTitle>
          </SheetHeader>
          <SheetBody>{findingForm}</SheetBody>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Create Finding</DrawerTitle>
        </DrawerHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{findingForm}</div>
      </DrawerContent>
    </Drawer>
  );
}
