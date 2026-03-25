// Mock environment variables for tests
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/docgen-test';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';
process.env.BULL_CONCURRENCY = '2';
process.env.PDF_TIMEOUT_MS = '5000';
process.env.PDF_WORKER_THREADS = '2';
process.env.LOG_LEVEL = 'silent';
