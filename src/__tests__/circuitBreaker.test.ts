import { docuSignBreaker, notifyDocuSign } from '../services/circuitBreaker';

describe('Circuit Breaker – DocuSign', () => {
  beforeEach(() => {
    // Reset circuit breaker state
    docuSignBreaker.close();
  });

  it('returns an envelopeId or fallback object', async () => {
    const result = await notifyDocuSign('doc-test-001');
    // Either real success or fallback
    expect(result).toHaveProperty('envelopeId');
  });

  it('fallback is triggered when circuit is forced open', async () => {
    docuSignBreaker.open();
    const result = await notifyDocuSign('doc-test-002');
    // Fallback sets envelopeId to null
    expect(result.envelopeId).toBeNull();
  });
});
