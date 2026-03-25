import dotenv from 'dotenv';
dotenv.config();

function getEnv(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

function getEnvInt(key: string, fallback: number): number {
  const val = process.env[key];
  const parsed = val ? parseInt(val, 10) : NaN;
  return isNaN(parsed) ? fallback : parsed;
}

export const config = {
  port: getEnvInt('PORT', 3000),
  nodeEnv: getEnv('NODE_ENV', 'development'),

  mongodb: {
    uri: getEnv('MONGODB_URI', 'mongodb://localhost:27017/docgen'),
  },

  redis: {
    host: getEnv('REDIS_HOST', 'localhost'),
    port: getEnvInt('REDIS_PORT', 6379),
    password: process.env.REDIS_PASSWORD || undefined,
  },

  bull: {
    concurrency: getEnvInt('BULL_CONCURRENCY', 20),
    attempts: getEnvInt('BULL_ATTEMPTS', 3),
    backoffDelay: getEnvInt('BULL_BACKOFF_DELAY', 1000),
  },

  pdf: {
    timeoutMs: getEnvInt('PDF_TIMEOUT_MS', 5000),
    workerThreads: getEnvInt('PDF_WORKER_THREADS', 4),
  },

  rateLimit: {
    windowMs: getEnvInt('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
    max: getEnvInt('RATE_LIMIT_MAX', 100),
  },

  circuitBreaker: {
    timeout: getEnvInt('CB_TIMEOUT', 3000),
    resetTimeout: getEnvInt('CB_RESET_TIMEOUT', 30000),
    errorThresholdPercentage: getEnvInt('CB_ERROR_THRESHOLD', 50),
  },

  log: {
    level: getEnv('LOG_LEVEL', 'info'),
  },
} as const;
