/**
 * @openapi
 * tags:
 *   - name: Documents
 *     description: Individual document retrieval
 */
import { Router, Request, Response, NextFunction } from 'express';
import { validateDocumentId, handleValidationErrors } from '../middlewares/validation';
import { AppError } from '../middlewares/errorHandler';
import { getDocumentById } from '../../services/documentService';
import { streamPdfToResponse } from '../../services/gridfs';

const router = Router();

/**
 * @openapi
 * /api/documents/{documentId}:
 *   get:
 *     tags: [Documents]
 *     summary: Stream the generated PDF for a document
 *     parameters:
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: PDF file stream
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       404:
 *         $ref: '#/components/responses/NotFound'
 *       409:
 *         description: Document not yet generated
 */
router.get(
  '/:documentId',
  validateDocumentId,
  handleValidationErrors,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { documentId } = req.params;
      const doc = await getDocumentById(documentId);

      if (!doc) {
        throw new AppError(404, `Document ${documentId} not found`, 'DOCUMENT_NOT_FOUND');
      }

      if (doc.status === 'pending' || doc.status === 'processing') {
        throw new AppError(409, `Document ${documentId} is still being generated`, 'DOCUMENT_NOT_READY');
      }

      if (doc.status === 'failed') {
        throw new AppError(422, `Document ${documentId} generation failed: ${doc.error}`, 'DOCUMENT_FAILED');
      }

      if (!doc.gridFsFileId) {
        throw new AppError(500, 'PDF file reference missing', 'GRIDFS_REF_MISSING');
      }

      await streamPdfToResponse(doc.gridFsFileId, res);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
