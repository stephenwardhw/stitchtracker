import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import type {
  AdminUserSummary,
  CounterState,
  CursorColor,
  CursorState,
  PatternNote,
  RowDirection,
  UserRole,
} from './src/types/pattern.ts';
import {
  canAccessPattern,
  deletePatternBinary,
  loadStore,
  persistStore,
  readPatternBinary,
  savePatternBinary,
  stateKey,
  type PatternMetadataRecord,
  type StoreSchema,
  type UserPatternStateRecord,
  type UserRecord,
} from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = 'rowline_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const DEFAULT_CURSOR: CursorState = {
  xPercent: 48,
  yPercent: 68,
  showHorizontal: true,
  showVertical: true,
  locked: false,
  stepYPercent: 3.1,
  stepXPercent: 4.0,
  bandHeightPercent: 2.6,
  linkRowToCursor: true,
  linkStitchToCursor: false,
  rowDirection: 'bottom-up',
  color: 'amber',
};

const DEFAULT_COUNTERS: CounterState = {
  rowCount: 1,
  targetRows: 20,
  stitchCount: 1,
  targetStitches: 16,
  repeatCount: 1,
  repeatLabel: 'Cable Repeat',
  repeatTarget: 8,
};

interface AuthedRequest extends Request {
  authUser?: UserRecord;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

const RESET_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const RESET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateResetCode(): string {
  const bytes = crypto.randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i++) {
    chars += RESET_ALPHABET[bytes[i] % RESET_ALPHABET.length];
  }
  return `RL-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function normalizeResetCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[\s-]+/g, '').toUpperCase();
}

function hashResetCode(normalizedCode: string): string {
  return crypto.createHash('sha256').update(normalizedCode, 'utf8').digest('hex');
}

function verifyResetCode(rawCode: unknown, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const normalized = normalizeResetCode(rawCode);
  if (normalized.length < 8) return false;
  const actualHex = hashResetCode(normalized);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(storedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length || actualBuf.length === 0) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function signSessionToken(userId: string, tokenVersion: number): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, tv: tokenVersion, exp }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { uid: string; tv: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      tv?: number;
      exp?: number;
    };
    if (!decoded.uid || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    return {
      uid: decoded.uid,
      tv: typeof decoded.tv === 'number' ? decoded.tv : 0,
    };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto');
  return typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https';
}

function setSessionCookie(req: Request, res: Response, userId: string, tokenVersion: number): void {
  const token = signSessionToken(userId, tokenVersion);
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'Path=/', `Max-Age=${maxAgeSec}`, 'HttpOnly'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function isValidUsername(username: string): boolean {
  return /^[a-z0-9_.-]{2,32}$/.test(username);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeCursor(raw: unknown, fallback: CursorState): CursorState {
  const src = raw && typeof raw === 'object' ? (raw as Partial<CursorState>) : {};
  const validColors: CursorColor[] = ['amber', 'sky', 'teal', 'rose'];
  const validDirs: RowDirection[] = ['bottom-up', 'top-down'];
  return {
    xPercent: clampNum(src.xPercent, 0, 100, fallback.xPercent),
    yPercent: clampNum(src.yPercent, 0, 100, fallback.yPercent),
    showHorizontal: typeof src.showHorizontal === 'boolean' ? src.showHorizontal : fallback.showHorizontal,
    showVertical: typeof src.showVertical === 'boolean' ? src.showVertical : fallback.showVertical,
    locked: typeof src.locked === 'boolean' ? src.locked : fallback.locked,
    stepYPercent: clampNum(src.stepYPercent, 0.2, 25, fallback.stepYPercent),
    stepXPercent: clampNum(src.stepXPercent, 0.2, 25, fallback.stepXPercent),
    bandHeightPercent: clampNum(src.bandHeightPercent, 0.5, 15, fallback.bandHeightPercent),
    linkRowToCursor: typeof src.linkRowToCursor === 'boolean' ? src.linkRowToCursor : fallback.linkRowToCursor,
    linkStitchToCursor:
      typeof src.linkStitchToCursor === 'boolean' ? src.linkStitchToCursor : fallback.linkStitchToCursor,
    rowDirection: validDirs.includes(src.rowDirection as RowDirection)
      ? (src.rowDirection as RowDirection)
      : fallback.rowDirection,
    color: validColors.includes(src.color as CursorColor) ? (src.color as CursorColor) : fallback.color,
  };
}

function sanitizeCounters(raw: unknown, fallback: CounterState): CounterState {
  const src = raw && typeof raw === 'object' ? (raw as Partial<CounterState>) : {};
  return {
    rowCount: Math.round(clampNum(src.rowCount, 0, 100000, fallback.rowCount)),
    targetRows:
      src.targetRows === null
        ? null
        : typeof src.targetRows === 'number' && Number.isFinite(src.targetRows)
        ? Math.round(clampNum(src.targetRows, 1, 100000, 1))
        : fallback.targetRows,
    stitchCount: Math.round(clampNum(src.stitchCount, 0, 100000, fallback.stitchCount)),
    targetStitches:
      src.targetStitches === null
        ? null
        : typeof src.targetStitches === 'number' && Number.isFinite(src.targetStitches)
        ? Math.round(clampNum(src.targetStitches, 1, 100000, 1))
        : fallback.targetStitches,
    repeatCount: Math.round(clampNum(src.repeatCount, 0, 100000, fallback.repeatCount)),
    repeatLabel:
      typeof src.repeatLabel === 'string'
        ? src.repeatLabel.trim().slice(0, 48) || 'Repeat'
        : fallback.repeatLabel,
    repeatTarget:
      src.repeatTarget === null
        ? null
        : typeof src.repeatTarget === 'number' && Number.isFinite(src.repeatTarget)
        ? Math.round(clampNum(src.repeatTarget, 1, 100000, 1))
        : fallback.repeatTarget,
  };
}

function sanitizeNotes(raw: unknown): PatternNote[] {
  if (!Array.isArray(raw)) return [];
  const out: PatternNote[] = [];
  for (const item of raw.slice(0, 500)) {
    if (!item || typeof item !== 'object') continue;
    const n = item as Partial<PatternNote>;
    const text = typeof n.text === 'string' ? n.text.trim().slice(0, 2000) : '';
    if (!text) continue;
    out.push({
      id: typeof n.id === 'string' && n.id.length <= 80 ? n.id : crypto.randomUUID(),
      pageNumber: Math.round(clampNum(n.pageNumber, 1, 2000, 1)),
      yPercent: clampNum(n.yPercent, 0, 100, 50),
      xPercent: clampNum(n.xPercent, 0, 100, 50),
      rowNumber:
        n.rowNumber === null
          ? null
          : typeof n.rowNumber === 'number' && Number.isFinite(n.rowNumber)
          ? Math.round(clampNum(n.rowNumber, 0, 100000, 0))
          : null,
      stitchNumber:
        n.stitchNumber === null
          ? null
          : typeof n.stitchNumber === 'number' && Number.isFinite(n.stitchNumber)
          ? Math.round(clampNum(n.stitchNumber, 0, 100000, 0))
          : null,
      text,
      createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
      updatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : Date.now(),
    });
  }
  return out;
}

function defaultStateForUser(
  userId: string,
  pattern: PatternMetadataRecord
): UserPatternStateRecord {
  return {
    userId,
    patternId: pattern.id,
    currentPage: 1,
    cursor: {
      ...DEFAULT_CURSOR,
      yPercent: pattern.sourceType === 'pdf' ? 20 : 50,
      rowDirection: pattern.sourceType === 'pdf' ? 'top-down' : 'bottom-up',
    },
    counters: {
      ...DEFAULT_COUNTERS,
      rowCount: 1,
      targetRows: null,
      stitchCount: 1,
      targetStitches: null,
    },
    notes: [],
    updatedAt: pattern.createdAt,
  };
}

function publicUser(user: UserRecord) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    lastActivePatternId: user.lastActivePatternId,
    createdAt: user.createdAt,
  };
}

function hasAnyAdmin(store: StoreSchema): boolean {
  return Object.values(store.users).some((u) => u.role === 'admin');
}

function countAdmins(store: StoreSchema): number {
  return Object.values(store.users).filter((u) => u.role === 'admin').length;
}

function buildAdminUserSummary(user: UserRecord, store: StoreSchema): AdminUserSummary {
  let ownedPatternCount = 0;
  let sharedPatternCount = 0;
  for (const p of Object.values(store.patterns)) {
    if (p.ownerId === user.id) {
      ownedPatternCount += 1;
    } else if (p.sharedWithUserIds.includes(user.id)) {
      sharedPatternCount += 1;
    }
  }
  const hasActiveResetCode = Boolean(
    user.resetTokenHash && user.resetTokenExpiresAt && user.resetTokenExpiresAt > Date.now()
  );
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    createdAt: user.createdAt,
    lastActivePatternId: user.lastActivePatternId,
    ownedPatternCount,
    sharedPatternCount,
    hasActiveResetCode,
    resetTokenExpiresAt: hasActiveResetCode ? user.resetTokenExpiresAt ?? null : null,
  };
}

function parseRole(raw: unknown): UserRole | null {
  if (raw === 'admin' || raw === 'user') return raw;
  return null;
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const hasCustomHeader = req.get('x-requested-with') === 'Rowline';
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  let sameOrigin = false;
  if (origin && host) {
    try {
      sameOrigin = new URL(origin).host === host;
    } catch {
      sameOrigin = false;
    }
  }
  if (!hasCustomHeader && !sameOrigin) {
    res.status(403).json({ error: 'Cross-site request rejected' });
    return;
  }
  next();
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  const store = await loadStore();
  const user = store.users[verified.uid];
  if (!user || (user.tokenVersion ?? 0) !== verified.tv) {
    clearSessionCookie(req, res);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api', express.json({ limit: '36mb' }));
  app.use('/api', requireCsrf);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Current authenticated user + admin presence status
  app.get('/api/auth/me', async (req: AuthedRequest, res) => {
    const store = await loadStore();
    const hasAdmin = hasAnyAdmin(store);
    const requiresSetupCode = Boolean(process.env.ADMIN_SETUP_CODE?.trim());

    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) {
      res.json({ user: null, hasAdmin, requiresSetupCode });
      return;
    }
    const verified = verifySessionToken(token);
    if (!verified) {
      clearSessionCookie(req, res);
      res.json({ user: null, hasAdmin, requiresSetupCode });
      return;
    }
    const user = store.users[verified.uid];
    if (!user || (user.tokenVersion ?? 0) !== verified.tv) {
      clearSessionCookie(req, res);
      res.json({ user: null, hasAdmin, requiresSetupCode });
      return;
    }
    res.json({ user: publicUser(user), hasAdmin, requiresSetupCode });
  });

  // Register a new user account (first user becomes administrator automatically when no setup code restricts it)
  app.post('/api/auth/register', async (req, res) => {
    const username = normalizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayNameRaw = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'Username must be 2–32 characters using letters, numbers, dots, underscores, or hyphens.',
      });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    const displayName = displayNameRaw.slice(0, 48) || username;
    const store = await loadStore();
    const existing = Object.values(store.users).find((u) => u.username === username);
    if (existing) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }

    const isFirstAccount = Object.keys(store.users).length === 0;
    const hasSetupCode = Boolean(process.env.ADMIN_SETUP_CODE?.trim());
    const initialRole: UserRole = isFirstAccount && !hasSetupCode ? 'admin' : 'user';

    const user: UserRecord = {
      id: crypto.randomUUID(),
      username,
      displayName,
      role: initialRole,
      passwordHash: hashPassword(password),
      tokenVersion: 0,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
      lastActivePatternId: null,
      createdAt: Date.now(),
    };

    await persistStore((s) => {
      s.users[user.id] = user;
    });

    setSessionCookie(req, res, user.id, user.tokenVersion);
    res.status(201).json({ user: publicUser(user) });
  });

  // Sign in existing user
  app.post('/api/auth/login', async (req, res) => {
    const username = normalizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'Enter both username and password.' });
      return;
    }

    const store = await loadStore();
    const user = Object.values(store.users).find((u) => u.username === username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    setSessionCookie(req, res, user.id, user.tokenVersion ?? 0);
    res.json({ user: publicUser(user) });
  });

  // Change password for the currently signed-in account
  app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || !verifyPassword(currentPassword, currentUser.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
      return;
    }

    const nextHash = hashPassword(newPassword);
    let nextVersion = (currentUser.tokenVersion ?? 0) + 1;
    let updatedUser: UserRecord = currentUser;

    await persistStore((s) => {
      const target = s.users[currentUser.id];
      if (!target) return;
      nextVersion = (target.tokenVersion ?? 0) + 1;
      target.passwordHash = nextHash;
      target.tokenVersion = nextVersion;
      target.resetTokenHash = null;
      target.resetTokenExpiresAt = null;
      updatedUser = target;
    });

    setSessionCookie(req, res, currentUser.id, nextVersion);
    res.json({ ok: true, user: publicUser(updatedUser) });
  });

  // Reset password using an admin-issued single-use reset code
  app.post('/api/auth/reset-password', async (req, res) => {
    const username = normalizeUsername(req.body?.username);
    const resetCode = req.body?.resetCode;
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!username || typeof resetCode !== 'string' || !resetCode.trim()) {
      res.status(400).json({ error: 'Username and reset code are required.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
      return;
    }

    const store = await loadStore();
    const user = Object.values(store.users).find((u) => u.username === username);
    const isExpired = !user?.resetTokenExpiresAt || user.resetTokenExpiresAt <= Date.now();
    if (!user || isExpired || !verifyResetCode(resetCode, user.resetTokenHash)) {
      res.status(400).json({ error: 'Invalid or expired reset code, or account not found.' });
      return;
    }

    const nextHash = hashPassword(newPassword);
    let nextVersion = (user.tokenVersion ?? 0) + 1;
    let updatedUser: UserRecord = user;

    await persistStore((s) => {
      const target = s.users[user.id];
      if (!target) return;
      nextVersion = (target.tokenVersion ?? 0) + 1;
      target.passwordHash = nextHash;
      target.tokenVersion = nextVersion;
      target.resetTokenHash = null;
      target.resetTokenExpiresAt = null;
      updatedUser = target;
    });

    setSessionCookie(req, res, user.id, nextVersion);
    res.json({ ok: true, user: publicUser(updatedUser) });
  });

  // Sign out
  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // One-time bootstrap to claim initial admin access only when zero admins exist in the store
  app.post('/api/admin/bootstrap', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const store = await loadStore();
    if (hasAnyAdmin(store)) {
      res.status(403).json({ error: 'An administrator account already exists.' });
      return;
    }

    const expectedSetupCode = process.env.ADMIN_SETUP_CODE?.trim();
    if (expectedSetupCode) {
      const provided = typeof req.body?.setupCode === 'string' ? req.body.setupCode.trim() : '';
      if (!provided || !timingSafeStringMatch(provided, expectedSetupCode)) {
        res.status(403).json({ error: 'Invalid administrator setup code.' });
        return;
      }
    }

    let updatedUser: UserRecord = currentUser;
    await persistStore((s) => {
      if (hasAnyAdmin(s)) return;
      const target = s.users[currentUser.id];
      if (!target) return;
      target.role = 'admin';
      updatedUser = target;
    });

    res.json({ user: publicUser(updatedUser) });
  });

  // Admin: list all user accounts + workspace summary
  app.get('/api/admin/users', requireAuth, requireAdmin, async (_req: AuthedRequest, res) => {
    const store = await loadStore();
    const users = Object.values(store.users)
      .map((u) => buildAdminUserSummary(u, store))
      .sort((a, b) => a.createdAt - b.createdAt);

    res.json({
      users,
      stats: {
        totalUsers: users.length,
        adminCount: users.filter((u) => u.role === 'admin').length,
        totalPatterns: Object.keys(store.patterns).length,
      },
    });
  });

  // Admin: create a new user or administrator account
  app.post('/api/admin/users', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const username = normalizeUsername(req.body?.username);
    const displayNameRaw = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = parseRole(req.body?.role) ?? 'user';

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'Username must be 2–32 characters using letters, numbers, dots, underscores, or hyphens.',
      });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    const store = await loadStore();
    const duplicate = Object.values(store.users).find((u) => u.username === username);
    if (duplicate) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }

    const newUser: UserRecord = {
      id: crypto.randomUUID(),
      username,
      displayName: displayNameRaw.slice(0, 48) || username,
      role,
      passwordHash: hashPassword(password),
      tokenVersion: 0,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
      lastActivePatternId: null,
      createdAt: Date.now(),
    };

    const updatedStore = await persistStore((s) => {
      s.users[newUser.id] = newUser;
    });

    res.status(201).json({ user: buildAdminUserSummary(newUser, updatedStore) });
  });

  // Admin: update user display name or role
  app.patch('/api/admin/users/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const targetId = String(req.params.id || '');
    const store = await loadStore();
    const target = store.users[targetId];
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    let nextDisplayName = target.displayName;
    if (typeof req.body?.displayName === 'string') {
      const trimmed = req.body.displayName.trim().slice(0, 48);
      if (!trimmed) {
        res.status(400).json({ error: 'Display name cannot be empty.' });
        return;
      }
      nextDisplayName = trimmed;
    }

    let nextRole = target.role;
    if (req.body?.role !== undefined) {
      const parsed = parseRole(req.body.role);
      if (!parsed) {
        res.status(400).json({ error: 'Role must be "admin" or "user".' });
        return;
      }
      if (target.role === 'admin' && parsed === 'user' && countAdmins(store) <= 1) {
        res.status(400).json({ error: 'At least one administrator account must remain.' });
        return;
      }
      nextRole = parsed;
    }

    const roleChanged = nextRole !== target.role;
    let nextVersion = target.tokenVersion ?? 0;

    const updatedStore = await persistStore((s) => {
      const u = s.users[targetId];
      if (!u) return;
      u.displayName = nextDisplayName;
      u.role = nextRole;
      if (roleChanged) {
        u.tokenVersion = (u.tokenVersion ?? 0) + 1;
        nextVersion = u.tokenVersion;
      }
    });

    if (roleChanged && targetId === currentUser.id) {
      setSessionCookie(req, res, currentUser.id, nextVersion);
    }

    const updated = updatedStore.users[targetId];
    res.json({ user: buildAdminUserSummary(updated, updatedStore) });
  });

  // Admin: generate a single-use password reset code for a user account
  app.post('/api/admin/users/:id/reset-token', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const targetId = String(req.params.id || '');
    const store = await loadStore();
    const target = store.users[targetId];
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const resetCode = generateResetCode();
    const normalized = normalizeResetCode(resetCode);
    const tokenHash = hashResetCode(normalized);
    const expiresAt = Date.now() + RESET_TOKEN_TTL_MS;

    await persistStore((s) => {
      const u = s.users[targetId];
      if (!u) return;
      u.resetTokenHash = tokenHash;
      u.resetTokenExpiresAt = expiresAt;
    });

    res.json({
      username: target.username,
      resetCode,
      expiresAt,
    });
  });

  // Admin: directly set a new temporary password for a user account
  app.post('/api/admin/users/:id/reset-password', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const targetId = String(req.params.id || '');
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
      return;
    }

    const store = await loadStore();
    const target = store.users[targetId];
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const nextHash = hashPassword(newPassword);
    let nextVersion = (target.tokenVersion ?? 0) + 1;

    await persistStore((s) => {
      const u = s.users[targetId];
      if (!u) return;
      u.passwordHash = nextHash;
      u.tokenVersion = (u.tokenVersion ?? 0) + 1;
      u.resetTokenHash = null;
      u.resetTokenExpiresAt = null;
      nextVersion = u.tokenVersion;
    });

    if (targetId === currentUser.id) {
      setSessionCookie(req, res, currentUser.id, nextVersion);
    }

    res.json({ ok: true });
  });

  // Admin: delete a user account and clean up their owned patterns and saved state
  app.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const targetId = String(req.params.id || '');
    if (targetId === currentUser.id) {
      res.status(400).json({ error: 'You cannot delete your own active administrator account.' });
      return;
    }

    const store = await loadStore();
    const target = store.users[targetId];
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    if (target.role === 'admin' && countAdmins(store) <= 1) {
      res.status(400).json({ error: 'Cannot delete the last remaining administrator.' });
      return;
    }

    const ownedPatternIds = Object.values(store.patterns)
      .filter((p) => p.ownerId === targetId)
      .map((p) => p.id);

    for (const pid of ownedPatternIds) {
      await deletePatternBinary(pid);
    }

    await persistStore((s) => {
      delete s.users[targetId];
      const deletedPidSet = new Set(ownedPatternIds);

      for (const pid of ownedPatternIds) {
        delete s.patterns[pid];
      }
      for (const p of Object.values(s.patterns)) {
        p.sharedWithUserIds = p.sharedWithUserIds.filter((uid) => uid !== targetId);
      }
      for (const key of Object.keys(s.states)) {
        const [, pid] = key.split(':');
        if (key.startsWith(`${targetId}:`) || (pid && deletedPidSet.has(pid))) {
          delete s.states[key];
        }
      }
      for (const u of Object.values(s.users)) {
        if (u.lastActivePatternId && deletedPidSet.has(u.lastActivePatternId)) {
          u.lastActivePatternId = null;
        }
      }
    });

    res.json({ ok: true });
  });

  // Minimal directory of usernames for sharing patterns
  app.get('/api/users/directory', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const store = await loadStore();
    const users = Object.values(store.users)
      .filter((u) => u.id !== currentUser.id)
      .map((u) => ({ username: u.username, displayName: u.displayName }))
      .sort((a, b) => a.username.localeCompare(b.username));
    res.json({ users });
  });

  // Remember last active pattern per user across devices
  app.put('/api/auth/active-pattern', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const patternId = typeof req.body?.patternId === 'string' ? req.body.patternId : '';
    const store = await loadStore();
    const pattern = store.patterns[patternId];
    if (!pattern || !canAccessPattern(currentUser.id, pattern)) {
      res.status(404).json({ error: 'Pattern not found' });
      return;
    }

    await persistStore((s) => {
      const u = s.users[currentUser.id];
      if (u) u.lastActivePatternId = patternId;
    });
    res.json({ ok: true });
  });

  // List patterns accessible by current user along with their own saved per-pattern state
  app.get('/api/patterns', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const store = await loadStore();

    const patterns = Object.values(store.patterns)
      .filter((p) => canAccessPattern(currentUser.id, p))
      .map((p) => {
        const state = store.states[stateKey(currentUser.id, p.id)] || defaultStateForUser(currentUser.id, p);
        const owner = store.users[p.ownerId];
        const sharedWithUsernames = p.sharedWithUserIds
          .map((uid) => store.users[uid]?.username)
          .filter((name): name is string => Boolean(name));

        return {
          id: p.id,
          name: p.name,
          sourceType: p.sourceType,
          mimeType: p.mimeType,
          pageCount: p.pageCount,
          isOwner: p.ownerId === currentUser.id,
          ownerUsername: owner?.username || 'unknown',
          sharedWithUsernames,
          isSample: Boolean(p.isSample),
          currentPage: state.currentPage,
          cursor: state.cursor,
          counters: state.counters,
          notes: state.notes,
          updatedAt: Math.max(p.updatedAt, state.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);

    res.json({
      patterns,
      lastActivePatternId: store.users[currentUser.id]?.lastActivePatternId || null,
    });
  });

  // Upload a new pattern + initial state
  app.post('/api/patterns', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const sourceType = req.body?.sourceType === 'pdf' ? 'pdf' : req.body?.sourceType === 'image' ? 'image' : null;
    const allowedMimes = new Set([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'image/svg+xml',
    ]);
    const rawMime =
      typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
    const safeMimeType = allowedMimes.has(rawMime)
      ? rawMime
      : sourceType === 'pdf'
      ? 'application/pdf'
      : 'image/png';
    const fileDataBase64 =
      typeof req.body?.fileDataBase64 === 'string' ? req.body.fileDataBase64 : '';

    if (!name || !sourceType || !fileDataBase64) {
      res.status(400).json({ error: 'Pattern name, type, and file data are required.' });
      return;
    }

    const fileBuf = Buffer.from(fileDataBase64, 'base64');
    if (fileBuf.length === 0 || fileBuf.length > MAX_UPLOAD_BYTES) {
      res.status(400).json({ error: 'Pattern file must be between 1 byte and 25 MB.' });
      return;
    }

    const patternId =
      typeof req.body?.id === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(req.body.id)
        ? req.body.id
        : crypto.randomUUID();
    const now = Date.now();
    const pageCount = Math.round(clampNum(req.body?.pageCount, 1, 2000, 1));

    const meta: PatternMetadataRecord = {
      id: patternId,
      ownerId: currentUser.id,
      name,
      sourceType,
      mimeType: safeMimeType,
      pageCount,
      sharedWithUserIds: [],
      isSample: Boolean(req.body?.isSample),
      createdAt: now,
      updatedAt: now,
    };

    const initialState: UserPatternStateRecord = {
      userId: currentUser.id,
      patternId,
      currentPage: Math.round(clampNum(req.body?.currentPage, 1, 2000, 1)),
      cursor: sanitizeCursor(req.body?.cursor, {
        ...DEFAULT_CURSOR,
        yPercent: sourceType === 'pdf' ? 20 : 50,
        rowDirection: sourceType === 'pdf' ? 'top-down' : 'bottom-up',
      }),
      counters: sanitizeCounters(req.body?.counters, {
        ...DEFAULT_COUNTERS,
        targetRows: null,
        targetStitches: null,
      }),
      notes: sanitizeNotes(req.body?.notes),
      updatedAt: now,
    };

    await savePatternBinary(patternId, fileBuf);
    await persistStore((s) => {
      s.patterns[patternId] = meta;
      s.states[stateKey(currentUser.id, patternId)] = initialState;
      const u = s.users[currentUser.id];
      if (u) u.lastActivePatternId = patternId;
    });

    res.status(201).json({
      pattern: {
        id: meta.id,
        name: meta.name,
        sourceType: meta.sourceType,
        mimeType: meta.mimeType,
        pageCount: meta.pageCount,
        isOwner: true,
        ownerUsername: currentUser.username,
        sharedWithUsernames: [],
        isSample: Boolean(meta.isSample),
        currentPage: initialState.currentPage,
        cursor: initialState.cursor,
        counters: initialState.counters,
        notes: initialState.notes,
        updatedAt: now,
      },
    });
  });

  // Stream pattern binary file
  app.get('/api/patterns/:id/file', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const patternId = String(req.params.id || '');
    const store = await loadStore();
    const pattern = store.patterns[patternId];
    if (!pattern || !canAccessPattern(currentUser.id, pattern)) {
      res.status(404).json({ error: 'Pattern not found' });
      return;
    }
    try {
      const buf = await readPatternBinary(patternId);
      res.setHeader('Content-Type', pattern.mimeType || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.send(buf);
    } catch {
      res.status(404).json({ error: 'Pattern binary missing' });
    }
  });

  // Save per-user, per-pattern state (cursor, counters, currentPage, margin notes)
  app.put('/api/patterns/:id/state', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const patternId = String(req.params.id || '');
    const store = await loadStore();
    const pattern = store.patterns[patternId];
    if (!pattern || !canAccessPattern(currentUser.id, pattern)) {
      res.status(404).json({ error: 'Pattern not found' });
      return;
    }

    const existing =
      store.states[stateKey(currentUser.id, patternId)] || defaultStateForUser(currentUser.id, pattern);
    const now = Date.now();
    const nextState: UserPatternStateRecord = {
      userId: currentUser.id,
      patternId,
      currentPage: Math.round(clampNum(req.body?.currentPage, 1, 2000, existing.currentPage)),
      cursor: sanitizeCursor(req.body?.cursor, existing.cursor),
      counters: sanitizeCounters(req.body?.counters, existing.counters),
      notes: req.body?.notes !== undefined ? sanitizeNotes(req.body.notes) : existing.notes,
      updatedAt: now,
    };

    const nextPageCount =
      typeof req.body?.pageCount === 'number' && Number.isFinite(req.body.pageCount)
        ? Math.round(clampNum(req.body.pageCount, 1, 2000, pattern.pageCount))
        : pattern.pageCount;

    await persistStore((s) => {
      s.states[stateKey(currentUser.id, patternId)] = nextState;
      const p = s.patterns[patternId];
      if (p && p.ownerId === currentUser.id && nextPageCount !== p.pageCount) {
        p.pageCount = nextPageCount;
      }
      const u = s.users[currentUser.id];
      if (u) u.lastActivePatternId = patternId;
    });

    res.json({ ok: true, updatedAt: now });
  });

  // Update pattern metadata (rename, share with users)
  app.patch('/api/patterns/:id', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const patternId = String(req.params.id || '');
    const store = await loadStore();
    const pattern = store.patterns[patternId];
    if (!pattern) {
      res.status(404).json({ error: 'Pattern not found' });
      return;
    }
    if (pattern.ownerId !== currentUser.id) {
      res.status(403).json({ error: 'Only the pattern owner can rename or manage sharing.' });
      return;
    }

    let nextName = pattern.name;
    if (typeof req.body?.name === 'string') {
      const trimmed = req.body.name.trim().slice(0, 120);
      if (!trimmed) {
        res.status(400).json({ error: 'Pattern name cannot be empty.' });
        return;
      }
      nextName = trimmed;
    }

    let nextSharedIds = pattern.sharedWithUserIds;
    if (Array.isArray(req.body?.sharedWithUsernames)) {
      const requested = req.body.sharedWithUsernames
        .map((u: unknown) => normalizeUsername(u))
        .filter((u: string) => u.length > 0 && u !== currentUser.username);
      const uniqueNames: string[] = Array.from(new Set<string>(requested));
      const resolvedIds: string[] = [];
      for (const uname of uniqueNames) {
        const match = Object.values(store.users).find((u) => u.username === uname);
        if (!match) {
          res.status(404).json({ error: `User "${uname}" was not found.` });
          return;
        }
        resolvedIds.push(match.id);
      }
      nextSharedIds = resolvedIds;
    }

    const now = Date.now();
    await persistStore((s) => {
      const p = s.patterns[patternId];
      if (!p) return;
      p.name = nextName;
      p.sharedWithUserIds = nextSharedIds;
      p.updatedAt = now;
    });

    const refreshed = await loadStore();
    const updatedPattern = refreshed.patterns[patternId];
    const sharedWithUsernames = updatedPattern.sharedWithUserIds
      .map((uid) => refreshed.users[uid]?.username)
      .filter((n): n is string => Boolean(n));

    res.json({
      ok: true,
      name: updatedPattern.name,
      sharedWithUsernames,
      updatedAt: now,
    });
  });

  // Delete pattern (if owner) or leave shared pattern (if recipient)
  app.delete('/api/patterns/:id', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.authUser!;
    const patternId = String(req.params.id || '');
    const store = await loadStore();
    const pattern = store.patterns[patternId];
    if (!pattern || !canAccessPattern(currentUser.id, pattern)) {
      res.status(404).json({ error: 'Pattern not found' });
      return;
    }

    if (pattern.ownerId === currentUser.id) {
      await deletePatternBinary(patternId);
      await persistStore((s) => {
        delete s.patterns[patternId];
        for (const key of Object.keys(s.states)) {
          if (key.endsWith(`:${patternId}`)) {
            delete s.states[key];
          }
        }
        for (const u of Object.values(s.users)) {
          if (u.lastActivePatternId === patternId) {
            u.lastActivePatternId = null;
          }
        }
      });
    } else {
      await persistStore((s) => {
        const p = s.patterns[patternId];
        if (p) {
          p.sharedWithUserIds = p.sharedWithUserIds.filter((uid) => uid !== currentUser.id);
        }
        delete s.states[stateKey(currentUser.id, patternId)];
        const u = s.users[currentUser.id];
        if (u && u.lastActivePatternId === patternId) {
          u.lastActivePatternId = null;
        }
      });
    }

    res.json({ ok: true });
  });

  const httpServer = http.createServer(app);

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Rowline server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'dev'})`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start Rowline server:', err);
  process.exit(1);
});
