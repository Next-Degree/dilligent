import {
  ADMIN_PERMISSIONS,
  AUDITOR_PERMISSIONS,
  mockHasPermission,
  setMockPermissions,
} from '@/test-utils/mocks/permissions';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createContext, useContext, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/use-permissions', () => ({
  usePermissions: () => ({ permissions: {}, hasPermission: mockHasPermission }),
}));

const mockUseApiSWR = vi.fn();
vi.mock('@/hooks/use-api-swr', () => ({
  useApiSWR: (endpoint: string | null) => mockUseApiSWR(endpoint),
}));

const mockPost = vi.fn();
vi.mock('@/hooks/use-api', () => ({ useApi: () => ({ post: mockPost }) }));

vi.mock('@trycompai/ui/hooks', () => ({ useMediaQuery: () => true }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Flatten the design-system Select so options are clickable without a portal.
vi.mock('@trycompai/design-system', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const SelectContext = createContext<(value: string) => void>(() => {});
  return {
    Button: ({ children, disabled }: { children: ReactNode; disabled?: boolean }) => (
      <button type="submit" disabled={disabled}>
        {children}
      </button>
    ),
    Checkbox: ({
      checked,
      onCheckedChange,
    }: {
      checked: boolean;
      onCheckedChange: (checked: boolean) => void;
    }) => (
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onCheckedChange(e.target.checked)}
      />
    ),
    Drawer: Pass,
    DrawerContent: Pass,
    DrawerHeader: Pass,
    DrawerTitle: Pass,
    Select: ({
      children,
      onValueChange,
    }: {
      children: ReactNode;
      onValueChange: (value: string) => void;
    }) => <SelectContext.Provider value={onValueChange}>{children}</SelectContext.Provider>,
    SelectContent: Pass,
    SelectGroup: Pass,
    SelectItem: ({ children, value }: { children: ReactNode; value: string }) => {
      const onValueChange = useContext(SelectContext);
      return (
        <button type="button" role="option" onClick={() => onValueChange(value)}>
          {children}
        </button>
      );
    },
    SelectLabel: Pass,
    SelectTrigger: ({ children }: { children: ReactNode }) => (
      <div data-testid="trigger">{children}</div>
    ),
    Sheet: ({ open, children }: { open: boolean; children: ReactNode }) =>
      open ? <div>{children}</div> : null,
    SheetBody: Pass,
    SheetContent: Pass,
    SheetHeader: Pass,
    SheetTitle: Pass,
    Textarea: (props: React.ComponentProps<'textarea'>) => <textarea {...props} />,
  };
});

import { CreateFindingSheet } from './CreateFindingSheet';

const FRAMEWORKS = '/v1/frameworks?includeScores=false';
const SOC_TASKS = '/v1/tasks?frameworkInstanceIds=frm_soc';
const ISO_TASKS = '/v1/tasks?frameworkInstanceIds=frm_iso';
const ADMIN_TASKS = '/v1/admin/organizations/org_2/tasks';

const list = (items: unknown[]) => ({ data: { data: items, count: items.length } });
const socTask = { id: 'tsk_soc', title: 'SOC task' };
const isoTask = { id: 'tsk_iso', title: 'ISO task' };
const unlinkedTask = { id: 'tsk_none', title: 'Unlinked task' };

let responses: Record<string, unknown>;

const option = (name: string) => screen.getByRole('option', { name });
const queryOption = (name: string) => screen.queryByRole('option', { name });
const requested = () => mockUseApiSWR.mock.calls.map(([endpoint]) => endpoint);

function renderSheet(props: Partial<React.ComponentProps<typeof CreateFindingSheet>> = {}) {
  return render(
    <CreateFindingSheet organizationId="org_1" open onOpenChange={vi.fn()} {...props} />,
  );
}

