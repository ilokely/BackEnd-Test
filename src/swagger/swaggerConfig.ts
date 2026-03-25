import swaggerJsdoc from 'swagger-jsdoc';
import { config } from '../config';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Document Generation API',
      version: '1.0.0',
      description:
        'Ultra-optimised API for CERFA/convention batch generation using Bull queues, worker threads, GridFS, and Prometheus metrics.',
      contact: { name: 'API Support', email: 'support@docgen.io' },
    },
    servers: [
      { url: `http://localhost:${config.port}`, description: 'Local development' },
      { url: 'https://docgen.onrender.com', description: 'Production (Render)' },
    ],
    components: {
      schemas: {
        BatchCreatedResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              properties: {
                batchId:        { type: 'string', format: 'uuid' },
                status:         { type: 'string', example: 'processing' },
                totalDocuments: { type: 'integer', example: 1000 },
                message:        { type: 'string' },
              },
            },
          },
        },
        BatchStatusResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            data: {
              type: 'object',
              properties: {
                batchId:            { type: 'string', format: 'uuid' },
                status:             { type: 'string', enum: ['pending', 'processing', 'completed', 'failed'] },
                totalDocuments:     { type: 'integer' },
                processedDocuments: { type: 'integer' },
                failedDocuments:    { type: 'integer' },
                documentIds:        { type: 'array', items: { type: 'string', format: 'uuid' } },
                startedAt:          { type: 'string', format: 'date-time' },
                completedAt:        { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
      responses: {
        ValidationError: {
          description: 'Validation failed',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: false },
                  error: {
                    type: 'object',
                    properties: {
                      code:    { type: 'string', example: 'VALIDATION_ERROR' },
                      message: { type: 'string' },
                      details: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
          },
        },
        NotFound: {
          description: 'Resource not found',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: false },
                  error:   { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } },
                },
              },
            },
          },
        },
        RateLimitError: {
          description: 'Too many requests',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  success: { type: 'boolean', example: false },
                  error:   { type: 'object', properties: { code: { type: 'string', example: 'RATE_LIMIT' }, message: { type: 'string' } } },
                },
              },
            },
          },
        },
      },
    },
  },
  apis: ['./src/api/routes/*.ts'],
};

export const swaggerSpec = swaggerJsdoc(options);
