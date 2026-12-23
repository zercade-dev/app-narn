import type { Request, Response, NextFunction } from 'express';
import { ZodType, ZodError } from 'zod';
import { logger } from '../modules/M15-console-logger.js';

/** Enough to find a mistake. A long list of wrong values has one per value. */
const MAX_DETAILS = 20;

/**
 * More than any list the app sends. Each wrong value costs far more to check
 * than to send, so a body with millions of them would block the server.
 */
const MAX_VALUES = 500_000;

function hasTooManyValues(body: unknown): boolean {
  const open = [body];
  let count = 0;
  while (open.length > 0) {
    const values = Object.values(open.pop() ?? {});
    count += values.length;
    if (count > MAX_VALUES) return true;
    for (const value of values) if (typeof value === 'object') open.push(value);
  }
  return false;
}

function summarizeIssues(err: ZodError): Array<{ path: string; message: string }> {
  return err.issues
    .slice(0, MAX_DETAILS)
    .map((i) => ({ path: i.path.join('.'), message: i.message }));
}

/**
 * Middleware factory that validates req.body against a Zod schema.
 * Returns 400 with validation details on failure, 413 when the body holds more
 * values than any request of the app.
 */
export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (hasTooManyValues(req.body)) {
      res.status(413).json({ error: 'Too many values in the request body' });
      return;
    }
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details = summarizeIssues(result.error as ZodError);
      logger.debug('Request body validation failed', {
        method: req.method,
        path: req.path,
        issues: details,
      });
      res.status(400).json({ error: 'Validation error', details });
      return;
    }
    req.body = result.data;
    next();
  };
}

/**
 * Middleware factory that validates req.query against a Zod schema.
 * Returns 400 with validation details on failure.
 *
 * Validate-only: Express 5 exposes `req.query` through a getter, so the
 * parsed result is not written back — handlers keep reading `req.query`,
 * which is guaranteed to match the schema once this middleware passes.
 */
export function validateQuery<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      const details = summarizeIssues(result.error as ZodError);
      logger.debug('Request query validation failed', {
        method: req.method,
        path: req.path,
        issues: details,
      });
      res.status(400).json({ error: 'Validation error', details });
      return;
    }
    next();
  };
}
