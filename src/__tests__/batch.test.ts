import { createApp } from '../app';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// ── Mocks ─────────────────────────────────────────────────────────────────────

jest.mock('../queues/documentQueue', () => ({
  getDocumentQueue: () => ({
    addBulk: jest.fn().mockResolvedValue([]),
    process: jest.fn(),
    on: jest.fn(),
    getWaitingCount: jest.fn().mockResolvedValue(0),
    getActiveCount:  jest.fn().mockResolvedValue(0),
    getFailedCount:  jest.fn().mockResolvedValue(0),
    close: jest.fn().mockResolvedValue(undefined),
  }),
  isUsingFallback: () => false,
}));

jest.mock('../services/pdfService', () => ({
  generatePdf:    jest.fn().mockResolvedValue({ buffer: Buffer.from('%PDF-1.4 test'), processingTimeMs: 50 }),
  initWorkerPool: jest.fn(),
}));

jest.mock('../services/gridfs', () => ({
  uploadPdf:           jest.fn().mockResolvedValue('gridfs-file-id-123'),
  streamPdfToResponse: jest.fn().mockImplementation((_id, res) => {
    res.setHeader('Content-Type', 'application/pdf');
    res.end('%PDF fake');
  }),
}));

jest.mock('../services/circuitBreaker', () => ({
  notifyDocuSign: jest.fn().mockResolvedValue({ envelopeId: 'ENV-TEST' }),
}));

// ── In-memory MongoDB ─────────────────────────────────────────────────────────

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
});

// ── Tests ─────────────────────────────────────────────────────────────────────

const app = createApp();

describe('POST /api/documents/batch', () => {
  it('returns 202 with batchId for valid input', async () => {
    const userIds = ['u-001', 'u-002', 'u-003'];
    const res = await request(app)
      .post('/api/documents/batch')
      .send({ userIds });

    expect(res.status).toBe(202);
    expect(res.body.success).toBe(true);
    expect(res.body.data.batchId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    expect(res.body.data.totalDocuments).toBe(3);
  });

  it('returns 400 when userIds is empty array', async () => {
    const res = await request(app)
      .post('/api/documents/batch')
      .send({ userIds: [] });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 when userIds exceeds 1000', async () => {
    const userIds = Array.from({ length: 1001 }, (_, i) => `u-${i}`);
    const res = await request(app)
      .post('/api/documents/batch')
      .send({ userIds });

    expect(res.status).toBe(400);
  });

  it('returns 400 when userIds contains empty string', async () => {
    const res = await request(app)
      .post('/api/documents/batch')
      .send({ userIds: ['u-001', ''] });

    expect(res.status).toBe(400);
  });

  it('returns 400 when body is missing', async () => {
    const res = await request(app)
      .post('/api/documents/batch')
      .send({});

    expect(res.status).toBe(400);
  });
});

describe('GET /api/documents/batch/:batchId', () => {
  it('returns 404 for unknown batchId', async () => {
    const res = await request(app)
      .get('/api/documents/batch/00000000-0000-4000-8000-000000000000');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('BATCH_NOT_FOUND');
  });

  it('returns 400 for invalid batchId format', async () => {
    const res = await request(app).get('/api/documents/batch/not-a-uuid');
    expect(res.status).toBe(400);
  });

  it('returns batch status after creation', async () => {
    const createRes = await request(app)
      .post('/api/documents/batch')
      .send({ userIds: ['u-001', 'u-002'] });

    const { batchId } = createRes.body.data;

    const statusRes = await request(app).get(`/api/documents/batch/${batchId}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.batchId).toBe(batchId);
    expect(['pending', 'processing', 'completed']).toContain(statusRes.body.data.status);
  });
});

describe('GET /api/documents/:documentId', () => {
  it('returns 404 for unknown documentId', async () => {
    const res = await request(app)
      .get('/api/documents/00000000-0000-4000-8000-000000000001');

    expect(res.status).toBe(404);
  });

  it('returns 400 for invalid documentId', async () => {
    const res = await request(app).get('/api/documents/invalid-id');
    expect(res.status).toBe(400);
  });
});

describe('GET /health', () => {
  it('responds with a health object', async () => {
    const res = await request(app).get('/health');
    expect([200, 503]).toContain(res.status);
    expect(res.body).toHaveProperty('status');
    expect(res.body).toHaveProperty('checks');
  });
});

describe('GET /metrics', () => {
  it('returns prometheus text format', async () => {
    const res = await request(app).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.text).toContain('# HELP');
  });
});

describe('404 handler', () => {
  it('returns 404 for unknown route', async () => {
    const res = await request(app).get('/unknown-route');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
