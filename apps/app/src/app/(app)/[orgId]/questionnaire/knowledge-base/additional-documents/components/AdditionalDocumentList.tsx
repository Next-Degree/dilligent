import { Button, Spinner } from '@trycompai/design-system';
import {
  ChevronLeft,
  ChevronRight,
  Document,
  Download,
  TrashCan,
} from '@trycompai/design-system/icons';
import { format } from 'date-fns';
import type { KBDocument } from '../../../components/types';

export const ACCEPTED_FILE_TYPES = {
  'application/pdf': ['.pdf'],
  'application/msword': ['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-excel': ['.xls'],
  'text/csv': ['.csv'],
  'text/plain': ['.txt'],
  'text/markdown': ['.md'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'image/svg+xml': ['.svg'],
};

export function DocumentListInfo() {
  return (
    <div className="mb-6 space-y-2">
      <p className="text-sm text-foreground/80 leading-relaxed">
        Upload documents or images to enhance your knowledge base.
      </p>
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          Supported Formats
        </p>
        <p className="text-xs text-muted-foreground/90 leading-relaxed">
          PDF, Word (.doc, .docx), Excel (.xlsx, .xls), CSV, text files (.txt, .md), and images
          (PNG, JPG, GIF, WebP, SVG)
        </p>
      </div>
    </div>
  );
}

export function DocumentList({
  paginatedItems,
  downloadingIds,
  deletingId,
  isDocumentProcessing,
  isDocumentDeletingVectors,
  onDownload,
  onDeleteClick,
  canDelete,
}: {
  paginatedItems: KBDocument[];
  downloadingIds: Set<string>;
  deletingId: string | null;
  isDocumentProcessing: (id: string) => boolean | undefined;
  isDocumentDeletingVectors: (id: string) => boolean | undefined;
  onDownload: (id: string, name: string, e?: React.MouseEvent) => void;
  onDeleteClick: (id: string, name: string, e: React.MouseEvent) => void;
  canDelete: boolean;
}) {
  return (
    <div className="mb-4 flex flex-col gap-2">
      {paginatedItems.map((doc) => {
        const isDownloading = downloadingIds.has(doc.id);
        const isItemDeleting = deletingId === doc.id;
        const isProcessingDoc = isDocumentProcessing(doc.id);
        const isDeletingVector = isDocumentDeletingVectors(doc.id);
        const formattedDate = format(new Date(doc.createdAt), 'MMM dd, yyyy');

        return (
          <div
            key={doc.id}
            className={`group flex flex-col gap-2 rounded-md border border-border bg-background p-3 transition-colors hover:bg-muted/50 hover:border-primary/50 ${
              isDownloading || isItemDeleting ? 'opacity-50' : ''
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                onClick={() => !isDownloading && !isItemDeleting && onDownload(doc.id, doc.name)}
                className="flex flex-1 cursor-pointer items-center gap-3 min-w-0"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <Document className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-semibold text-foreground truncate">{doc.name}</h4>
                    <Download className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    <span>{formattedDate}</span>
                  </div>
                </div>
              </div>
              {isProcessingDoc || isDeletingVector ? (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center">
                  <Spinner />
                </div>
              ) : canDelete ? (
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={`Delete ${doc.name}`}
                  onClick={(e) => onDeleteClick(doc.id, doc.name, e)}
                  disabled={isItemDeleting || isDownloading}
                >
                  <TrashCan className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PaginationControls({
  currentPage,
  totalPages,
  onPageChange,
}: {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <div className="mt-4 flex items-center justify-end">
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Previous page"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-medium min-w-[80px] text-center">
          {currentPage} of {totalPages}
        </span>
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Next page"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
