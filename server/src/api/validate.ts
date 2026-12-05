import type { Request } from 'express';
import { z } from 'zod';

/** Thrown for bad input. The error handler in app.ts turns it into a 400 response. */
export class BadRequestError extends Error {
  override name = 'BadRequestError';
}

/**
 * Check the query string (?route=3&type=bus) against a zod schema.
 * Never trust input from the browser: anyone can type any URL.
 */
export function parseQuery<T extends z.ZodType>(req: Request, schema: T): z.infer<T> {
  return parseInput(req.query, schema);
}

/** Check any input from the browser (query string, URL parts) against a zod schema. */
export function parseInput<T extends z.ZodType>(input: unknown, schema: T): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new BadRequestError(
      issue ? `Invalid "${issue.path.join('.')}": ${issue.message}` : 'Invalid query',
    );
  }
  return result.data;
}

/** Route numbers look like "3", "201" or "BRT1": letters and digits only. */
export const routeParam = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{1,10}$/, 'must be a route number like 3 or 201');
