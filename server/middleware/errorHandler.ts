import type { NextFunction, Request, Response } from 'express';
import { logger } from '../services/logger.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const statusCode = err instanceof AppError ? err.statusCode : 500;
  const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
  const message =
    err instanceof AppError
      ? err.message
      : 'An unexpected internal error occurred.';

  logger.error('Request failed', {
    correlationId: req.correlationId,
    method: req.method,
    path: req.originalUrl,
    statusCode,
    code,
    error: err instanceof Error ? err.message : String(err),
  });

  res.status(statusCode).json({
    error: {
      code,
      message,
      correlationId: req.correlationId,
    },
  });
}
