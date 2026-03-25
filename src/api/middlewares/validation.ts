import { body, param, validationResult } from 'express-validator';
import { Request, Response, NextFunction } from 'express';

export const validateBatchCreate = [
  body('userIds')
    .isArray({ min: 1, max: 1000 })
    .withMessage('userIds must be an array of 1 to 1000 elements'),
  body('userIds.*')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Each userId must be a non-empty string'),
];

export const validateBatchId = [
  param('batchId')
    .isUUID()
    .withMessage('batchId must be a valid UUID'),
];

export const validateDocumentId = [
  param('documentId')
    .isUUID()
    .withMessage('documentId must be a valid UUID'),
];

export function handleValidationErrors(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request parameters',
        details: errors.array(),
      },
    });
    return;
  }
  next();
}
