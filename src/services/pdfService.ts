/**
 * PDF Service
 * Manages a pool of worker threads and cached templates.
 * Enforces a configurable timeout per PDF generation.
 */
import path from 'path';
import { Worker } from 'worker_threads';
import { config } from '../config';
import { logger } from './logger';

// ── Worker pool ──────────────────────────────────────────────────────────────

interface PoolEntry {
  worker: Worker;
  busy: boolean;
}

const pool: PoolEntry[] = [];
let poolInitialized = false;

// Resolve the compiled worker path (dist at runtime, src during dev)
function workerPath(): string {
  const isDev = config.nodeEnv === 'development' || process.env.TS_NODE_DEV;
  if (isDev) {
    // ts-node-dev registers TypeScript – use the .ts source
    return path.resolve(__dirname, '../workers/pdfWorker.ts');
  }
  return path.resolve(__dirname, '../workers/pdfWorker.js');
}

function buildWorker(): Worker {
  const isDev = config.nodeEnv === 'development' || process.env.TS_NODE_DEV;
  return new Worker(workerPath(), {
    // Allow ts-node to handle TS files in dev
    execArgv: isDev ? ['-r', 'ts-node/register'] : [],
    workerData: null, // will be set per-job via a fresh worker
  });
}

export function initWorkerPool(): void {
  if (poolInitialized) return;
  // Worker threads are stateless per-job: we spin a fresh worker per call,
  // but limit max parallelism to pdf.workerThreads.
  poolInitialized = true;
  logger.info({ threads: config.pdf.workerThreads }, 'PDF worker pool ready');
}

// ── Semaphore ────────────────────────────────────────────────────────────────

let activeWorkers = 0;
const waitQueue: Array<() => void> = [];

function acquire(): Promise<void> {
  return new Promise((resolve) => {
    if (activeWorkers < config.pdf.workerThreads) {
      activeWorkers++;
      resolve();
    } else {
      waitQueue.push(() => {
        activeWorkers++;
        resolve();
      });
    }
  });
}

function release(): void {
  activeWorkers = Math.max(0, activeWorkers - 1);
  const next = waitQueue.shift();
  if (next) next();
}

// ── Public API ───────────────────────────────────────────────────────────────

export interface PdfInput {
  userId: string;
  documentId: string;
  batchId: string;
  type: 'CERFA' | 'CONVENTION';
  templateData?: Record<string, string>;
}

export interface PdfResult {
  buffer: Buffer;
  processingTimeMs: number;
}

/**
 * Generate a PDF in a worker thread.
 * Limits concurrency to `pdf.workerThreads` and enforces `pdf.timeoutMs`.
 */
export async function generatePdf(input: PdfInput): Promise<PdfResult> {
  await acquire();

  return new Promise((resolve, reject) => {
    let settled = false;

    const worker = new Worker(workerPath(), {
      execArgv: config.nodeEnv === 'development' ? ['-r', 'ts-node/register'] : [],
      workerData: {
        ...input,
        templateData: input.templateData ?? {},
      },
    });

    const timeoutHandle = setTimeout(() => {
      if (!settled) {
        settled = true;
        worker.terminate().catch(() => undefined);
        release();
        reject(new Error(`PDF generation timeout after ${config.pdf.timeoutMs}ms`));
      }
    }, config.pdf.timeoutMs);

    worker.once('message', (msg: { success: boolean; buffer?: Buffer; error?: string; processingTimeMs: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      worker.terminate().catch(() => undefined);
      release();

      if (msg.success && msg.buffer) {
        resolve({ buffer: msg.buffer, processingTimeMs: msg.processingTimeMs });
      } else {
        reject(new Error(msg.error ?? 'Unknown PDF generation error'));
      }
    });

    worker.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      release();
      reject(err);
    });

    worker.once('exit', (code) => {
      if (!settled && code !== 0) {
        settled = true;
        clearTimeout(timeoutHandle);
        release();
        reject(new Error(`Worker exited with code ${code}`));
      }
    });
  });
}
