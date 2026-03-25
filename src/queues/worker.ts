/**
 * Queue Worker
 * Can run as a separate process (node dist/queues/worker.js)
 * or be imported by the main process.
 */
import '../config'; // ensure env is loaded
import mongoose from 'mongoose';
import { config } from '../config';
import { logger } from '../services/logger';
import { getDocumentQueue, DocumentJobData } from './documentQueue';
import { DocumentModel } from '../models/Document';
import { Batch } from '../models/Batch';
import { generatePdf, initWorkerPool } from '../services/pdfService';
import { uploadPdf } from '../services/gridfs';
import { notifyDocuSign } from '../services/circuitBreaker';
import {
  documentsGeneratedTotal,
  documentsFailedTotal,
  documentGenerationDuration,
  batchProcessingDuration,
  activeBatches,
} from '../metrics/prometheus';

// ── MongoDB connection ────────────────────────────────────────────────────────

async function connectDb() {
  await mongoose.connect(config.mongodb.uri, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  });
  logger.info('Worker: MongoDB connected');
}

// ── Job processor ─────────────────────────────────────────────────────────────

async function processDocument(job: { data: DocumentJobData; attemptsMade?: number }): Promise<void> {
  const { documentId, batchId, userId, type } = job.data;
  const log = logger.child({ documentId, batchId, userId, attempt: (job.attemptsMade ?? 0) + 1 });

  log.info('Processing document job');

  // Mark document as processing
  await DocumentModel.updateOne(
    { documentId },
    { $set: { status: 'processing' }, $inc: { attempts: 1 } }
  );

  const timer = documentGenerationDuration.startTimer({ type });

  try {
    // ① Generate PDF in worker thread
    const { buffer, processingTimeMs } = await generatePdf({
      documentId,
      batchId,
      userId,
      type,
      templateData: buildTemplateData(userId),
    });

    const durationSec = timer();

    // ② Stream to GridFS (no full buffer in main thread memory after this)
    const gridFsFileId = await uploadPdf(documentId, buffer, { batchId, userId, type });

    // ③ Notify DocuSign (with circuit breaker)
    await notifyDocuSign(documentId);

    // ④ Mark document completed
    await DocumentModel.updateOne(
      { documentId },
      {
        $set: {
          status: 'completed',
          gridFsFileId,
          generatedAt: new Date(),
          processingTimeMs,
        },
      }
    );

    // ⑤ Increment batch counter
    const updated = await Batch.findOneAndUpdate(
      { batchId },
      { $inc: { processedDocuments: 1 } },
      { new: true }
    );

    // ⑥ If batch is done, mark completed
    if (updated && updated.processedDocuments + updated.failedDocuments >= updated.totalDocuments) {
      const batchStatus = updated.failedDocuments > 0 ? 'completed' : 'completed';
      const batchDuration = (Date.now() - updated.startedAt!.getTime()) / 1000;

      await Batch.updateOne(
        { batchId },
        { $set: { status: batchStatus, completedAt: new Date() } }
      );

      batchProcessingDuration.observe({ status: batchStatus }, batchDuration);
      activeBatches.dec();
      log.info({ batchStatus, batchDuration }, 'Batch completed');
    }

    documentsGeneratedTotal.inc({ status: 'success', type });
    log.info({ processingTimeMs, durationSec }, 'Document generated successfully');
  } catch (err) {
    timer();
    const errMsg = err instanceof Error ? err.message : String(err);
    log.error({ err }, 'Document generation failed');

    await DocumentModel.updateOne(
      { documentId },
      { $set: { status: 'failed', error: errMsg } }
    );

    await Batch.findOneAndUpdate(
      { batchId },
      { $inc: { failedDocuments: 1 } },
      { new: true }
    ).then(async (updated) => {
      if (updated && updated.processedDocuments + updated.failedDocuments >= updated.totalDocuments) {
        await Batch.updateOne({ batchId }, { $set: { status: 'completed', completedAt: new Date() } });
        activeBatches.dec();
      }
    });

    documentsFailedTotal.inc({ reason: 'generation_error' });
    throw err; // re-throw so Bull can retry
  }
}

/** Build fake template data from userId for demonstration */
function buildTemplateData(userId: string): Record<string, string> {
  return {
    nom:           `User-${userId.slice(0, 4).toUpperCase()}`,
    prenom:        'Prénom',
    dateNaissance: '01/01/1990',
    nss:           '1 90 01 75 001 001 42',
    formation:     'Développement Web Full Stack',
    organisme:     'EcoleCode Formation',
    dureeH:        '35',
    dateDebut:     '01/03/2025',
    dateFin:       '30/06/2025',
    cout:          '3 500,00',
    opco:          'OPCO 2i',
    priseEnCharge: '100%',
    cpf:           'Non',
    rac:           '0,00 €',
  };
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────

export async function startWorker(): Promise<void> {
  await connectDb();
  initWorkerPool();

  const queue = getDocumentQueue();

  // Bull queue
  if ('process' in queue && typeof queue.process === 'function') {
    (queue as import('bull').Queue<DocumentJobData>).process(
      config.bull.concurrency,
      async (job) => processDocument(job)
    );

    queue.on('stalled', (job) => {
      logger.warn({ jobId: job.id }, 'Job stalled');
    });

    logger.info({ concurrency: config.bull.concurrency }, 'Bull worker started');
  } else {
    // In-memory fallback
    (queue as { process: (c: number, fn: (j: { data: DocumentJobData }) => Promise<void>) => void })
      .process(config.bull.concurrency, processDocument);
    logger.info('In-memory worker started');
  }
}

// ── Graceful shutdown ─────────────────────────────────────────────────────────

async function shutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown initiated');

  const queue = getDocumentQueue();
  if ('close' in queue) {
    await (queue as { close: () => Promise<void> }).close();
    logger.info('Queue closed – waiting for active jobs to finish');
  }

  await mongoose.disconnect();
  logger.info('MongoDB disconnected – worker shut down cleanly');
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

// Run if executed directly
if (require.main === module) {
  startWorker().catch((err) => {
    logger.error({ err }, 'Worker failed to start');
    process.exit(1);
  });
}
