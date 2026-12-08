import type { Response } from 'express';
import type { ApiSuccessResponse } from '@spotmypic/shared-types';

export function sendOk<T>(res: Response, data: T, statusCode = 200): void {
  const payload: ApiSuccessResponse<T> = {
    success: true,
    data,
    requestId: res.locals.requestId as string | undefined,
  };
  res.status(statusCode).json(payload);
}

export function sendCreated<T>(res: Response, data: T): void {
  sendOk(res, data, 201);
}
