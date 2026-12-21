import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError, type ZodType } from 'zod';
import { ApiError, Errors } from '../errors.js';
import { safeEqualString } from '../domain/crypto.js';
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME, type AuthService, type AuthenticatedPrincipal } from '../services/auth.js';

declare global {
  namespace Express {
    interface Request {
      principal?: AuthenticatedPrincipal;
    }
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    const raw = part.slice(separator + 1).trim();
    try {
      cookies[name] = decodeURIComponent(raw);
    } catch {
      cookies[name] = raw;
    }
  }
  return cookies;
}

export interface CookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Strict' | 'Lax';
  maxAge?: number;
  path?: string;
}

export function serializeCookie(name: string, value: string, options: CookieOptions): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? '/'}`,
    `SameSite=${options.sameSite}`,
  ];
  if (options.httpOnly) parts.push('HttpOnly');
  if (options.secure) parts.push('Secure');
  if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  return parts.join('; ');
}

export function clearCookie(name: string, options: CookieOptions): string {
  return serializeCookie(name, '', { ...options, maxAge: 0 });
}

export function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function validateBody<T extends ZodType>(schema: T): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid request body', parsed.error.issues));
      return;
    }
    req.body = parsed.data;
    next();
  };
}

function queryObject(req: Request): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(req.query)) {
    result[key] = Array.isArray(value) ? value[0] : value;
  }
  return result;
}

export function validateQuery<T extends ZodType>(schema: T): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(queryObject(req));
    if (!parsed.success) {
      next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid query string', parsed.error.issues));
      return;
    }
    Object.defineProperty(req, 'validatedQuery', { value: parsed.data, configurable: true });
    next();
  };
}

export function validatedQuery<T>(req: Request): T {
  const value = (req as Request & { validatedQuery?: T }).validatedQuery;
  if (!value) throw Errors.badRequest('Query validation missing');
  return value;
}

export function requireCsrf(): RequestHandler {
  return (req, _res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      next();
      return;
    }
    if (req.path === '/api/v1/auth/login') {
      next();
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[CSRF_COOKIE_NAME];
    const headerToken = req.header('x-csrf-token');
    if (!cookieToken || !headerToken || !safeEqualString(cookieToken, headerToken)) {
      next(Errors.forbidden('CSRF token missing or mismatched'));
      return;
    }
    next();
  };
}

export function requireAuth(authService: AuthService): RequestHandler {
  return asyncRoute(async (req, _res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    req.principal = await authService.authenticate(cookies[SESSION_COOKIE_NAME]);
    next();
  });
}

export function getPrincipal(req: Request): AuthenticatedPrincipal {
  if (!req.principal) throw Errors.unauthorized();
  return req.principal;
}

export function sendData(res: Response, data: unknown, meta: Record<string, unknown> = {}, status = 200): void {
  res.status(status).json({ data, meta });
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Malformed JSON body' } });
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request',
        details: error.issues,
      },
    });
    return;
  }

  if (error instanceof ApiError) {
    res.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    });
    return;
  }

  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
  });
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found' } });
}
