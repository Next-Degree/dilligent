'use client';

import { usePermissions } from '@/hooks/use-permissions';
import { api } from '@/lib/api-client';
import { Button } from '@trycompai/design-system';
import { Download } from '@trycompai/design-system/icons';
import { useState } from 'react';
import { toast } from 'sonner';

interface ExportCsvButtonProps {
  /** API path of the CSV endpoint, e.g. `/v1/risks/export.csv`. */
  endpoint: string;
  /** Permission resource that gates the export; the button needs `<resource>:read`. */
  resource: 'risk' | 'vendor';
  /** Downloaded file is named `<filenamePrefix>-YYYY-MM-DD.csv`. */
  filenamePrefix: string;
  organizationId: string;
}

function localIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function downloadBlob({ blob, filename }: { blob: Blob; filename: string }) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Revoke on the next tick: some browsers cancel the download otherwise.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ExportCsvButton({
  endpoint,
  resource,
  filenamePrefix,
  organizationId,
}: ExportCsvButtonProps) {
  const { hasPermission } = usePermissions();
  const [isExporting, setIsExporting] = useState(false);

  if (!hasPermission(resource, 'read')) return null;

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const response = await api.raw(endpoint, { method: 'GET', organizationId });
      if (!response.ok) {
        throw new Error(`Export failed with status ${response.status}`);
      }
      downloadBlob({
        blob: await response.blob(),
        filename: `${filenamePrefix}-${localIsoDate(new Date())}.csv`,
      });
    } catch (error) {
      console.error('CSV export failed:', error);
      toast.error('CSV export failed. Please try again.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Button
      variant="outline"
      iconLeft={<Download />}
      loading={isExporting}
      onClick={handleExport}
      aria-label="Export CSV"
    >
      {/* Icon-only on phones so the header actions fit at 375px. */}
      <span className="hidden sm:inline">Export CSV</span>
    </Button>
  );
}
