import type { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import type { ApiErrorResponse } from '@spotmypic/shared-types';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';

export function createErrorHandler(logger: Logger, nodeEnv: string) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const requestId = res.locals.requestId as string | undefined;

    if (err instanceof AppError) {
      const payload: ApiErrorResponse = {
        success: false,
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
        requestId,
      };
      res.status(err.statusCode).json(payload);
      return;
    }

    if (err instanceof ZodError) {
      const payload: ApiErrorResponse = {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: err.flatten(),
        },
        requestId,
      };
      res.status(400).json(payload);
      return;
    }

    logger.error({ err, requestId, path: req.path }, 'Unhandled API error');
    const payload: ApiErrorResponse = {
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: nodeEnv === 'production' ? 'Internal server error' : (err as Error)?.message || 'Internal error',
      },
      requestId,
    };
    res.status(500).json(payload);
  };
}
