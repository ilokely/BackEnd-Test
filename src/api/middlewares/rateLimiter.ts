import rateLimit from 'express-rate-limit';
import { config } from '../../config';
import { Request, Response } from 'express';

export const apiRateLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMIT', message: 'Too many requests, please try again later.' },
  },
});

// Stricter limiter for batch creation (expensive operation)
export const batchRateLimiter = rateLimit({
  windowMs: 60_000, // 1 minute
  max: 10,
  keyGenerator: (req: Request) => req.ip ?? 'unknown',
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      success: false,
      error: { code: 'RATE_LIMIT', message: 'Batch creation limit reached (10/min).' },
    });
  },
});
