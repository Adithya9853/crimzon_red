import crypto from 'node:crypto';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import {
  ensureStorageDirectories,
  readCmsDatabaseSync,
  readSessionsSync,
  SESSION_KEY_PATH,
  updateCmsDatabase,
  updateSessions,
} from './cmsStore.ts';

export const BCRYPT_SALT_ROUNDS = 12;

export const SESSION_COOKIE_NAME = 'pk_admin_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

interface RateLimitEntry {
  failures: number;
  windowStart: number;
  blockedUntil: number;
}

const loginAttempts = new Map<string, RateLimitEntry>();

let cachedSessionSecret: string | null = null;

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }

  if (cachedSessionSecret) {
    return cachedSessionSecret;
  }

  ensureStorageDirectories();
  if (fs.existsSync(SESSION_KEY_PATH)) {
    const existing = fs.readFileSync(SESSION_KEY_PATH, 'utf8').trim();
    if (existing.length >= 32) {
      cachedSessionSecret = existing;
      return existing;
    }
  }

  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SESSION_KEY_PATH, generated, { encoding: 'utf8', mode: 0o600 });
  cachedSessionSecret = generated;
  return generated;
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_SALT_ROUNDS);
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function verifyScryptHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex) {
    return false;
  }

  const derived = crypto.scryptSync(password, saltHex, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

function stripWrappingQuotes(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith("'") && trimmed.endsWith("'")) ||
      (trimmed.startsWith('"') && trimmed.endsWith('"')))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  const trimmed = stripWrappingQuotes(storedHash);
  if (!trimmed) {
    return false;
  }

  if (
    trimmed.startsWith('$2a$') ||
    trimmed.startsWith('$2b$') ||
    trimmed.startsWith('$2y$')
  ) {
    try {
      return bcrypt.compareSync(password, trimmed);
    } catch {
      return false;
    }
  }

  if (trimmed.startsWith('scrypt$')) {
    return verifyScryptHash(password, trimmed);
  }

  return false;
}

export function getAdminConfigStatus(): {
  configured: boolean;
  source: 'env' | 'db' | 'none';
  userIdHint?: string;
} {
  const envUser = stripWrappingQuotes(process.env.ADMIN_USER_ID);
  const envHash = stripWrappingQuotes(process.env.ADMIN_PASSWORD_HASH);
  const envPass = process.env.ADMIN_PASSWORD;

  if (envUser && (envHash || envPass)) {
    return { configured: true, source: 'env' };
  }

  const db = readCmsDatabaseSync();
  if (db.adminCredentials?.userId && db.adminCredentials?.passwordHash) {
    return { configured: true, source: 'db' };
  }

  return { configured: false, source: 'none' };
}

export function validateAdminCredentials(userId: string, password: string): boolean {
  const cleanUser = userId.trim();
  if (!cleanUser || !password) {
    return false;
  }

  const envUser = stripWrappingQuotes(process.env.ADMIN_USER_ID);
  const envHash = stripWrappingQuotes(process.env.ADMIN_PASSWORD_HASH);
  const envPass = process.env.ADMIN_PASSWORD;

  if (envUser && (envHash || envPass)) {
    const userOk = timingSafeCompareStrings(cleanUser, envUser);
    if (envHash) {
      const passOk = verifyPasswordHash(password, envHash);
      return userOk && passOk;
    }
    if (typeof envPass === 'string' && envPass.length > 0) {
      const passOk = timingSafeCompareStrings(password, envPass);
      return userOk && passOk;
    }
    return false;
  }

  const db = readCmsDatabaseSync();
  if (!db.adminCredentials) {
    return false;
  }

  const userOk = timingSafeCompareStrings(cleanUser, db.adminCredentials.userId);
  const passOk = verifyPasswordHash(password, db.adminCredentials.passwordHash);
  return userOk && passOk;
}

export async function setupInitialAdmin(
  userId: string,
  password: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const cleanUser = userId.trim();
  if (cleanUser.length < 3 || cleanUser.length > 64) {
    return {
      ok: false,
      status: 400,
      error: 'Admin User ID must be between 3 and 64 characters.',
    };
  }
  if (!/^[a-zA-Z0-9._@-]+$/.test(cleanUser)) {
    return {
      ok: false,
      status: 400,
      error: 'Admin User ID may contain letters, numbers, dots, underscores, @, and hyphens.',
    };
  }
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return {
      ok: false,
      status: 400,
      error: 'Password must be at least 8 characters and at most 72 bytes.',
    };
  }

  const status = getAdminConfigStatus();
  if (status.configured) {
    return {
      ok: false,
      status: 403,
      error: 'Admin credentials are already configured.',
    };
  }

  const passwordHash = hashPassword(password);
  const now = new Date().toISOString();

  const saved = await updateCmsDatabase((db) => {
    if (db.adminCredentials) {
      return false;
    }
    db.adminCredentials = {
      userId: cleanUser,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    };
    return true;
  });

  if (!saved) {
    return {
      ok: false,
      status: 403,
      error: 'Admin credentials are already configured.',
    };
  }

  return { ok: true };
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function checkLoginRateLimit(req: Request): { blocked: boolean; retryAfterSec: number } {
  const ip = getClientIp(req);
  const now = Date.now();
  const entry = loginAttempts.get(ip);

  if (!entry) {
    return { blocked: false, retryAfterSec: 0 };
  }

  if (entry.blockedUntil > now) {
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000)),
    };
  }

  if (now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    loginAttempts.delete(ip);
    return { blocked: false, retryAfterSec: 0 };
  }

  return { blocked: false, retryAfterSec: 0 };
}

