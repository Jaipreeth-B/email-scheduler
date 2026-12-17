import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';

export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function header(req: Request, name: string): string | null {
  const value = req.header(name);
  return value && value.trim() !== '' ? value.trim() : null;
}

/**
 * The browser never talks to this API directly. It calls the Next.js server
 * (`/api/backend/*`), which checks the NextAuth session and forwards the
 * request with:
 *   x-internal-api-key   shared secret (proves the call came from our Next.js server)
 *   x-user-id / x-user-email / x-user-name   the signed-in user
 *
 * So a user id can no longer be forged from the browser, and every query can be
 * scoped to that user.
 */
export function requireUser(req: Request, res: Response, next: NextFunction): void {
  const key = header(req, 'x-internal-api-key');
  if (!key || !safeEqual(key, config.internalApiKey)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const id = header(req, 'x-user-id');
  if (!id) {
    res.status(401).json({ error: 'Missing user identity' });
    return;
  }

  req.user = {
    id,
    email: header(req, 'x-user-email'),
    name: header(req, 'x-user-name') ? decodeURIComponent(header(req, 'x-user-name')!) : null,
  };
  next();
}
