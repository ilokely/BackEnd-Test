/**
 * Circuit Breaker – wraps calls to external services (DocuSign simulated).
 * Uses opossum: states are CLOSED → OPEN → HALF_OPEN → CLOSED.
 */
import CircuitBreaker from 'opossum';
import { config } from '../config';
import { logger } from './logger';
import { circuitBreakerState } from '../metrics/prometheus';

// ── Simulated DocuSign call ──────────────────────────────────────────────────

async function callDocuSign(documentId: string): Promise<{ envelopeId: string }> {
  // Simulate network latency (50–200ms)
  await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));

  // Simulate 5% failure rate
  if (Math.random() < 0.05) {
    throw new Error('DocuSign API unavailable');
  }

  return { envelopeId: `ENV-${documentId.slice(0, 8).toUpperCase()}` };
}

// ── Circuit Breaker instance ─────────────────────────────────────────────────

const breakerOptions: CircuitBreaker.Options = {
  timeout: config.circuitBreaker.timeout,
  resetTimeout: config.circuitBreaker.resetTimeout,
  errorThresholdPercentage: config.circuitBreaker.errorThresholdPercentage,
  volumeThreshold: 5,
  name: 'docusign',
};

export const docuSignBreaker = new CircuitBreaker(callDocuSign, breakerOptions);

// ── Fallback ─────────────────────────────────────────────────────────────────

docuSignBreaker.fallback((documentId: string) => {
  logger.warn({ documentId }, 'DocuSign circuit open – using fallback (no envelope)');
  return { envelopeId: null, fallback: true };
});

// ── Events → logs + metrics ──────────────────────────────────────────────────

const stateMap: Record<string, number> = { close: 0, open: 1, halfOpen: 0.5 };

function updateMetric(state: 'close' | 'open' | 'halfOpen') {
  circuitBreakerState.set({ name: 'docusign' }, stateMap[state] ?? 0);
}

docuSignBreaker.on('open',     () => { logger.error('DocuSign circuit OPENED');     updateMetric('open');     });
docuSignBreaker.on('halfOpen', () => { logger.warn('DocuSign circuit HALF-OPEN');   updateMetric('halfOpen'); });
docuSignBreaker.on('close',    () => { logger.info('DocuSign circuit CLOSED');      updateMetric('close');    });
docuSignBreaker.on('fallback', () => { /* already logged above */ });

// Initialise metric
updateMetric('close');

// ── Public wrapper ───────────────────────────────────────────────────────────

export async function notifyDocuSign(
  documentId: string
): Promise<{ envelopeId: string | null; fallback?: boolean }> {
  return docuSignBreaker.fire(documentId) as Promise<{ envelopeId: string | null; fallback?: boolean }>;
}
