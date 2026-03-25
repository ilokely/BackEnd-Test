import { Schema, model, Document } from 'mongoose';

export type DocumentStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type DocumentType = 'CERFA' | 'CONVENTION';

export interface IDocument extends Document {
  documentId: string;
  batchId: string;
  userId: string;
  type: DocumentType;
  status: DocumentStatus;
  gridFsFileId?: string;
  attempts: number;
  error?: string;
  generatedAt?: Date;
  processingTimeMs?: number;
  createdAt: Date;
  updatedAt: Date;
}

const documentSchema = new Schema<IDocument>(
  {
    documentId: { type: String, required: true, unique: true, index: true },
    batchId:    { type: String, required: true, index: true },
    userId:     { type: String, required: true },
    type: {
      type: String,
      enum: ['CERFA', 'CONVENTION'],
      default: 'CERFA',
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
      index: true,
    },
    gridFsFileId:    { type: String },
    attempts:        { type: Number, default: 0 },
    error:           { type: String },
    generatedAt:     { type: Date },
    processingTimeMs:{ type: Number },
  },
  { timestamps: true }
);

// Compound index for batch queries
documentSchema.index({ batchId: 1, status: 1 });

export const DocumentModel = model<IDocument>('Document', documentSchema);
