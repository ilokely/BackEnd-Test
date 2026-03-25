import { Schema, model, Document } from 'mongoose';

export type BatchStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface IBatch extends Document {
  batchId: string;
  status: BatchStatus;
  userIds: string[];
  totalDocuments: number;
  processedDocuments: number;
  failedDocuments: number;
  documentIds: string[];
  startedAt?: Date;
  completedAt?: Date;
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}

const batchSchema = new Schema<IBatch>(
  {
    batchId: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
      index: true,
    },
    userIds: { type: [String], required: true },
    totalDocuments: { type: Number, required: true },
    processedDocuments: { type: Number, default: 0 },
    failedDocuments: { type: Number, default: 0 },
    documentIds: { type: [String], default: [] },
    startedAt: { type: Date },
    completedAt: { type: Date },
    error: { type: String },
  },
  { timestamps: true }
);

export const Batch = model<IBatch>('Batch', batchSchema);
