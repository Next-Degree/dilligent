import {
  ADMIN_PERMISSIONS,
  AUDITOR_PERMISSIONS,
  EMPLOYEE_PERMISSIONS,
  mockHasPermission,
  setMockPermissions,
} from '@/test-utils/mocks/permissions';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRaw = vi.fn();
const mockToastError = vi.fn();

vi.mock('@/hooks/use-permissions', () => ({
  usePermissions: () => ({ permissions: {}, hasPermission: mockHasPermission }),
}));
vi.mock('@/lib/api-client', () => ({
  api: { raw: (...args: unknown[]) => mockRaw(...args) },
}));
vi.mock('sonner', () => ({
  toast: { error: (...args: unknown[]) => mockToastError(...args) },
}));

import { ExportCsvButton } from './ExportCsvButton';

function renderButton() {
  return render(
    <ExportCsvButton
      endpoint="/v1/risks/export.csv"
      resource="risk"
      filenamePrefix="risks"
      organizationId="org_1"
    />,
  );
}

describe('ExportCsvButton', () => {
  const createObjectURL = vi.fn(() => 'blob:csv');
  const revokeObjectURL = vi.fn();
  let clickSpy: ReturnType<typeof vi.spyOn>;
  let downloadedAs: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    downloadedAs = undefined;
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedAs = this.download;
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    clickSpy.mockRestore();
  });

  it('renders for an auditor with read-only access', () => {
    setMockPermissions(AUDITOR_PERMISSIONS);
    renderButton();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeInTheDocument();
  });

  it('renders for an admin', () => {
    setMockPermissions(ADMIN_PERMISSIONS);
    renderButton();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeInTheDocument();
  });

  it('renders nothing without read permission on the resource', () => {
    setMockPermissions(EMPLOYEE_PERMISSIONS);
    const { container } = renderButton();
    expect(container).toBeEmptyDOMElement();
  });

  it('hides the text label on phones and keeps an accessible name', () => {
    setMockPermissions(AUDITOR_PERMISSIONS);
    renderButton();
    expect(screen.getByText('Export CSV')).toHaveClass('hidden', 'sm:inline');
  });

  it('downloads the CSV returned by the API', async () => {
    setMockPermissions(AUDITOR_PERMISSIONS);
    mockRaw.mockResolvedValue({
      ok: true,
      status: 200,
      blob: () => Promise.resolve(new Blob(['"ID"'], { type: 'text/csv' })),
    });
    renderButton();

    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));

    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:csv'));
    expect(mockRaw).toHaveBeenCalledWith('/v1/risks/export.csv', {
      method: 'GET',
      organizationId: 'org_1',
    });
    expect(downloadedAs).toMatch(/^risks-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('names the file with the UTC date, like the API, near local midnight', async () => {
    const originalTz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    vi.useFakeTimers({ toFake: ['Date'] });
    // 6pm on Dec 30 in Los Angeles is already Dec 31 in UTC.
    vi.setSystemTime(new Date('2026-12-31T02:00:00Z'));
    try {
      setMockPermissions(AUDITOR_PERMISSIONS);
      mockRaw.mockResolvedValue({
        ok: true,
        status: 200,
        blob: () => Promise.resolve(new Blob(['"ID"'], { type: 'text/csv' })),
      });
      renderButton();

      fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));

      await waitFor(() => expect(downloadedAs).toBe('risks-2026-12-31.csv'));
    } finally {
      vi.useRealTimers();
      process.env.TZ = originalTz;
    }
  });

  it('shows an error toast and downloads nothing when the API fails', async () => {
    setMockPermissions(AUDITOR_PERMISSIONS);
    mockRaw.mockResolvedValue({ ok: false, status: 403, blob: vi.fn() });
    renderButton();

    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith('CSV export failed. Please try again.'),
    );
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(downloadedAs).toBeUndefined();
  });
});
