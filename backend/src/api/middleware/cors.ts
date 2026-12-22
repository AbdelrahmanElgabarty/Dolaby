import { NextFunction, Request, Response } from 'express';

const ALLOWED_METHODS = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
const ALLOWED_HEADERS = 'Content-Type,Authorization';

export function parseCorsOrigins(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0 && origin !== '*');
}

export function createCorsMiddleware(rawOrigins?: string) {
  const allowedOrigins = new Set(parseCorsOrigins(rawOrigins));

  return (req: Request, res: Response, next: NextFunction): void => {
    if (allowedOrigins.size === 0) {
      next();
      return;
    }

    const origin = req.headers.origin;
    const normalizedOrigin = typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : '';
    const isAllowed = normalizedOrigin.length > 0 && allowedOrigins.has(normalizedOrigin);

    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
      res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      res.vary('Origin');
    }

    if (req.method === 'OPTIONS') {
      res.status(isAllowed ? 204 : 403).end();
      return;
    }

    next();
  };
}