describe('CreateFindingSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setMockPermissions(AUDITOR_PERMISSIONS);
    mockPost.mockResolvedValue({ data: { id: 'fnd_1' } });
    responses = {
      [FRAMEWORKS]: list([
        { id: 'frm_soc', framework: { name: 'SOC 2' } },
        { id: 'frm_iso', framework: { name: 'ISO 27001' } },
      ]),
      [SOC_TASKS]: list([socTask]),
      [ISO_TASKS]: list([isoTask]),
      '/v1/tasks': list([socTask, isoTask, unlinkedTask]),
      [ADMIN_TASKS]: list([unlinkedTask]),
    };
    mockUseApiSWR.mockImplementation((endpoint: string | null) => ({
      data: endpoint ? responses[endpoint] : undefined,
    }));
  });

  it('lists only the selected framework tasks and follows framework changes', () => {
    renderSheet();
    expect(option('SOC task')).toBeInTheDocument();
    expect(queryOption('ISO task')).not.toBeInTheDocument();

    fireEvent.click(option('ISO 27001'));

    expect(option('ISO task')).toBeInTheDocument();
    expect(queryOption('SOC task')).not.toBeInTheDocument();
  });

  it.each([
    ['Policy', '/v1/policies', 'policies', { id: 'pol_1', name: 'SOC item' }],
    [
      'Document type',
      '/v1/evidence-forms',
      'document types',
      { type: 'access-request', title: 'SOC item' },
    ],
  ])('narrows the %s picker by framework too', (kind, endpoint, noun, item) => {
    const other = { id: 'other', type: 'meeting', name: 'Other item', title: 'Other item' };
    responses[`${endpoint}?frameworkInstanceIds=frm_soc`] = list([item]);
    responses[endpoint] = list([item, other]);
    renderSheet();

    fireEvent.click(option(kind));
    expect(option('SOC item')).toBeInTheDocument();
    expect(queryOption('Other item')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(`Show ${noun} from all frameworks`));
    expect(option('Other item')).toBeInTheDocument();
  });

  it('does not filter targets without framework links', () => {
    responses['/v1/vendors'] = list([{ id: 'vnd_1', name: 'Vendor item' }]);
    renderSheet();
    fireEvent.click(option('Vendor'));
    expect(option('Vendor item')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('leaves the shared document endpoint unfiltered on the platform admin surface', () => {
    responses['/v1/evidence-forms'] = list([{ type: 'meeting', title: 'Meeting Minutes' }]);
    renderSheet({ endpointOverrides: { task: ADMIN_TASKS } });
    fireEvent.click(option('Document type'));
    expect(option('Meeting Minutes')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('starts on the framework passed by the findings list filter', () => {
    renderSheet({ defaultType: 'iso27001' });
    expect(option('ISO task')).toBeInTheDocument();
    expect(queryOption('SOC task')).not.toBeInTheDocument();
  });

  it('can still reach tasks that are not linked to the framework', async () => {
    renderSheet();
    expect(queryOption('Unlinked task')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Show tasks from all frameworks'));
    fireEvent.click(option('Unlinked task'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Missing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Finding' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(
        '/v1/findings',
        expect.objectContaining({ taskId: 'tsk_none', type: 'soc2' }),
      ),
    );
  });

  it('keeps an unlinked selection visible after closing and reopening', () => {
    const props = { organizationId: 'org_1', onOpenChange: vi.fn() };
    const { rerender } = render(<CreateFindingSheet {...props} open />);
    fireEvent.click(screen.getByLabelText('Show tasks from all frameworks'));
    fireEvent.click(option('Unlinked task'));

    rerender(<CreateFindingSheet {...props} open={false} />);
    rerender(<CreateFindingSheet {...props} open />);

    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(
      screen.getAllByTestId('trigger').some((t) => t.textContent === 'Unlinked task'),
    ).toBe(true);
  });

  it.each([
    ['is corrected', 'iso27001' as const],
    ['stays the same', undefined],
  ])('shows a caller pre-selected target when the framework %s on open', (_label, defaultType) => {
    renderSheet({ defaultTarget: { kind: 'task', id: 'tsk_none' }, defaultType });
    expect(
      screen.getAllByTestId('trigger').some((t) => t.textContent === 'Unlinked task'),
    ).toBe(true);
  });

  it('narrows again when switching to another target kind', () => {
    renderSheet();
    fireEvent.click(screen.getByLabelText('Show tasks from all frameworks'));
    fireEvent.click(option('Policy'));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('does not submit a task picked under a previous framework', async () => {
    const { toast } = await import('sonner');
    renderSheet();
    fireEvent.click(option('SOC task'));
    fireEvent.click(option('ISO 27001'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Missing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Finding' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('waits for frameworks instead of requesting every task first', () => {
    delete responses[FRAMEWORKS];
    renderSheet();
    expect(requested()).not.toContain('/v1/tasks');
  });

  it('falls back to every task when frameworks cannot be read', () => {
    responses[FRAMEWORKS] = { error: 'Forbidden', status: 403 };
    renderSheet();
    expect(option('Unlinked task')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('leaves overridden (platform admin) endpoints unfiltered', () => {
    renderSheet({ endpointOverrides: { task: ADMIN_TASKS } });
    expect(option('Unlinked task')).toBeInTheDocument();
    expect(requested()).toContain(ADMIN_TASKS);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('disables submit without finding:create', () => {
    setMockPermissions(ADMIN_PERMISSIONS);
    renderSheet();
    expect(screen.getByRole('button', { name: 'Create Finding' })).toBeDisabled();
  });
});
