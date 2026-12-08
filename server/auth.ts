// Email + password login with server-side sessions.
// Passwords are hashed with scrypt; the browser keeps a random token, the database
// stores only its SHA-256 hash, so a leaked database file can't be used to log in.
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DB } from './db.ts';

const SESSION_DAYS = 30;
const GUEST_TTL_HOURS = 24;

export interface User {
  id: string;
  email: string;
  is_guest: boolean;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
  }
}

export function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string) {
  const [, saltHex, hashHex] = stored.split('$');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function createUser(db: DB, email: string, password: string, isGuest = false): User {
  const id = randomUUID();
  db.prepare('INSERT INTO users (id, email, password_hash, is_guest) VALUES (?, ?, ?, ?)')
    .run(id, email.trim().toLowerCase(), hashPassword(password), isGuest ? 1 : 0);
  return { id, email: email.trim().toLowerCase(), is_guest: isGuest };
}

export function findUserByEmail(db: DB, email: string) {
  return db.prepare('SELECT id, email, password_hash, is_guest FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as { id: string; email: string; password_hash: string; is_guest: number } | undefined;
}

export function createSession(db: DB, userId: string) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires);
  return token;
}

export function deleteSession(db: DB, token: string) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

function bearer(req: Request) {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : null;
}

/** Attaches req.user when a valid session token is sent. */
export function authenticate(db: DB) {
  const stmt = db.prepare(`
    SELECT u.id, u.email, u.is_guest FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`);
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = bearer(req);
    if (token) {
      const row = stmt.get(sha256(token), new Date().toISOString()) as { id: string; email: string; is_guest: number } | undefined;
      if (row) req.user = { id: row.id, email: row.email, is_guest: row.is_guest === 1 };
    }
    next();
  };
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Please sign in.', code: 'unauthorized' });
    return;
  }
  next();
}

export function tokenFrom(req: Request) {
  return bearer(req);
}

/** Guest accounts from "Try the demo" are deleted (with their data) after a day. */
export function purgeOldGuests(db: DB) {
  const cutoff = new Date(Date.now() - GUEST_TTL_HOURS * 3_600_000).toISOString();
  db.prepare('DELETE FROM users WHERE is_guest = 1 AND created_at < ?').run(cutoff);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
}
