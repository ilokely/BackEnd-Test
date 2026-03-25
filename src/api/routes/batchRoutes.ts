/**
 * @openapi
 * tags:
 *   - name: Batches
 *     description: Batch document generation endpoints
 */
import { Router, Request, Response, NextFunction } from 'express';
import {
  validateBatchCreate,
  validateBatchId,
  handleValidationErrors,
} from '../middlewares/validation';
import { batchRateLimiter } from '../middlewares/rateLimiter';
import { createBatch, getBatchStatus } from '../../services/batchService';
import { AppError } from '../middlewares/errorHandler';

const router = Router();

/**
 * @openapi
 * /api/documents/batch:
 *   post:
 *     tags: [Batches]
 *     summary: Create a new document batch
 *     description: Receives an array of userIds (max 1000), enqueues generation jobs, returns a batchId.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [userIds]
 *             properties:
 *               userIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 minItems: 1
 *                 maxItems: 1000
 *                 example: ["user-001", "user-002"]
 *     responses:
 *       202:
 *         description: Batch accepted and enqueued
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/BatchCreatedResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       429:
 *         $ref: '#/components/responses/RateLimitError'
 */
router.post(
  '/',
  batchRateLimiter,
  validateBatchCreate,
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { userIds } = req.body as { userIds: string[] };
      const batchId = await createBatch(userIds);
      res.status(202).json({
        success: true,
        data: {
          batchId,
          status: 'processing',
          totalDocuments: userIds.length,
          message: 'Batch accepted and queued for processing',
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/documents/batch/{batchId}:
 *   get:
 *     tags: [Batches]
 *     summary: Get batch status and document list
 *     parameters:
 *       - in: path
 *         name: batchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Batch status
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/BatchStatusResponse'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */
router.get(
  '/:batchId',
  validateBatchId,
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { batchId } = req.params;
      const batch = await getBatchStatus(batchId);
      if (!batch) {
        throw new AppError(404, `Batch ${batchId} not found`, 'BATCH_NOT_FOUND');
      }
      res.json({ success: true, data: batch });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
