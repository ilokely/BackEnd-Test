import { DocumentModel, IDocument } from '../models/Document';

export interface DocumentInfo {
  documentId: string;
  batchId: string;
  userId: string;
  type: string;
  status: string;
  generatedAt?: Date;
  processingTimeMs?: number;
  error?: string;
}

export async function getDocumentById(documentId: string): Promise<IDocument | null> {
  return DocumentModel.findOne({ documentId }).lean() as Promise<IDocument | null>;
}

export async function getDocumentsByBatch(batchId: string): Promise<DocumentInfo[]> {
  const docs = await DocumentModel.find({ batchId }, {
    documentId: 1, batchId: 1, userId: 1, type: 1,
    status: 1, generatedAt: 1, processingTimeMs: 1, error: 1,
  }).lean();

  return docs as DocumentInfo[];
}
