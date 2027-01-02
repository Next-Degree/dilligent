'use client';

import { FileUploader } from '@/components/file-uploader';
import { usePermissions } from '@/hooks/use-permissions';
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger, Card,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@trycompai/design-system';
import { Upload } from '@trycompai/design-system/icons';
import { ACCEPTED_FILE_TYPES, DocumentList, DocumentListInfo, PaginationControls } from './AdditionalDocumentList';
import { useState, useRef, useCallback } from 'react';
import { toast } from 'sonner';
import { usePagination } from '../../hooks/usePagination';
import { useDocumentProcessing } from '../hooks/useDocumentProcessing';
import { useKnowledgeBaseDocs } from '../../../hooks/useKnowledgeBaseDocs';
import type { KBDocument } from '../../../components/types';

interface ActiveRun {
  runId: string;
  token: string;
  documentIds: string[];
}

interface AdditionalDocumentsSectionProps {
  organizationId: string;
  documents: KBDocument[];
}

export function AdditionalDocumentsSection({
  organizationId,
  documents: initialDocuments,
}: AdditionalDocumentsSectionProps) {
  const { hasPermission } = usePermissions();
  const canManageQuestionnaire = hasPermission('questionnaire', 'create');
  const sectionRef = useRef<HTMLDivElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [documentToDelete, setDocumentToDelete] = useState<{ id: string; name: string } | null>(null);
  const [activeProcessingRun, setActiveProcessingRun] = useState<ActiveRun | null>(null);
  const [activeDeletionRun, setActiveDeletionRun] = useState<ActiveRun | null>(null);

  const {
    documents,
    uploadDocument,
    processDocuments,
    deleteDocument,
    downloadDocument,
    revalidate,
  } = useKnowledgeBaseDocs({ organizationId, fallbackData: initialDocuments });

  const handleProcessingComplete = useCallback(() => {
    setActiveProcessingRun(null);
    void revalidate();
    toast.success('Document processing completed');
  }, [revalidate]);

  const handleDeletionComplete = useCallback(() => {
    setActiveDeletionRun(null);
  }, []);

  const { isProcessing, isDeleting } = useDocumentProcessing({
    processingRunId: activeProcessingRun?.runId || null,
    processingToken: activeProcessingRun?.token || null,
    deletionRunId: activeDeletionRun?.runId || null,
    deletionToken: activeDeletionRun?.token || null,
    onProcessingComplete: handleProcessingComplete,
    onDeletionComplete: handleDeletionComplete,
  });

  const { currentPage, totalPages, paginatedItems, handlePageChange } = usePagination<KBDocument>({
    items: documents,
    itemsPerPage: 10,
  });

  const handleAccordionChange = (value: unknown[]) => {
    if (value.includes('additional-documents') && sectionRef.current) {
      setTimeout(() => {
        sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  };

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const result = reader.result as string;
        const base64 = result.split(',')[1];
        resolve(base64);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const handleFileUpload = async (files: File[]) => {
    setIsUploading(true);
    const newProgress: Record<string, number> = {};

    try {
      files.forEach((file) => { newProgress[file.name] = 0; });
      setUploadProgress(newProgress);

      const uploadedDocumentIds: string[] = [];

      for (const file of files) {
        try {
          const fileData = await fileToBase64(file);
          newProgress[file.name] = 50;
          setUploadProgress({ ...newProgress });

          const result = await uploadDocument(file.name, file.type, fileData);
          uploadedDocumentIds.push(result.id);
          newProgress[file.name] = 100;
          setUploadProgress({ ...newProgress });
          toast.success(`Successfully uploaded ${file.name}`);
        } catch (error) {
          console.error('Knowledge base document upload failed', error);
          toast.error(`Failed to upload ${file.name}: ${error instanceof Error ? error.message : 'Unknown error'}`);
          delete newProgress[file.name];
          setUploadProgress({ ...newProgress });
        }
      }

      if (uploadedDocumentIds.length > 0) {
        try {
          const processResult = await processDocuments(uploadedDocumentIds);
          if (processResult.success && processResult.runId && processResult.publicAccessToken) {
            setActiveProcessingRun({
              runId: processResult.runId,
              token: processResult.publicAccessToken,
              documentIds: uploadedDocumentIds,
            });
            toast.success(processResult.message || 'Processing documents...');
          }
        } catch (error) {
          console.error('Failed to trigger document processing:', error);
        }
      }

      await revalidate();
    } catch (error) {
      console.error('Error during file upload:', error);
      toast.error('An error occurred during file upload');
    } finally {
      setIsUploading(false);
      setUploadProgress({});
    }
  };

  const handleDownload = async (documentId: string, fileName: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (downloadingIds.has(documentId)) return;

    setDownloadingIds((prev) => new Set(prev).add(documentId));
    try {
      const result = await downloadDocument(documentId);
      const link = document.createElement('a');
      link.href = result.signedUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Downloading ${fileName}...`);
    } catch (error) {
      console.error('Error downloading file:', error);
      toast.error(error instanceof Error ? error.message : 'An error occurred while downloading the file');
    } finally {
      setDownloadingIds((prev) => {
        const newSet = new Set(prev);
        newSet.delete(documentId);
        return newSet;
      });
    }
  };

  const handleDeleteClick = (documentId: string, fileName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDocumentToDelete({ id: documentId, name: fileName });
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!documentToDelete) return;
    setDeletingId(documentToDelete.id);
    setIsDeleteDialogOpen(false);

    try {
      const result = await deleteDocument(documentToDelete.id);
      if (result.vectorDeletionRunId && result.publicAccessToken) {
        setActiveDeletionRun({
          runId: result.vectorDeletionRunId,
          token: result.publicAccessToken,
          documentIds: [documentToDelete.id],
        });
      }
      toast.success(`Successfully deleted ${documentToDelete.name}`);
    } catch (error) {
      console.error('Error deleting document:', error);
      toast.error(error instanceof Error ? error.message : 'An error occurred while deleting the document');
    } finally {
      setDeletingId(null);
      setDocumentToDelete(null);
    }
  };

  const isDocumentProcessing = (docId: string) => {
    return activeProcessingRun?.documentIds.includes(docId) && isProcessing;
  };

  const isDocumentDeletingVectors = (docId: string) => {
    return activeDeletionRun?.documentIds.includes(docId) && isDeleting;
  };

  return (
    <>
      <Card ref={sectionRef} id="additional-documents">
        <Accordion onValueChange={handleAccordionChange}>
          <AccordionItem value="additional-documents">
            <AccordionTrigger>
              <div className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-muted-foreground" />
                <span className="text-base font-semibold">Additional Documents</span>
                <span className="text-sm text-muted-foreground">({documents.length})</span>
              </div>
            </AccordionTrigger>
            <AccordionContent>
              <DocumentListInfo />
              {documents.length > 0 && (
                <DocumentList
                  paginatedItems={paginatedItems}
                  downloadingIds={downloadingIds}
                  deletingId={deletingId}
                  isDocumentProcessing={isDocumentProcessing}
                  isDocumentDeletingVectors={isDocumentDeletingVectors}
                  onDownload={handleDownload}
                  onDeleteClick={handleDeleteClick}
                  canDelete={canManageQuestionnaire}
                />
              )}
              {canManageQuestionnaire && (
                <FileUploader
                  onUpload={handleFileUpload}
                  multiple={true}
                  maxFileCount={10}
                  accept={ACCEPTED_FILE_TYPES}
                  maxSize={100 * 1024 * 1024}
                  disabled={isUploading}
                  progresses={uploadProgress}
                />
              )}
              {totalPages > 1 && (
                <PaginationControls
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={handlePageChange}
                />
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </Card>

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Document</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &quot;{documentToDelete?.name}&quot;? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!deletingId}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={!!deletingId}
              variant="destructive"
            >
              {deletingId ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
