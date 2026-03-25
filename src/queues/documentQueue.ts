/**
 * Document Queue
 * Uses Bull + Redis. Falls back to an in-memory EventEmitter queue when
 * Redis is unavailable, so the service degrades gracefully.
 */
import Bull from 'bull';
import EventEmitter from 'events';
import { config } from '../config';
import { logger } from '../services/logger';
import { queueSize } from '../metrics/prometheus';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface DocumentJobData {
  documentId: string;
  batchId: string;
  userId: string;
  type: 'CERFA' | 'CONVENTION';
}

// ── In-memory fallback queue ──────────────────────────────────────────────────

class InMemoryQueue extends EventEmitter {
  private jobs: Array<{ data: DocumentJobData; opts: Bull.JobOptions }> = [];
  private processor?: (job: { data: DocumentJobData }) => Promise<void>;
  private processing = false;
  readonly name = 'in-memory-fallback';

  addBulk(items: Array<{ name: string; data: DocumentJobData; opts: Bull.JobOptions }>) {
    this.jobs.push(...items.map((i) => ({ data: i.data, opts: i.opts })));
    queueSize.set({ state: 'waiting' }, this.jobs.length);
    if (this.processor && !this.processing) this.drain();
    return Promise.resolve([]);
  }

  process(_concurrency: number, fn: (job: { data: DocumentJobData }) => Promise<void>) {
    this.processor = fn;
    if (this.jobs.length) this.drain();
  }

  private async drain() {
    this.processing = true;
    const concurrency = config.bull.concurrency;
    const active: Promise<void>[] = [];

    const runNext = async () => {
      while (this.jobs.length > 0 && active.length < concurrency) {
        const job = this.jobs.shift()!;
        queueSize.set({ state: 'waiting' }, this.jobs.length);
        const p = this.processor!({ data: job.data }).catch((err) =>
          logger.error({ err }, 'In-memory job error')
        );
        active.push(p);
        p.finally(() => {
          active.splice(active.indexOf(p), 1);
          runNext();
        });
      }
    };

    await runNext();
    this.processing = false;
  }

  // Bull-compatible stubs
  on(event: string, listener: (...args: unknown[]) => void) { return super.on(event, listener); }
  getWaitingCount() { return Promise.resolve(this.jobs.length); }
  getActiveCount()  { return Promise.resolve(0); }
  close()           { return Promise.resolve(); }
}

// ── Singleton ─────────────────────────────────────────────────────────────────

let queue: Bull.Queue<DocumentJobData> | InMemoryQueue | null = null;
let usingFallback = false;

export function getDocumentQueue(): Bull.Queue<DocumentJobData> | InMemoryQueue {
  if (queue) return queue;

  try {
    const bullQueue = new Bull<DocumentJobData>('document-generation', {
      redis: {
        host: config.redis.host,
        port: config.redis.port,
        password: config.redis.password,
        maxRetriesPerRequest: 3,
        connectTimeout: 5000,
        lazyConnect: true,
      },
      defaultJobOptions: {
        attempts: config.bull.attempts,
        backoff: { type: 'exponential', delay: config.bull.backoffDelay },
        removeOnComplete: true,
        removeOnFail: false,
      },
    });

    bullQueue.on('error', (err) => {
      logger.error({ err }, 'Bull queue error');
    });

    // Periodically update queue size metric
    setInterval(async () => {
      try {
        const [waiting, active, failed] = await Promise.all([
          bullQueue.getWaitingCount(),
          bullQueue.getActiveCount(),
          bullQueue.getFailedCount(),
        ]);
        queueSize.set({ state: 'waiting' }, waiting);
        queueSize.set({ state: 'active' }, active);
        queueSize.set({ state: 'failed' }, failed);
      } catch (_) { /* ignore */ }
    }, 5000);

    queue = bullQueue;
    logger.info({ host: config.redis.host, port: config.redis.port }, 'Bull queue initialised');
  } catch (err) {
    logger.warn({ err }, 'Redis unavailable – falling back to in-memory queue');
    queue = new InMemoryQueue();
    usingFallback = true;
  }

  return queue;
}

export function isUsingFallback(): boolean {
  return usingFallback;
}
