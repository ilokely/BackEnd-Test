/**
 * @openapi
 * /metrics:
 *   get:
 *     tags: [Health]
 *     summary: Prometheus metrics endpoint
 *     responses:
 *       200:
 *         description: Prometheus text format metrics
 *         content:
 *           text/plain:
 *             schema:
 *               type: string
 */
import { Router, Request, Response } from 'express';
import { registry } from '../../metrics/prometheus';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  try {
    res.setHeader('Content-Type', registry.contentType);
    const metrics = await registry.metrics();
    res.end(metrics);
  } catch (err) {
    res.status(500).end();
  }
});

export default router;
