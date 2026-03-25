import { v4 as uuidv4 } from 'uuid';
import { Batch, IBatch } from '../models/Batch';
import { DocumentModel } from '../models/Document';
import { getDocumentQueue } from '../queues/documentQueue';
import {
  batchCreatedTotal,
  activeBatches,
} from '../metrics/prometheus';
import { logger } from './logger';

export interface BatchSummary {
  batchId: string;
  status: IBatch['status'];
  totalDocuments: number;
  processedDocuments: number;
  failedDocuments: number;
  documentIds: string[];
  startedAt?: Date;
  completedAt?: Date;
}

/**
 * Create a batch of 1000 documents:
 * 1. Persist the batch + individual document records.
 * 2. Enqueue one Bull job per document.
 */
export async function createBatch(userIds: string[]): Promise<string> {
  const batchId = uuidv4();
  const log = logger.child({ batchId });

  // Pre-generate all documentIds so we can link them immediately
  const documentIds = userIds.map(() => uuidv4());

  // Persist batch
  await Batch.create({
    batchId,
    status: 'pending',
    userIds,
    totalDocuments: userIds.length,
    documentIds,
  });

  // Bulk-insert document records (faster than N individual saves)
  const docs = userIds.map((userId, i) => ({
    documentId: documentIds[i],
    batchId,
    userId,
    type: i % 2 === 0 ? 'CERFA' : 'CONVENTION',
    status: 'pending',
  }));

  await DocumentModel.insertMany(docs, { ordered: false });

  log.info({ count: userIds.length }, 'Batch created – enqueuing jobs');

  // Enqueue all jobs
  const queue = getDocumentQueue();
  const jobs = docs.map((d) => ({
    name: 'generate-document',
    data: {
      documentId: d.documentId,
      batchId,
      userId: d.userId,
      type: d.type,
    },
    opts: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: true,
      removeOnFail: false,
    },
  }));

  await queue.addBulk(jobs);

  // Update batch → processing
  await Batch.updateOne({ batchId }, { $set: { status: 'processing', startedAt: new Date() } });

  batchCreatedTotal.inc();
  activeBatches.inc();

  log.info('Batch enqueued successfully');
  return batchId;
}

/**
 * Return the current status + document list for a batch.
 */
export async function getBatchStatus(batchId: string): Promise<BatchSummary | null> {
  const batch = await Batch.findOne({ batchId }).lean();
  if (!batch) return null;

  return {
    batchId: batch.batchId,
    status: batch.status,
    totalDocuments: batch.totalDocuments,
    processedDocuments: batch.processedDocuments,
    failedDocuments: batch.failedDocuments,
    documentIds: batch.documentIds,
    startedAt: batch.startedAt,
    completedAt: batch.completedAt,
  };
}
