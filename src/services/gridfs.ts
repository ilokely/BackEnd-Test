/**
 * GridFS Service
 * Stores and streams PDF buffers via MongoDB GridFSBucket.
 */
import { Readable } from 'stream';
import mongoose from 'mongoose';
import { GridFSBucket, ObjectId } from 'mongodb';
import { Response } from 'express';

let bucket: GridFSBucket;

export function getGridFsBucket(): GridFSBucket {
  if (!bucket) {
    bucket = new GridFSBucket(mongoose.connection.db, { bucketName: 'pdfs' });
  }
  return bucket;
}

/**
 * Upload a PDF buffer to GridFS, returning the stored file's ObjectId.
 * Streams directly without holding the full buffer in memory more than once.
 */
export async function uploadPdf(
  documentId: string,
  buffer: Buffer,
  metadata: Record<string, unknown>
): Promise<string> {
  const b = getGridFsBucket();

  return new Promise((resolve, reject) => {
    const readable = Readable.from(buffer);
    const uploadStream = b.openUploadStream(`${documentId}.pdf`, {
      contentType: 'application/pdf',
      metadata,
    });

    readable.pipe(uploadStream);
    uploadStream.on('finish', () => resolve(uploadStream.id.toString()));
    uploadStream.on('error', reject);
  });
}

/**
 * Stream a PDF from GridFS directly to an Express response.
 */
export async function streamPdfToResponse(
  gridFsFileId: string,
  res: Response
): Promise<void> {
  const b = getGridFsBucket();
  const objectId = new ObjectId(gridFsFileId);

  // Check the file exists
  const files = await b.find({ _id: objectId }).toArray();
  if (files.length === 0) {
    throw new Error(`GridFS file not found: ${gridFsFileId}`);
  }

  const file = files[0];
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${file.filename}"`);
  if (file.length) res.setHeader('Content-Length', file.length);

  const downloadStream = b.openDownloadStream(objectId);
  downloadStream.pipe(res);

  await new Promise<void>((resolve, reject) => {
    downloadStream.on('end', resolve);
    downloadStream.on('error', reject);
  });
}

/**
 * Delete a PDF from GridFS.
 */
export async function deletePdf(gridFsFileId: string): Promise<void> {
  const b = getGridFsBucket();
  await b.delete(new ObjectId(gridFsFileId));
}
