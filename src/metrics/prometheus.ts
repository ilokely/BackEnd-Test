import { Registry, Counter, Histogram, Gauge, collectDefaultMetrics } from 'prom-client';

export const registry = new Registry();

// Collect default Node.js metrics (CPU, memory, event loop, etc.)
collectDefaultMetrics({ register: registry });

// ── Counters ────────────────────────────────────────────────────────────────

export const documentsGeneratedTotal = new Counter({
  name: 'documents_generated_total',
  help: 'Total number of documents generated',
  labelNames: ['status', 'type'] as const,
  registers: [registry],
});

export const documentsFailedTotal = new Counter({
  name: 'documents_failed_total',
  help: 'Total number of failed document generations',
  labelNames: ['reason'] as const,
  registers: [registry],
});

export const batchCreatedTotal = new Counter({
  name: 'batch_created_total',
  help: 'Total number of batches created',
  registers: [registry],
});

// ── Histograms ───────────────────────────────────────────────────────────────

export const batchProcessingDuration = new Histogram({
  name: 'batch_processing_duration_seconds',
  help: 'Duration of batch processing in seconds',
  labelNames: ['status'] as const,
  buckets: [5, 10, 30, 60, 120, 300, 600],
  registers: [registry],
});

export const documentGenerationDuration = new Histogram({
  name: 'document_generation_duration_seconds',
  help: 'Duration of individual document generation in seconds',
  labelNames: ['type'] as const,
  buckets: [0.1, 0.25, 0.5, 1, 2, 5],
  registers: [registry],
});

export const httpRequestDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [registry],
});

// ── Gauges ───────────────────────────────────────────────────────────────────

export const queueSize = new Gauge({
  name: 'queue_size',
  help: 'Current number of jobs in the Bull queue',
  labelNames: ['state'] as const,
  registers: [registry],
});

export const activeBatches = new Gauge({
  name: 'active_batches',
  help: 'Number of batches currently processing',
  registers: [registry],
});

export const circuitBreakerState = new Gauge({
  name: 'circuit_breaker_state',
  help: 'Circuit breaker state: 0=closed, 1=open, 0.5=half-open',
  labelNames: ['name'] as const,
  registers: [registry],
});