export function recordFailedLoginAttempt(req: Request): void {
  const ip = getClientIp(req);
  const now = Date.now();
  const existing = loginAttempts.get(ip);

  if (!existing || now - existing.windowStart > RATE_LIMIT_WINDOW_MS) {
    loginAttempts.set(ip, { failures: 1, windowStart: now, blockedUntil: 0 });
    return;
  }

  const failures = existing.failures + 1;
  const blockedUntil = failures >= MAX_FAILED_ATTEMPTS ? now + RATE_LIMIT_WINDOW_MS : 0;
  loginAttempts.set(ip, {
    failures,
    windowStart: existing.windowStart,
    blockedUntil,
  });
}

export function clearLoginRateLimit(req: Request): void {
  loginAttempts.delete(getClientIp(req));
}

function signSessionPayload(sessionId: string, userId: string, expiresAt: number): string {
  const encodedUser = Buffer.from(userId, 'utf8').toString('base64url');
  const payload = `${sessionId}.${encodedUser}.${expiresAt}`;
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifySignedToken(
  rawToken: string
): { sessionId: string; userId: string; expiresAt: number } | null {
  const parts = rawToken.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const [sessionId, encodedUser, expStr, sigHex] = parts;
  if (!sessionId || !encodedUser || !expStr || !sigHex) {
    return null;
  }
  const expiresAt = Number(expStr);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`${sessionId}.${encodedUser}.${expStr}`)
    .digest('hex');

  if (sigHex.length !== expectedSig.length) {
    return null;
  }
  const a = Buffer.from(sigHex, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length === 0 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  let userId = '';
  try {
    userId = Buffer.from(encodedUser, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  if (!userId) {
    return null;
  }

  return { sessionId, userId, expiresAt };
}

function hashTokenId(sessionId: string): string {
  return crypto.createHash('sha256').update(sessionId).digest('hex');
}

export async function createAdminSession(userId: string): Promise<{
  token: string;
  expiresAt: number;
}> {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const tokenId = hashTokenId(sessionId);

  await updateSessions((sessions) => [
    ...sessions,
    {
      tokenId,
      userId,
      expiresAt,
      createdAt: now,
    },
  ]);

  return {
    token: signSessionPayload(sessionId, userId, expiresAt),
    expiresAt,
  };
}

export async function revokeAdminSession(rawToken: string | null): Promise<void> {
  if (!rawToken) return;
  const verified = verifySignedToken(rawToken);
  if (!verified) return;
  const targetId = hashTokenId(verified.sessionId);
  await updateSessions((sessions) => {
    if (process.env.VERCEL) {
      const rest = sessions.filter((s) => s.tokenId !== targetId);
      return [
        ...rest,
        {
          tokenId: targetId,
          userId: verified.userId,
          expiresAt: verified.expiresAt,
          createdAt: Date.now(),
          revoked: true,
        },
      ];
    }
    return sessions.filter((s) => s.tokenId !== targetId);
  });
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function extractTokenFromRequest(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }

  return null;
}

export function getAuthenticatedAdmin(req: Request): { userId: string } | null {
  const rawToken = extractTokenFromRequest(req);
  if (!rawToken) {
    return null;
  }

  const verified = verifySignedToken(rawToken);
  if (!verified) {
    return null;
  }

  const targetId = hashTokenId(verified.sessionId);
  const sessions = readSessionsSync();
  const found = sessions.find((s) => s.tokenId === targetId && s.expiresAt > Date.now());
  if (found) {
    if (found.revoked) {
      return null;
    }
    return { userId: found.userId };
  }

  // On stateless Vercel serverless instances (/tmp is isolated per instance),
  // accept valid HMAC-signed tokens unless explicitly revoked on this instance.
  if (process.env.VERCEL) {
    return { userId: verified.userId };
  }

  return null;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwarded = req.headers['x-forwarded-proto'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const encoded = encodeURIComponent(token);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encoded}; HttpOnly; Path=/; SameSite=None; Secure; Partitioned; Max-Age=${maxAgeSec}`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encoded}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}`
    );
  }
}

export function clearSessionCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=None; Secure; Partitioned; Max-Age=0`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
    );
  }
}

export function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const xrw = req.headers['x-requested-with'];
  if (xrw === 'XMLHttpRequest') {
    next();
    return;
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin === 'string' && typeof host === 'string') {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // Fall through to 403
    }
  }

  res.status(403).json({ error: 'Invalid or missing request verification header.' });
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const admin = getAuthenticatedAdmin(req);
  if (!admin) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }
  (req as Request & { adminUserId?: string }).adminUserId = admin.userId;
  next();
}
