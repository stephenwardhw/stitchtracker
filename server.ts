import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import type {
  BookDewarpConfig,
  BookDewarpPoint,
  CounterBgOpacity,
  CounterState,
  CounterSurfaceColor,
  CursorColor,
  CursorState,
  CustomGridData,
  CustomGridStampData,
  DrawingStroke,
  ExtraCounterColor,
  ExtraCounterItem,
  ImageCropRect,
  KnittingProject,
  LibraryFolder,
  PatternNote,
  PlacePinState,
  ProjectPatternStateSnapshot,
  RowDirection,
  TapCountDirection,
  UserPreferences,
  UserRole,
} from './src/types/pattern.ts';
import { DEFAULT_USER_PREFERENCES } from './src/types/pattern.ts';
import {
  adminUpdateUser,
  claimInitialAdminForUser,
  createKnittingProject,
  createLibraryFolder,
  createPatternWithState,
  createUser,
  createUserSession,
  DatabaseUnavailableError,
  deleteKnittingProject,
  deleteLibraryFolder,
  deleteOrLeavePattern,
  deleteUserCascade,
  deleteUserSessionByTokenHash,
  deleteUserSessionsForUser,
  findUserById,
  findUserByUsername,
  findUserSessionByTokenHash,
  getAccessiblePatternForUser,
  getAdminUserSummaryById,
  getAuthStatusCounts,
  getKnittingProjectById,
  getPatternMetaById,
  listAccessiblePatternsForUser,
  listAdminUsersWithStats,
  listKnittingProjects,
  listLibraryFolders,
  listUserDirectory,
  readPatternBinary,
  readPatternGridData,
  saveProjectPatternState,
  saveUserPatternState,
  saveUserResetToken,
  setUserLastActivePattern,
  setUserLastActiveProject,
  setUserPatternFolder,
  setUserPinnedPatterns,
  setUserPreferences,
  touchUserPatternAccess,
  touchUserSession,
  updateKnittingProjectMeta,
  updateLibraryFolder,
  updatePatternFileBinary,
  updatePatternGridContent,
  updatePatternMetadata,
  updatePatternThumbnail,
  updateUserPasswordAndBumpVersion,
  type PatternMetadataRecord,
  type UserPatternStateRecord,
  type UserRecord,
} from './server/store.ts';
import {
  getAdminNetworkConfig,
  getClientIp,
  getRawSocketIp,
  guardAdminPageRequest,
  isAdminRoutePath,
  isRequestAllowedForAdmin,
  requireAdminNetwork,
  sanitizeLogValue,
  sanitizeRequestUrl,
} from './server/adminNetwork.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = 'rowline_session';
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 days persistent until logout
const SESSION_SLIDING_THRESHOLD_MS = 300 * 24 * 60 * 60 * 1000;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_THUMBNAIL_BYTES = 350 * 1024; // 350 KB
const MAX_PAGE_THUMBNAIL_BYTES = 180 * 1024; // 180 KB per page thumbnail

const DEFAULT_CURSOR: CursorState = {
  xPercent: 48,
  yPercent: 68,
  showHorizontal: true,
  showVertical: true,
  lineOpacity: 90,
  showCenterLine: true,
  locked: false,
  tuningLocked: false,
  stepYPercent: 3.1,
  stepXPercent: 4.0,
  bandHeightPercent: 2.6,
  bandWidthPercent: 2.4,
  linkRowToCursor: true,
  linkStitchToCursor: false,
  rowDirection: 'bottom-up',
  color: 'amber',
  imageCrop: null,
  pageCrops: null,
  pageThumbnails: null,
  pin: null,
  zoom: 1,
  drawings: [],
};

const DEFAULT_COUNTERS: CounterState = {
  rowCount: 1,
  targetRows: 20,
  rowTapDirection: 'up',
  rowColor: 'teal',
  rowBgOpacity: 15,
  stitchCount: 1,
  targetStitches: 16,
  stitchTapDirection: 'up',
  stitchColor: 'slate',
  stitchBgOpacity: 15,
  repeatCount: 1,
  repeatLabel: 'Cable Repeat',
  repeatTarget: 8,
  repeatTapDirection: 'up',
  repeatColor: 'slate',
  repeatBgOpacity: 15,
  extraCounters: [],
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

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto');
  return typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https';
}

function applySessionCookieHeader(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'Path=/', `Max-Age=${maxAgeSec}`, 'HttpOnly'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

async function issueSessionCookie(
  req: Request,
  res: Response,
  userId: string,
  tokenVersion: number
): Promise<void> {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  await createUserSession(tokenHash, userId, tokenVersion, expiresAt);
  applySessionCookieHeader(req, res, token);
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

async function resolveSessionUser(req: Request, res: Response): Promise<UserRecord | null> {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token || token.length < 16 || token.length > 512) return null;

  const tokenHash = hashSessionToken(token);
  const session = await findUserSessionByTokenHash(tokenHash);
  if (!session) {
    clearSessionCookie(req, res);
    return null;
  }

  const now = Date.now();
  if (
    session.expiresAt <= now ||
    (session.user.tokenVersion ?? 0) !== session.tokenVersion
  ) {
    await deleteUserSessionByTokenHash(tokenHash).catch(() => {});
    clearSessionCookie(req, res);
    return null;
  }

  // Sliding refresh once enough time has elapsed so active users stay signed in until logout
  if (session.expiresAt - now < SESSION_SLIDING_THRESHOLD_MS) {
    const nextExpiry = now + SESSION_TTL_MS;
    await touchUserSession(tokenHash, nextExpiry).catch(() => {});
    applySessionCookieHeader(req, res, token);
  }

  return session.user;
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

function sanitizeDewarpPoint(raw: unknown, fallback: BookDewarpPoint): BookDewarpPoint {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback };
  }
  const pt = raw as Partial<BookDewarpPoint>;
  return {
    x: Number(clampNum(pt.x, 0, 100, fallback.x).toFixed(2)),
    y: Number(clampNum(pt.y, 0, 100, fallback.y).toFixed(2)),
  };
}

function sanitizeBookDewarp(raw: unknown): BookDewarpConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Partial<BookDewarpConfig>;
  const tl = sanitizeDewarpPoint(obj.tl, { x: 0, y: 0 });
  const tr = sanitizeDewarpPoint(obj.tr, { x: 100, y: 0 });
  const br = sanitizeDewarpPoint(obj.br, { x: 100, y: 100 });
  const bl = sanitizeDewarpPoint(obj.bl, { x: 0, y: 100 });
  const topCurve = Number(clampNum(obj.topCurve, -30, 30, 0).toFixed(2));
  const bottomCurve = Number(clampNum(obj.bottomCurve, -30, 30, 0).toFixed(2));
  const leftCurve = Number(clampNum(obj.leftCurve, -30, 30, 0).toFixed(2));
  const rightCurve = Number(clampNum(obj.rightCurve, -30, 30, 0).toFixed(2));
  const eps = 0.15;
  const isIdentity =
    Math.abs(tl.x) <= eps &&
    Math.abs(tl.y) <= eps &&
    Math.abs(tr.x - 100) <= eps &&
    Math.abs(tr.y) <= eps &&
    Math.abs(br.x - 100) <= eps &&
    Math.abs(br.y - 100) <= eps &&
    Math.abs(bl.x) <= eps &&
    Math.abs(bl.y - 100) <= eps &&
    Math.abs(topCurve) <= eps &&
    Math.abs(bottomCurve) <= eps &&
    Math.abs(leftCurve) <= eps &&
    Math.abs(rightCurve) <= eps;
  if (isIdentity) return null;
  return { tl, tr, br, bl, topCurve, bottomCurve, leftCurve, rightCurve };
}

function normalizeQuarterTurnRotation(raw: unknown): 0 | 90 | 180 | 270 {
  if (raw === 90 || raw === 180 || raw === 270) return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const normalized = ((Math.round(raw / 90) * 90) % 360 + 360) % 360;
    if (normalized === 90 || normalized === 180 || normalized === 270) return normalized;
  }
  return 0;
}

function sanitizeImageCrop(
  raw: unknown,
  fallback: ImageCropRect | null | undefined
): ImageCropRect | null {
  if (raw === null) return null;
  if (raw === undefined) return fallback ?? null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return fallback ?? null;
  const obj = raw as Partial<ImageCropRect>;
  const xPercent = Number(clampNum(obj.xPercent, 0, 95, 0).toFixed(2));
  const yPercent = Number(clampNum(obj.yPercent, 0, 95, 0).toFixed(2));
  const widthPercent = Number(clampNum(obj.widthPercent, 5, 100 - xPercent, 100 - xPercent).toFixed(2));
  const heightPercent = Number(clampNum(obj.heightPercent, 5, 100 - yPercent, 100 - yPercent).toFixed(2));
  const rotationDeg = Number(clampNum(obj.rotationDeg, -45, 45, 0).toFixed(2));
  const rotate90 = normalizeQuarterTurnRotation(obj.rotate90);
  const flipHorizontal = obj.flipHorizontal === true;
  const flipVertical = obj.flipVertical === true;
  const dewarp = sanitizeBookDewarp(obj.dewarp);
  const hasRotation = Math.abs(rotationDeg) >= 0.05;
  if (
    !hasRotation &&
    rotate90 === 0 &&
    !flipHorizontal &&
    !flipVertical &&
    !dewarp &&
    xPercent <= 0.1 &&
    yPercent <= 0.1 &&
    widthPercent >= 99.8 &&
    heightPercent >= 99.8
  ) {
    return null;
  }
  const out: ImageCropRect = { xPercent, yPercent, widthPercent, heightPercent };
  if (hasRotation) out.rotationDeg = rotationDeg;
  if (rotate90 !== 0) out.rotate90 = rotate90;
  if (flipHorizontal) out.flipHorizontal = true;
  if (flipVertical) out.flipVertical = true;
  if (dewarp) out.dewarp = dewarp;
  return out;
}

function sanitizePageCrops(
  raw: unknown,
  fallback: Record<string, ImageCropRect> | null | undefined
): Record<string, ImageCropRect> | null {
  if (raw === null) return null;
  if (raw === undefined) return fallback ?? null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return fallback ?? null;
  const out: Record<string, ImageCropRect> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 2000);
  for (const [key, val] of entries) {
    if (!/^[1-9]\d{0,3}$/.test(key)) continue;
    const pageNum = parseInt(key, 10);
    if (pageNum < 1 || pageNum > 2000) continue;
    const cleaned = sanitizeImageCrop(val, null);
    if (cleaned) {
      out[String(pageNum)] = cleaned;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function sanitizePlacePin(
  raw: unknown,
  fallback: PlacePinState | null | undefined
): PlacePinState | null {
  if (raw === null) return null;
  if (raw === undefined) return fallback ?? null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return fallback ?? null;
  const obj = raw as Partial<PlacePinState>;
  return {
    xPercent: Number(clampNum(obj.xPercent, 0, 100, 50).toFixed(2)),
    yPercent: Number(clampNum(obj.yPercent, 0, 100, 50).toFixed(2)),
    visible: typeof obj.visible === 'boolean' ? obj.visible : true,
  };
}

function sanitizePageThumbnails(
  raw: unknown,
  fallback: Record<string, string> | null | undefined
): Record<string, string> | null {
  if (raw === null) return null;
  if (raw === undefined) return fallback ?? null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return fallback ?? null;
  const out: Record<string, string> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 100);
  for (const [key, val] of entries) {
    if (!/^[1-9]\d{0,3}$/.test(key)) continue;
    const pageNum = parseInt(key, 10);
    if (pageNum < 1 || pageNum > 2000 || typeof val !== 'string') continue;
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(val.trim());
    if (!match) continue;
    const cleanB64 = match[2].replace(/\s+/g, '');
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length === 0 || buf.length > MAX_PAGE_THUMBNAIL_BYTES) continue;
    out[String(pageNum)] = `data:image/${match[1].toLowerCase()};base64,${buf.toString('base64')}`;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function sanitizeDrawings(
  raw: unknown,
  fallback: DrawingStroke[] | undefined
): DrawingStroke[] {
  if (raw === undefined) return fallback ?? [];
  if (!Array.isArray(raw)) return [];
  const out: DrawingStroke[] = [];
  for (const item of raw.slice(0, 1000)) {
    if (!item || typeof item !== 'object') continue;
    const st = item as Partial<DrawingStroke>;
    if (!Array.isArray(st.points) || st.points.length === 0) continue;
    const color =
      typeof st.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(st.color.trim())
        ? st.color.trim().toLowerCase()
        : '#ef4444';
    const points: Array<{ x: number; y: number }> = [];
    for (const pt of st.points.slice(0, 800)) {
      if (!pt || typeof pt !== 'object') continue;
      const p = pt as { x?: unknown; y?: unknown };
      if (typeof p.x !== 'number' || typeof p.y !== 'number') continue;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      points.push({
        x: Number(clampNum(p.x, 0, 100, 0).toFixed(2)),
        y: Number(clampNum(p.y, 0, 100, 0).toFixed(2)),
      });
    }
    if (points.length === 0) continue;
    out.push({
      id: typeof st.id === 'string' && st.id.length > 0 && st.id.length <= 80 ? st.id : crypto.randomUUID(),
      pageNumber: Math.round(clampNum(st.pageNumber, 1, 2000, 1)),
      color,
      widthPercent: Number(clampNum(st.widthPercent, 0.15, 3, 0.45).toFixed(2)),
      points,
    });
  }
  return out;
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
    lineOpacity: Math.round(clampNum(src.lineOpacity, 0, 100, fallback.lineOpacity ?? 90)),
    showCenterLine:
      typeof src.showCenterLine === 'boolean'
        ? src.showCenterLine
        : (fallback.showCenterLine ?? true),
    locked: typeof src.locked === 'boolean' ? src.locked : fallback.locked,
    tuningLocked: typeof src.tuningLocked === 'boolean' ? src.tuningLocked : (fallback.tuningLocked ?? false),
    stepYPercent: clampNum(src.stepYPercent, 0.1, 50, fallback.stepYPercent),
    stepXPercent: clampNum(src.stepXPercent, 0.1, 50, fallback.stepXPercent),
    bandHeightPercent: clampNum(src.bandHeightPercent, 0.2, 25, fallback.bandHeightPercent),
    bandWidthPercent: clampNum(
      src.bandWidthPercent,
      0.2,
      25,
      fallback.bandWidthPercent ?? DEFAULT_CURSOR.bandWidthPercent
    ),
    linkRowToCursor: typeof src.linkRowToCursor === 'boolean' ? src.linkRowToCursor : fallback.linkRowToCursor,
    linkStitchToCursor:
      typeof src.linkStitchToCursor === 'boolean' ? src.linkStitchToCursor : fallback.linkStitchToCursor,
    rowDirection: validDirs.includes(src.rowDirection as RowDirection)
      ? (src.rowDirection as RowDirection)
      : fallback.rowDirection,
    color: validColors.includes(src.color as CursorColor) ? (src.color as CursorColor) : fallback.color,
    imageCrop: sanitizeImageCrop(src.imageCrop, fallback.imageCrop),
    pageCrops: sanitizePageCrops(src.pageCrops, fallback.pageCrops),
    pageThumbnails: sanitizePageThumbnails(src.pageThumbnails, fallback.pageThumbnails),
    pin: sanitizePlacePin(src.pin, fallback.pin),
    zoom: Number(clampNum(src.zoom, 0.5, 3, fallback.zoom ?? 1).toFixed(2)),
    drawings: sanitizeDrawings(src.drawings, fallback.drawings),
  };
}

function sanitizeTapDirection(raw: unknown, fallback: TapCountDirection = 'up'): TapCountDirection {
  return raw === 'down' ? 'down' : raw === 'up' ? 'up' : fallback;
}

const VALID_COUNTER_SURFACE_COLORS: CounterSurfaceColor[] = [
  'slate',
  'teal',
  'amber',
  'sky',
  'rose',
  'violet',
  'emerald',
];

function sanitizeCounterSurfaceColor(
  raw: unknown,
  fallback: CounterSurfaceColor
): CounterSurfaceColor {
  return VALID_COUNTER_SURFACE_COLORS.includes(raw as CounterSurfaceColor)
    ? (raw as CounterSurfaceColor)
    : fallback;
}

const VALID_COUNTER_BG_OPACITIES: CounterBgOpacity[] = [15, 35, 65, 90];

function sanitizeCounterBgOpacity(raw: unknown, fallback: CounterBgOpacity = 15): CounterBgOpacity {
  return VALID_COUNTER_BG_OPACITIES.includes(raw as CounterBgOpacity)
    ? (raw as CounterBgOpacity)
    : fallback;
}

function sanitizeExtraCounters(raw: unknown, fallback: ExtraCounterItem[]): ExtraCounterItem[] {
  if (!Array.isArray(raw)) return fallback;
  const validColors: ExtraCounterColor[] = ['teal', 'amber', 'sky', 'rose', 'violet', 'emerald'];
  const out: ExtraCounterItem[] = [];
  for (const item of raw.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const ec = item as Partial<ExtraCounterItem>;
    const desc = typeof ec.description === 'string' ? ec.description.trim().slice(0, 160) : '';
    out.push({
      id: typeof ec.id === 'string' && ec.id.length > 0 && ec.id.length <= 80 ? ec.id : crypto.randomUUID(),
      label: typeof ec.label === 'string' ? ec.label.trim().slice(0, 48) || 'Counter' : 'Counter',
      description: desc,
      count: Math.round(clampNum(ec.count, 0, 100000, 0)),
      target:
        ec.target === null
          ? null
          : typeof ec.target === 'number' && Number.isFinite(ec.target)
          ? Math.round(clampNum(ec.target, 1, 100000, 1))
          : null,
      color: validColors.includes(ec.color as ExtraCounterColor) ? (ec.color as ExtraCounterColor) : 'teal',
      bgOpacity: sanitizeCounterBgOpacity(ec.bgOpacity, 15),
      showDescription: typeof ec.showDescription === 'boolean' ? ec.showDescription : Boolean(desc),
      tapDirection: sanitizeTapDirection(ec.tapDirection, 'up'),
    });
  }
  return out;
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
    rowTapDirection: sanitizeTapDirection(src.rowTapDirection, fallback.rowTapDirection ?? 'up'),
    rowColor: sanitizeCounterSurfaceColor(src.rowColor, fallback.rowColor ?? 'teal'),
    rowBgOpacity: sanitizeCounterBgOpacity(src.rowBgOpacity, fallback.rowBgOpacity ?? 15),
    stitchCount: Math.round(clampNum(src.stitchCount, 0, 100000, fallback.stitchCount)),
    targetStitches:
      src.targetStitches === null
        ? null
        : typeof src.targetStitches === 'number' && Number.isFinite(src.targetStitches)
        ? Math.round(clampNum(src.targetStitches, 1, 100000, 1))
        : fallback.targetStitches,
    stitchTapDirection: sanitizeTapDirection(src.stitchTapDirection, fallback.stitchTapDirection ?? 'up'),
    stitchColor: sanitizeCounterSurfaceColor(src.stitchColor, fallback.stitchColor ?? 'slate'),
    stitchBgOpacity: sanitizeCounterBgOpacity(src.stitchBgOpacity, fallback.stitchBgOpacity ?? 15),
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
    repeatTapDirection: sanitizeTapDirection(src.repeatTapDirection, fallback.repeatTapDirection ?? 'up'),
    repeatColor: sanitizeCounterSurfaceColor(src.repeatColor, fallback.repeatColor ?? 'slate'),
    repeatBgOpacity: sanitizeCounterBgOpacity(src.repeatBgOpacity, fallback.repeatBgOpacity ?? 15),
    extraCounters: sanitizeExtraCounters(src.extraCounters, fallback.extraCounters || []),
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

function sanitizeThumbnailDataUrl(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Thumbnail must be an image data URL.' };
  }
  const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw.trim());
  if (!match) {
    return { ok: false, error: 'Thumbnail must be a valid PNG, JPEG, WebP, or GIF image.' };
  }
  const subtype = match[1].toLowerCase();
  const cleanB64 = match[2].replace(/\s+/g, '');
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0 || buf.length > MAX_THUMBNAIL_BYTES) {
    return { ok: false, error: 'Thumbnail image must be smaller than 350 KB.' };
  }
  return { ok: true, value: `data:image/${subtype};base64,${buf.toString('base64')}` };
}

const MAX_GRID_DATA_BYTES = 2 * 1024 * 1024; // 2 MB

function sanitizeGridData(
  raw: unknown
): { ok: true; value: CustomGridData | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Grid pattern data must be an object.' };
  }
  const obj = raw as Record<string, unknown>;
  const rows = Math.round(clampNum(obj.rows, 1, 80, 0));
  const cols = Math.round(clampNum(obj.cols, 1, 60, 0));
  if (rows < 1 || rows > 80 || cols < 1 || cols > 60) {
    return { ok: false, error: 'Grid dimensions must be between 1×1 and 80×60.' };
  }

  const showNumbers = obj.showNumbers !== false;
  const customStamps: CustomGridStampData[] = [];
  if (Array.isArray(obj.customStamps)) {
    for (const entry of obj.customStamps.slice(0, 64)) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const id = typeof item.id === 'string' ? item.id.trim().slice(0, 80) : '';
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 48) : 'Stitch Image';
      if (!id || typeof item.dataUrl !== 'string') continue;
      const imgCheck = sanitizeThumbnailDataUrl(item.dataUrl);
      if (!imgCheck.ok || !imgCheck.value) {
        return { ok: false, error: `Invalid uploaded stitch image "${name || id}".` };
      }
      customStamps.push({
        id,
        name: name || 'Stitch Image',
        dataUrl: imgCheck.value,
        isBuiltin: false,
      });
    }
  }

  const cleanCells: Record<string, string> = {};
  if (obj.cells && typeof obj.cells === 'object' && !Array.isArray(obj.cells)) {
    const entries = Object.entries(obj.cells as Record<string, unknown>).slice(0, rows * cols);
    for (const [key, val] of entries) {
      if (typeof val !== 'string' || !val.trim()) continue;
      const match = /^(\d+),(\d+)$/.exec(key);
      if (!match) continue;
      const r = Number(match[1]);
      const c = Number(match[2]);
      if (r >= 0 && r < rows && c >= 0 && c < cols) {
        cleanCells[`${r},${c}`] = val.trim().slice(0, 80);
      }
    }
  }

  const sanitized: CustomGridData = {
    version: 1,
    rows,
    cols,
    showNumbers,
    cells: cleanCells,
    customStamps,
  };

  const jsonLen = Buffer.byteLength(JSON.stringify(sanitized), 'utf8');
  if (jsonLen > MAX_GRID_DATA_BYTES) {
    return { ok: false, error: 'Custom grid data exceeds 2 MB limit.' };
  }

  return { ok: true, value: sanitized };
}

function sanitizeUserPreferences(
  raw: unknown,
  fallback: UserPreferences = DEFAULT_USER_PREFERENCES
): UserPreferences {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<UserPreferences>) : {};
  const validCursorColors: CursorColor[] = ['amber', 'sky', 'teal', 'rose'];
  const validPageSizes = ['auto', 'letter', 'a4', 'legal', 'tabloid'] as const;
  const validMargins = ['narrow', 'standard', 'wide'] as const;

  return {
    theme: src.theme === 'dark' ? 'dark' : src.theme === 'light' ? 'light' : fallback.theme,
    uiScale: Number(clampNum(src.uiScale, 0.75, 1.35, fallback.uiScale).toFixed(2)),
    rightRailMode:
      src.rightRailMode === 'notes'
        ? 'notes'
        : src.rightRailMode === 'counters'
        ? 'counters'
        : src.rightRailMode === 'split'
        ? 'split'
        : fallback.rightRailMode,
    countersCollapsed:
      typeof src.countersCollapsed === 'boolean' ? src.countersCollapsed : fallback.countersCollapsed,
    notesCollapsed:
      typeof src.notesCollapsed === 'boolean' ? src.notesCollapsed : fallback.notesCollapsed,
    showCursorTuning:
      typeof src.showCursorTuning === 'boolean' ? src.showCursorTuning : fallback.showCursorTuning,
    showNoteMarkers:
      typeof src.showNoteMarkers === 'boolean' ? src.showNoteMarkers : fallback.showNoteMarkers,
    focusMode:
      typeof src.focusMode === 'boolean' ? src.focusMode : Boolean(fallback.focusMode),
    showStitchCounter:
      typeof src.showStitchCounter === 'boolean' ? src.showStitchCounter : fallback.showStitchCounter,
    showStitchLine:
      typeof src.showStitchLine === 'boolean' ? src.showStitchLine : fallback.showStitchLine,
    defaultCounterBgOpacity: sanitizeCounterBgOpacity(
      src.defaultCounterBgOpacity,
      fallback.defaultCounterBgOpacity
    ),
    defaultRowColor: sanitizeCounterSurfaceColor(src.defaultRowColor, fallback.defaultRowColor),
    defaultStitchColor: sanitizeCounterSurfaceColor(src.defaultStitchColor, fallback.defaultStitchColor),
    defaultRepeatColor: sanitizeCounterSurfaceColor(src.defaultRepeatColor, fallback.defaultRepeatColor),
    defaultTapDirection: sanitizeTapDirection(src.defaultTapDirection, fallback.defaultTapDirection),
    defaultCursorColor:
      typeof src.defaultCursorColor === 'string' && validCursorColors.includes(src.defaultCursorColor)
        ? src.defaultCursorColor
        : fallback.defaultCursorColor,
    defaultLineOpacity: Math.round(clampNum(src.defaultLineOpacity, 0, 100, fallback.defaultLineOpacity)),
    defaultShowCenterLine:
      typeof src.defaultShowCenterLine === 'boolean'
        ? src.defaultShowCenterLine
        : fallback.defaultShowCenterLine,
    defaultRowDirection:
      src.defaultRowDirection === 'bottom-up' ||
      src.defaultRowDirection === 'top-down' ||
      src.defaultRowDirection === 'auto'
        ? src.defaultRowDirection
        : fallback.defaultRowDirection,
    defaultLinkRowToCursor:
      typeof src.defaultLinkRowToCursor === 'boolean'
        ? src.defaultLinkRowToCursor
        : fallback.defaultLinkRowToCursor,
    defaultPdfPageSize: validPageSizes.includes(src.defaultPdfPageSize as (typeof validPageSizes)[number])
      ? (src.defaultPdfPageSize as UserPreferences['defaultPdfPageSize'])
      : fallback.defaultPdfPageSize,
    defaultPdfMarginWidth: validMargins.includes(src.defaultPdfMarginWidth as (typeof validMargins)[number])
      ? (src.defaultPdfMarginWidth as UserPreferences['defaultPdfMarginWidth'])
      : fallback.defaultPdfMarginWidth,
  };
}

function parsePinnedPatternEntry(raw: string): { canonical: string; patternId: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const pageMatch = /^([a-zA-Z0-9_-]{4,80})#page=([1-9]\d{0,3})$/.exec(trimmed);
  if (pageMatch) {
    const pageNum = parseInt(pageMatch[2], 10);
    if (pageNum < 1 || pageNum > 2000) return null;
    return { canonical: `${pageMatch[1]}#page=${pageNum}`, patternId: pageMatch[1] };
  }
  if (/^[a-zA-Z0-9_-]{4,80}$/.test(trimmed)) {
    return { canonical: trimmed, patternId: trimmed };
  }
  return null;
}

function sanitizeProjectStateSnapshot(
  raw: unknown,
  fallback?: ProjectPatternStateSnapshot
): ProjectPatternStateSnapshot {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<ProjectPatternStateSnapshot>) : {};
  return {
    currentPage: Math.round(clampNum(src.currentPage, 1, 2000, fallback?.currentPage ?? 1)),
    cursor: sanitizeCursor(src.cursor, fallback?.cursor ?? DEFAULT_CURSOR),
    counters: sanitizeCounters(src.counters, fallback?.counters ?? DEFAULT_COUNTERS),
    notes: src.notes !== undefined ? sanitizeNotes(src.notes) : (fallback?.notes ?? []),
    updatedAt: typeof src.updatedAt === 'number' && Number.isFinite(src.updatedAt) ? src.updatedAt : Date.now(),
  };
}

function sanitizePinnedList(rawIds: unknown, accessibleSet: Set<string>): string[] {
  if (!Array.isArray(rawIds)) return [];
  const seen = new Set<string>();
  const validIds: string[] = [];
  for (const rawId of rawIds.slice(0, 80)) {
    if (typeof rawId !== 'string') continue;
    const parsed = parsePinnedPatternEntry(rawId);
    if (!parsed || seen.has(parsed.canonical) || !accessibleSet.has(parsed.patternId)) continue;
    seen.add(parsed.canonical);
    validIds.push(parsed.canonical);
  }
  return validIds;
}

function publicUser(user: UserRecord) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    lastActivePatternId: user.lastActivePatternId,
    lastActiveProjectId: user.lastActiveProjectId ?? null,
    pinnedPatternIds: user.pinnedPatternIds ?? [],
    preferences: sanitizeUserPreferences(user.preferences, DEFAULT_USER_PREFERENCES),
    createdAt: user.createdAt,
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

function asyncRoute(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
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

const requireAuth = asyncRoute(
  async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    const user = await resolveSessionUser(req, res);
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    req.authUser = user;
    next();
  }
);

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

async function createApp() {
  const app = express();
  const adminNetConfig = getAdminNetworkConfig();
  app.set('trust proxy', adminNetConfig.trustProxy);
  if (adminNetConfig.enabled) {
    console.log(
      `[AdminNetwork] /admin restricted to ${adminNetConfig.cidrs.length} allowed IP/CIDR entr${adminNetConfig.cidrs.length === 1 ? 'y' : 'ies'} (TRUST_PROXY=${JSON.stringify(adminNetConfig.trustProxy)})`
    );
  } else {
    console.log('[AdminNetwork] /admin VPN IP restriction disabled via ADMIN_VPN_RESTRICT_ENABLED=false');
  }

  const requestLogEnv = process.env.REQUEST_LOG_ENABLED?.trim().toLowerCase();
  const requestLogEnabled = !['false', '0', 'no', 'off'].includes(requestLogEnv || '');
  if (requestLogEnabled) {
    app.use((req, res, next) => {
      const startNs = process.hrtime.bigint();
      const requestPath = req.path || '';
      const requestUrl = req.originalUrl || req.url;
      res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
        const clientIp = sanitizeLogValue(getClientIp(req) || 'unknown', 100);
        const socketIp = sanitizeLogValue(getRawSocketIp(req) || 'unknown', 100);
        const xffHeader = req.get('x-forwarded-for');
        const safeUrl = sanitizeRequestUrl(requestUrl);
        const method = sanitizeLogValue(req.method || 'GET', 16);
        const parts = [
          `[HTTP] ${method} ${safeUrl} ${res.statusCode} ${Math.round(durationMs)}ms`,
          `ip=${clientIp}`,
        ];
        if (socketIp && socketIp !== clientIp) {
          parts.push(`socket=${socketIp}`);
        }
        if (xffHeader) {
          parts.push(`xff="${sanitizeLogValue(xffHeader, 200)}"`);
        }
        const pathLower = requestPath.toLowerCase();
        if (
          isAdminRoutePath(requestPath) ||
          pathLower === '/api/admin' ||
          pathLower.startsWith('/api/admin/') ||
          pathLower === '/api/auth/me'
        ) {
          parts.push(`adminAllowed=${isRequestAllowedForAdmin(req)}`);
        }
        console.log(parts.join(' '));
      });
      next();
    });
  }

  app.use('/api', express.json({ limit: '36mb' }));
  app.use('/api', requireCsrf);
  app.use('/api/admin', requireAdminNetwork);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Current authenticated user + admin presence status
  app.get(
    '/api/auth/me',
    asyncRoute(async (req: AuthedRequest, res) => {
      const { adminCount } = await getAuthStatusCounts();
      const hasAdmin = adminCount > 0;
      const requiresSetupCode = Boolean(process.env.ADMIN_SETUP_CODE?.trim());
      const adminNetworkAllowed = isRequestAllowedForAdmin(req);

      const user = await resolveSessionUser(req, res);
      if (!user) {
        res.json({ user: null, hasAdmin, requiresSetupCode, adminNetworkAllowed });
        return;
      }
      res.json({ user: publicUser(user), hasAdmin, requiresSetupCode, adminNetworkAllowed });
    })
  );

  // Register a new user account (first user becomes administrator automatically when no setup code restricts it)
  app.post(
    '/api/auth/register',
    asyncRoute(async (req, res) => {
      const username = normalizeUsername(req.body?.username);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const displayNameRaw =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';

      if (!isValidUsername(username)) {
        res.status(400).json({
          error:
            'Username must be 2–32 characters using letters, numbers, dots, underscores, or hyphens.',
        });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
        return;
      }

      const displayName = displayNameRaw.slice(0, 48) || username;
      const existing = await findUserByUsername(username);
      if (existing) {
        res.status(409).json({ error: 'That username is already taken.' });
        return;
      }

      const { totalUsers } = await getAuthStatusCounts();
      const isFirstAccount = totalUsers === 0;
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

      await createUser(user);
      await issueSessionCookie(req, res, user.id, user.tokenVersion);
      res.status(201).json({ user: publicUser(user) });
    })
  );

  // Sign in existing user
  app.post(
    '/api/auth/login',
    asyncRoute(async (req, res) => {
      const username = normalizeUsername(req.body?.username);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!username || !password) {
        res.status(400).json({ error: 'Enter both username and password.' });
        return;
      }

      const user = await findUserByUsername(username);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      await issueSessionCookie(req, res, user.id, user.tokenVersion ?? 0);
      res.json({ user: publicUser(user) });
    })
  );

  // Change password for the currently signed-in account
  app.post(
    '/api/auth/change-password',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      if (!currentPassword || !verifyPassword(currentPassword, currentUser.passwordHash)) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
        return;
      }

      const updated = await updateUserPasswordAndBumpVersion(
        currentUser.id,
        hashPassword(newPassword)
      );
      if (!updated) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      await deleteUserSessionsForUser(updated.id);
      await issueSessionCookie(req, res, updated.id, updated.tokenVersion);
      res.json({ ok: true, user: publicUser(updated) });
    })
  );

  // Reset password using an admin-issued single-use reset code
  app.post(
    '/api/auth/reset-password',
    asyncRoute(async (req, res) => {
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

      const user = await findUserByUsername(username);
      const isExpired = !user?.resetTokenExpiresAt || user.resetTokenExpiresAt <= Date.now();
      if (!user || isExpired || !verifyResetCode(resetCode, user.resetTokenHash)) {
        res.status(400).json({ error: 'Invalid or expired reset code, or account not found.' });
        return;
      }

      const updated = await updateUserPasswordAndBumpVersion(user.id, hashPassword(newPassword));
      if (!updated) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      await deleteUserSessionsForUser(updated.id);
      await issueSessionCookie(req, res, updated.id, updated.tokenVersion);
      res.json({ ok: true, user: publicUser(updated) });
    })
  );

  // Sign out
  app.post(
    '/api/auth/logout',
    asyncRoute(async (req, res) => {
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies[SESSION_COOKIE];
      if (token) {
        await deleteUserSessionByTokenHash(hashSessionToken(token)).catch(() => {});
      }
      clearSessionCookie(req, res);
      res.json({ ok: true });
    })
  );

  // One-time bootstrap to claim initial admin access only when zero admins exist in the database
  app.post(
    '/api/admin/bootstrap',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const expectedSetupCode = process.env.ADMIN_SETUP_CODE?.trim();
      if (expectedSetupCode) {
        const provided = typeof req.body?.setupCode === 'string' ? req.body.setupCode.trim() : '';
        if (!provided || !timingSafeStringMatch(provided, expectedSetupCode)) {
          res.status(403).json({ error: 'Invalid administrator setup code.' });
          return;
        }
      }

      const outcome = await claimInitialAdminForUser(currentUser.id);
      if (outcome === 'already_has_admin') {
        res.status(403).json({ error: 'An administrator account already exists.' });
        return;
      }
      if (outcome === 'not_found') {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const refreshed = await findUserById(currentUser.id);
      res.json({ user: publicUser(refreshed || { ...currentUser, role: 'admin' }) });
    })
  );

  // Admin: list all user accounts + workspace summary
  app.get(
    '/api/admin/users',
    requireAuth,
    requireAdmin,
    asyncRoute(async (_req: AuthedRequest, res) => {
      const { users, totalPatterns } = await listAdminUsersWithStats();
      res.json({
        users,
        stats: {
          totalUsers: users.length,
          adminCount: users.filter((u) => u.role === 'admin').length,
          totalPatterns,
        },
      });
    })
  );

  // Admin: create a new user or administrator account
  app.post(
    '/api/admin/users',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req: AuthedRequest, res) => {
      const username = normalizeUsername(req.body?.username);
      const displayNameRaw =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const role = parseRole(req.body?.role) ?? 'user';

      if (!isValidUsername(username)) {
        res.status(400).json({
          error:
            'Username must be 2–32 characters using letters, numbers, dots, underscores, or hyphens.',
        });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
        return;
      }

      const duplicate = await findUserByUsername(username);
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

      await createUser(newUser);
      const summary = await getAdminUserSummaryById(newUser.id);
      res.status(201).json({
        user: summary ?? {
          id: newUser.id,
          username: newUser.username,
          displayName: newUser.displayName,
          role: newUser.role,
          createdAt: newUser.createdAt,
          lastActivePatternId: null,
          ownedPatternCount: 0,
          sharedPatternCount: 0,
          hasActiveResetCode: false,
          resetTokenExpiresAt: null,
        },
      });
    })
  );

  // Admin: update user display name or role
  app.patch(
    '/api/admin/users/:id',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const targetId = String(req.params.id || '');

      let nextDisplayName: string | undefined;
      if (typeof req.body?.displayName === 'string') {
        const trimmed = req.body.displayName.trim().slice(0, 48);
        if (!trimmed) {
          res.status(400).json({ error: 'Display name cannot be empty.' });
          return;
        }
        nextDisplayName = trimmed;
      }

      let nextRole: UserRole | undefined;
      if (req.body?.role !== undefined) {
        const parsed = parseRole(req.body.role);
        if (!parsed) {
          res.status(400).json({ error: 'Role must be "admin" or "user".' });
          return;
        }
        nextRole = parsed;
      }

      const result = await adminUpdateUser(targetId, {
        displayName: nextDisplayName,
        role: nextRole,
      });
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }
      if (result.status === 'last_admin') {
        res.status(400).json({ error: 'At least one administrator account must remain.' });
        return;
      }

      if (result.roleChanged) {
        await deleteUserSessionsForUser(targetId);
        if (targetId === currentUser.id && result.user) {
          await issueSessionCookie(req, res, currentUser.id, result.user.tokenVersion);
        }
      }

      const summary = await getAdminUserSummaryById(targetId);
      res.json({ user: summary });
    })
  );

  // Admin: generate a single-use password reset code for a user account
  app.post(
    '/api/admin/users/:id/reset-token',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req: AuthedRequest, res) => {
      const targetId = String(req.params.id || '');
      const target = await findUserById(targetId);
      if (!target) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }

      const resetCode = generateResetCode();
      const normalized = normalizeResetCode(resetCode);
      const tokenHash = hashResetCode(normalized);
      const expiresAt = Date.now() + RESET_TOKEN_TTL_MS;

      await saveUserResetToken(targetId, tokenHash, expiresAt);

      res.json({
        username: target.username,
        resetCode,
        expiresAt,
      });
    })
  );

  // Admin: directly set a new temporary password for a user account
  app.post(
    '/api/admin/users/:id/reset-password',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const targetId = String(req.params.id || '');
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
        return;
      }

      const updated = await updateUserPasswordAndBumpVersion(targetId, hashPassword(newPassword));
      if (!updated) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }

      await deleteUserSessionsForUser(targetId);
      if (targetId === currentUser.id) {
        await issueSessionCookie(req, res, currentUser.id, updated.tokenVersion);
      }

      res.json({ ok: true });
    })
  );

  // Admin: delete a user account and clean up their owned patterns and saved state
  app.delete(
    '/api/admin/users/:id',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const targetId = String(req.params.id || '');
      if (targetId === currentUser.id) {
        res.status(400).json({ error: 'You cannot delete your own active administrator account.' });
        return;
      }

      const status = await deleteUserCascade(targetId);
      if (status === 'not_found') {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }
      if (status === 'last_admin') {
        res.status(400).json({ error: 'Cannot delete the last remaining administrator.' });
        return;
      }

      res.json({ ok: true });
    })
  );

  // Minimal directory of usernames for sharing patterns
  app.get(
    '/api/users/directory',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const users = await listUserDirectory(currentUser.id);
      res.json({ users });
    })
  );

  // Remember last active pattern per user across devices
  app.put(
    '/api/auth/active-pattern',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = typeof req.body?.patternId === 'string' ? req.body.patternId : '';
      const accessible = await getAccessiblePatternForUser(patternId, currentUser.id);
      if (!accessible) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }

      const now = Date.now();
      await setUserLastActivePattern(currentUser.id, patternId);
      const baseState = accessible.state || defaultStateForUser(currentUser.id, accessible.pattern);
      await touchUserPatternAccess(currentUser.id, patternId, now, {
        ...baseState,
        updatedAt: accessible.state?.updatedAt ?? now,
        lastAccessedAt: now,
      });
      res.json({ ok: true, lastAccessedAt: now });
    })
  );

  // Save user's pinned patterns (including optional PDF page pins <id>#page=<n>) for the top quick-switch toolbar
  app.put(
    '/api/auth/pinned-patterns',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      if (!Array.isArray(req.body?.patternIds)) {
        res.status(400).json({ error: 'patternIds must be an array.' });
        return;
      }
      const accessible = await listAccessiblePatternsForUser(currentUser.id);
      const accessibleSet = new Set(accessible.map((r) => r.pattern.id));
      const seen = new Set<string>();
      const validIds: string[] = [];
      for (const rawId of req.body.patternIds.slice(0, 80)) {
        if (typeof rawId !== 'string') continue;
        const parsed = parsePinnedPatternEntry(rawId);
        if (!parsed || seen.has(parsed.canonical) || !accessibleSet.has(parsed.patternId)) continue;
        seen.add(parsed.canonical);
        validIds.push(parsed.canonical);
      }

      await setUserPinnedPatterns(currentUser.id, validIds);
      res.json({ ok: true, pinnedPatternIds: validIds });
    })
  );

  // Save user UI & workspace preferences so they restore on next login
  app.put(
    '/api/auth/preferences',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const existing = sanitizeUserPreferences(currentUser.preferences, DEFAULT_USER_PREFERENCES);
      const nextPreferences = sanitizeUserPreferences(req.body?.preferences ?? req.body, existing);
      await setUserPreferences(currentUser.id, nextPreferences);
      res.json({ ok: true, preferences: nextPreferences });
    })
  );

  // List patterns accessible by current user along with their own saved per-pattern state
  app.get(
    '/api/patterns',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const rows = await listAccessiblePatternsForUser(currentUser.id);

      const patterns = rows
        .map(
          ({
            pattern: p,
            ownerUsername,
            ownerDisplayName,
            sharedWithUsernames,
            state: savedState,
          }) => {
            const rawState = savedState || defaultStateForUser(currentUser.id, p);
            const state = {
              ...rawState,
              cursor: sanitizeCursor(rawState.cursor, DEFAULT_CURSOR),
              counters: sanitizeCounters(rawState.counters, DEFAULT_COUNTERS),
            };
            return {
              id: p.id,
              name: p.name,
              sourceType: p.sourceType,
              mimeType: p.mimeType,
              pageCount: p.pageCount,
              thumbnailDataUrl: p.thumbnailDataUrl || null,
              hasGridData: Boolean(p.hasGridData),
              isPublic: Boolean(p.isPublic),
              isOwner: p.ownerId === currentUser.id,
              ownerUsername,
              ownerDisplayName: ownerDisplayName || ownerUsername,
              sharedWithUsernames,
              isSample: Boolean(p.isSample),
              currentPage: state.currentPage,
              cursor: state.cursor,
              counters: state.counters,
              notes: state.notes,
              createdAt: p.createdAt,
              updatedAt: Math.max(p.updatedAt, state.updatedAt),
              lastAccessedAt: savedState
                ? Math.max(savedState.lastAccessedAt ?? 0, savedState.updatedAt)
                : p.ownerId === currentUser.id
                ? p.updatedAt
                : 0,
            };
          }
        )
        .sort((a, b) => (b.lastAccessedAt || b.updatedAt) - (a.lastAccessedAt || a.updatedAt));

      const accessibleSet = new Set(patterns.map((p) => p.id));
      const pinnedPatternIds = (currentUser.pinnedPatternIds ?? []).filter((entry) => {
        const parsed = parsePinnedPatternEntry(entry);
        return Boolean(parsed && accessibleSet.has(parsed.patternId));
      });

      res.json({
        patterns: patterns.map((item) => {
          const match = rows.find((r) => r.pattern.id === item.id);
          return {
            ...item,
            folderId: match?.pattern.folderId ?? null,
          };
        }),
        lastActivePatternId: currentUser.lastActivePatternId || null,
        lastActiveProjectId: currentUser.lastActiveProjectId || null,
        pinnedPatternIds,
      });
    })
  );

  // Upload a new pattern + initial state
  app.post(
    '/api/patterns',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
      const sourceType =
        req.body?.sourceType === 'pdf'
          ? 'pdf'
          : req.body?.sourceType === 'image'
          ? 'image'
          : null;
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

      const thumbCheck = sanitizeThumbnailDataUrl(req.body?.thumbnailDataUrl);
      if (!thumbCheck.ok) {
        res.status(400).json({ error: thumbCheck.error });
        return;
      }

      const gridCheck = sanitizeGridData(req.body?.gridData);
      if (!gridCheck.ok) {
        res.status(400).json({ error: gridCheck.error });
        return;
      }

      const isPublic = Boolean(req.body?.isPublic);
      const gridDataJson = gridCheck.value ? JSON.stringify(gridCheck.value) : null;

      const meta: PatternMetadataRecord = {
        id: patternId,
        ownerId: currentUser.id,
        name,
        sourceType,
        mimeType: safeMimeType,
        pageCount,
        thumbnailDataUrl: thumbCheck.value,
        hasGridData: Boolean(gridCheck.value),
        isPublic,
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
          extraCounters: [],
        }),
        notes: sanitizeNotes(req.body?.notes),
        updatedAt: now,
      };

      await createPatternWithState(meta, fileBuf, initialState, gridDataJson);

      const requestedFolderId =
        typeof req.body?.folderId === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(req.body.folderId)
          ? req.body.folderId
          : null;
      let assignedFolderId: string | null = null;
      if (requestedFolderId) {
        const folderStatus = await setUserPatternFolder(currentUser.id, meta.id, requestedFolderId);
        if (folderStatus === 'ok') {
          assignedFolderId = requestedFolderId;
        }
      }

      res.status(201).json({
        pattern: {
          id: meta.id,
          name: meta.name,
          sourceType: meta.sourceType,
          mimeType: meta.mimeType,
          pageCount: meta.pageCount,
          thumbnailDataUrl: meta.thumbnailDataUrl || null,
          folderId: assignedFolderId,
          hasGridData: Boolean(meta.hasGridData),
          isPublic: Boolean(meta.isPublic),
          isOwner: true,
          ownerUsername: currentUser.username,
          ownerDisplayName: currentUser.displayName,
          sharedWithUsernames: [],
          isSample: Boolean(meta.isSample),
          currentPage: initialState.currentPage,
          cursor: initialState.cursor,
          counters: initialState.counters,
          notes: initialState.notes,
          createdAt: meta.createdAt,
          updatedAt: now,
          lastAccessedAt: now,
        },
      });
    })
  );

  // Stream pattern binary file from MySQL
  app.get(
    '/api/patterns/:id/file',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const accessible = await getAccessiblePatternForUser(patternId, currentUser.id);
      const resolvedMeta = accessible?.pattern ?? null;

      if (!resolvedMeta) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }
      const buf = await readPatternBinary(patternId);
      if (!buf || buf.length === 0) {
        res.status(404).json({ error: 'Pattern binary missing' });
        return;
      }
      res.setHeader('Content-Type', resolvedMeta.mimeType || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.send(buf);
    })
  );

  // Save per-user, per-pattern state (cursor, counters, currentPage, margin notes)
  app.put(
    '/api/patterns/:id/state',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const accessible = await getAccessiblePatternForUser(patternId, currentUser.id);
      if (!accessible) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }

      const pattern = accessible.pattern;
      const existing = accessible.state || defaultStateForUser(currentUser.id, pattern);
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
          : undefined;

      await saveUserPatternState(currentUser.id, patternId, nextState, nextPageCount);
      res.json({ ok: true, updatedAt: now });
    })
  );

  // Update pattern metadata (rename, share with users)
  app.patch(
    '/api/patterns/:id',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const pattern = await getPatternMetaById(patternId);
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

      let nextSharedIds: string[] | null = null;
      if (Array.isArray(req.body?.sharedWithUsernames)) {
        const requested = req.body.sharedWithUsernames
          .map((u: unknown) => normalizeUsername(u))
          .filter((u: string) => u.length > 0 && u !== currentUser.username);
        const uniqueNames: string[] = Array.from(new Set<string>(requested));
        const resolvedIds: string[] = [];
        for (const uname of uniqueNames) {
          const match = await findUserByUsername(uname);
          if (!match) {
            res.status(404).json({ error: `User "${uname}" was not found.` });
            return;
          }
          resolvedIds.push(match.id);
        }
        nextSharedIds = resolvedIds;
      }

      const nextIsPublic =
        typeof req.body?.isPublic === 'boolean' ? req.body.isPublic : undefined;

      const now = Date.now();
      const sharedWithUsernames = await updatePatternMetadata(
        patternId,
        nextName,
        nextSharedIds,
        nextIsPublic,
        now
      );

      res.json({
        ok: true,
        name: nextName,
        isPublic: typeof nextIsPublic === 'boolean' ? nextIsPublic : Boolean(pattern.isPublic),
        sharedWithUsernames,
        updatedAt: now,
      });
    })
  );

  // Fetch editable custom grid specification (for accessible custom grid patterns)
  app.get(
    '/api/patterns/:id/grid',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const accessible = await getAccessiblePatternForUser(patternId, currentUser.id);
      if (!accessible) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }

      const gridData = await readPatternGridData(patternId);
      if (!gridData) {
        res.status(404).json({ error: 'Editable grid data is not available for this pattern.' });
        return;
      }

      res.json({ gridData });
    })
  );

  // Save edits to an owned custom grid pattern (updates PNG chart + saved grid specification)
  app.put(
    '/api/patterns/:id/grid',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const pattern = await getPatternMetaById(patternId);
      if (!pattern) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }
      if (pattern.ownerId !== currentUser.id) {
        res.status(403).json({ error: 'Only the pattern owner can edit this custom pattern.' });
        return;
      }

      const nextName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim().slice(0, 120)
          : pattern.name;
      const fileDataBase64 =
        typeof req.body?.fileDataBase64 === 'string' ? req.body.fileDataBase64 : '';
      if (!fileDataBase64) {
        res.status(400).json({ error: 'Rendered pattern image data is required.' });
        return;
      }
      const fileBuf = Buffer.from(fileDataBase64, 'base64');
      if (fileBuf.length === 0 || fileBuf.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Pattern image must be between 1 byte and 25 MB.' });
        return;
      }

      const gridCheck = sanitizeGridData(req.body?.gridData);
      if (!gridCheck.ok || !gridCheck.value) {
        res.status(400).json({
          error: !gridCheck.ok ? gridCheck.error : 'Grid pattern specification is required.',
        });
        return;
      }

      const nextIsPublic =
        typeof req.body?.isPublic === 'boolean' ? req.body.isPublic : undefined;
      const now = Date.now();
      await updatePatternGridContent(
        patternId,
        nextName,
        fileBuf,
        JSON.stringify(gridCheck.value),
        nextIsPublic,
        now
      );

      res.json({
        ok: true,
        name: nextName,
        isPublic: typeof nextIsPublic === 'boolean' ? nextIsPublic : Boolean(pattern.isPublic),
        hasGridData: true,
        updatedAt: now,
      });
    })
  );

  // Set or clear custom pattern thumbnail image (owner only)
  app.put(
    '/api/patterns/:id/thumbnail',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const pattern = await getPatternMetaById(patternId);
      if (!pattern) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }
      if (pattern.ownerId !== currentUser.id) {
        res.status(403).json({ error: 'Only the pattern owner can update the thumbnail.' });
        return;
      }

      const check = sanitizeThumbnailDataUrl(req.body?.thumbnailDataUrl);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }

      const now = Date.now();
      await updatePatternThumbnail(patternId, check.value, now);
      res.json({ ok: true, thumbnailDataUrl: check.value, updatedAt: now });
    })
  );

  app.delete(
    '/api/patterns/:id/thumbnail',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const pattern = await getPatternMetaById(patternId);
      if (!pattern) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }
      if (pattern.ownerId !== currentUser.id) {
        res.status(403).json({ error: 'Only the pattern owner can remove the thumbnail.' });
        return;
      }

      const now = Date.now();
      await updatePatternThumbnail(patternId, null, now);
      res.json({ ok: true, thumbnailDataUrl: null, updatedAt: now });
    })
  );

  // Delete pattern (if owner) or leave shared pattern (if recipient)
  app.delete(
    '/api/patterns/:id',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const accessible = await getAccessiblePatternForUser(patternId, currentUser.id);
      if (!accessible) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }

      const isOwner = accessible.pattern.ownerId === currentUser.id;
      const isCollaborator = accessible.pattern.sharedWithUserIds.includes(currentUser.id);
      if (!isOwner && !isCollaborator) {
        res.status(403).json({
          error: 'Public patterns owned by other users cannot be deleted from your library.',
        });
        return;
      }

      await deleteOrLeavePattern(patternId, currentUser.id, isOwner);
      res.json({ ok: true });
    })
  );

  // Replace an owned pattern's binary file (used when pasting expanded composite clips)
  app.put(
    '/api/patterns/:id/file',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const pattern = await getPatternMetaById(patternId);
      if (!pattern) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }
      if (pattern.ownerId !== currentUser.id) {
        res.status(403).json({ error: 'Only the pattern owner can update this pattern file.' });
        return;
      }

      const fileDataBase64 =
        typeof req.body?.fileDataBase64 === 'string' ? req.body.fileDataBase64 : '';
      if (!fileDataBase64) {
        res.status(400).json({ error: 'Pattern file data is required.' });
        return;
      }
      const fileBuf = Buffer.from(fileDataBase64, 'base64');
      if (fileBuf.length === 0 || fileBuf.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Pattern file must be between 1 byte and 25 MB.' });
        return;
      }

      const allowedMimes = new Set([
        'application/pdf',
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
      ]);
      const rawMime =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
      const nextMimeType = allowedMimes.has(rawMime) ? rawMime : pattern.mimeType;
      const nextSourceType = nextMimeType === 'application/pdf' ? 'pdf' : 'image';
      const nextPageCount = Math.round(clampNum(req.body?.pageCount, 1, 2000, pattern.pageCount));

      let nextThumbnail: string | null | undefined = undefined;
      if (req.body?.thumbnailDataUrl !== undefined) {
        const thumbCheck = sanitizeThumbnailDataUrl(req.body.thumbnailDataUrl);
        if (!thumbCheck.ok) {
          res.status(400).json({ error: thumbCheck.error });
          return;
        }
        nextThumbnail = thumbCheck.value;
      }

      const now = Date.now();
      await updatePatternFileBinary(
        patternId,
        nextSourceType,
        nextMimeType,
        nextPageCount,
        fileBuf,
        Boolean(pattern.hasGridData),
        nextThumbnail,
        now
      );

      res.json({
        ok: true,
        sourceType: nextSourceType,
        mimeType: nextMimeType,
        pageCount: nextPageCount,
        hasGridData: false,
        thumbnailDataUrl: nextThumbnail !== undefined ? nextThumbnail : pattern.thumbnailDataUrl ?? null,
        updatedAt: now,
      });
    })
  );

  // Per-user Library Folders CRUD + pattern folder assignment
  app.get(
    '/api/folders',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const folders = await listLibraryFolders(currentUser.id);
      res.json({ folders });
    })
  );

  app.post(
    '/api/folders',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
      if (!name) {
        res.status(400).json({ error: 'Folder name is required.' });
        return;
      }
      const parentId =
        typeof req.body?.parentId === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(req.body.parentId)
          ? req.body.parentId
          : null;
      const now = Date.now();
      const folder: LibraryFolder = {
        id: crypto.randomUUID(),
        name,
        parentId,
        createdAt: now,
        updatedAt: now,
      };
      const outcome = await createLibraryFolder(currentUser.id, folder);
      if (outcome === 'invalid_parent') {
        res.status(404).json({ error: 'Parent folder not found.' });
        return;
      }
      res.status(201).json({ folder });
    })
  );

  app.patch(
    '/api/folders/:id',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const folderId = String(req.params.id || '');
      let nextName: string | undefined;
      if (typeof req.body?.name === 'string') {
        const trimmed = req.body.name.trim().slice(0, 80);
        if (!trimmed) {
          res.status(400).json({ error: 'Folder name cannot be empty.' });
          return;
        }
        nextName = trimmed;
      }
      let nextParentId: string | null | undefined = undefined;
      if (req.body?.parentId === null) {
        nextParentId = null;
      } else if (typeof req.body?.parentId === 'string') {
        if (!/^[a-zA-Z0-9_-]{4,80}$/.test(req.body.parentId)) {
          res.status(400).json({ error: 'Invalid parent folder ID.' });
          return;
        }
        nextParentId = req.body.parentId;
      }

      const outcome = await updateLibraryFolder(
        folderId,
        currentUser.id,
        { name: nextName, parentId: nextParentId },
        Date.now()
      );
      if (outcome === 'not_found') {
        res.status(404).json({ error: 'Folder not found.' });
        return;
      }
      if (outcome === 'invalid_parent') {
        res.status(404).json({ error: 'Parent folder not found.' });
        return;
      }
      if (outcome === 'cycle') {
        res.status(400).json({ error: 'Cannot move a folder inside itself or a descendant.' });
        return;
      }
      const folders = await listLibraryFolders(currentUser.id);
      const updated = folders.find((f) => f.id === folderId) ?? null;
      res.json({ ok: true, folder: updated });
    })
  );

  app.delete(
    '/api/folders/:id',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const folderId = String(req.params.id || '');
      const deleted = await deleteLibraryFolder(folderId, currentUser.id);
      if (!deleted) {
        res.status(404).json({ error: 'Folder not found.' });
        return;
      }
      res.json({ ok: true });
    })
  );

  app.put(
    '/api/patterns/:id/folder',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const patternId = String(req.params.id || '');
      const accessible = await getAccessiblePatternForUser(patternId, currentUser.id);
      if (!accessible) {
        res.status(404).json({ error: 'Pattern not found' });
        return;
      }

      let folderId: string | null = null;
      if (req.body?.folderId !== null && req.body?.folderId !== undefined && req.body?.folderId !== '') {
        if (
          typeof req.body.folderId !== 'string' ||
          !/^[a-zA-Z0-9_-]{4,80}$/.test(req.body.folderId)
        ) {
          res.status(400).json({ error: 'Invalid folder ID.' });
          return;
        }
        folderId = req.body.folderId;
      }

      const outcome = await setUserPatternFolder(currentUser.id, patternId, folderId);
      if (outcome === 'invalid_folder') {
        res.status(404).json({ error: 'Target folder not found.' });
        return;
      }
      res.json({ ok: true, folderId });
    })
  );

  // Active Knitting Project selection + CRUD
  app.put(
    '/api/auth/active-project',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const rawId = req.body?.projectId;
      if (rawId === null || rawId === undefined || rawId === '') {
        await setUserLastActiveProject(currentUser.id, null);
        res.json({ ok: true, lastActiveProjectId: null });
        return;
      }
      if (typeof rawId !== 'string' || !/^[a-zA-Z0-9_-]{4,80}$/.test(rawId)) {
        res.status(400).json({ error: 'Invalid project ID.' });
        return;
      }
      const proj = await getKnittingProjectById(rawId, currentUser.id);
      if (!proj) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      await setUserLastActiveProject(currentUser.id, proj.id);
      res.json({ ok: true, lastActiveProjectId: proj.id });
    })
  );

  app.get(
    '/api/projects',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const accessible = await listAccessiblePatternsForUser(currentUser.id);
      const accessibleSet = new Set(accessible.map((r) => r.pattern.id));
      const projects = await listKnittingProjects(currentUser.id);
      const sanitizedProjects = projects.map((proj) => ({
        ...proj,
        patternIds: proj.patternIds.filter((pid) => accessibleSet.has(pid)),
        activePatternId:
          proj.activePatternId && accessibleSet.has(proj.activePatternId)
            ? proj.activePatternId
            : proj.patternIds.find((pid) => accessibleSet.has(pid)) ?? null,
        pinnedPatternIds: sanitizePinnedList(proj.pinnedPatternIds, accessibleSet),
      }));
      res.json({
        projects: sanitizedProjects,
        lastActiveProjectId: currentUser.lastActiveProjectId ?? null,
      });
    })
  );

  app.post(
    '/api/projects',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
      if (!name) {
        res.status(400).json({ error: 'Project name is required.' });
        return;
      }

      const accessible = await listAccessiblePatternsForUser(currentUser.id);
      const accessibleSet = new Set(accessible.map((r) => r.pattern.id));

      const patternIdsRaw: unknown[] = Array.isArray(req.body?.patternIds)
        ? req.body.patternIds
        : [];
      const patternIds: string[] = Array.from(
        new Set<string>(
          patternIdsRaw.filter(
            (pid: unknown): pid is string => typeof pid === 'string' && accessibleSet.has(pid)
          )
        )
      ).slice(0, 100);

      const activePatternId =
        typeof req.body?.activePatternId === 'string' &&
        accessibleSet.has(req.body.activePatternId)
          ? req.body.activePatternId
          : patternIds[0] ?? null;
      if (activePatternId && !patternIds.includes(activePatternId)) {
        patternIds.unshift(activePatternId);
      }

      const pinnedPatternIds = sanitizePinnedList(req.body?.pinnedPatternIds, accessibleSet);
      const rawStates =
        req.body?.patternStates &&
        typeof req.body.patternStates === 'object' &&
        !Array.isArray(req.body.patternStates)
          ? (req.body.patternStates as Record<string, unknown>)
          : {};
      const patternStates: Record<string, ProjectPatternStateSnapshot> = {};
      for (const [pid, st] of Object.entries(rawStates).slice(0, 100)) {
        if (!accessibleSet.has(pid)) continue;
        patternStates[pid] = sanitizeProjectStateSnapshot(st);
      }

      const now = Date.now();
      const project: KnittingProject = {
        id:
          typeof req.body?.id === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(req.body.id)
            ? req.body.id
            : crypto.randomUUID(),
        name,
        patternIds,
        activePatternId,
        pinnedPatternIds,
        patternStates,
        createdAt: now,
        updatedAt: now,
      };
      await createKnittingProject(currentUser.id, project);
      res.status(201).json({ project });
    })
  );

  app.patch(
    '/api/projects/:id',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const projectId = String(req.params.id || '');
      const existing = await getKnittingProjectById(projectId, currentUser.id);
      if (!existing) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const accessible = await listAccessiblePatternsForUser(currentUser.id);
      const accessibleSet = new Set(accessible.map((r) => r.pattern.id));

      let nextName: string | undefined;
      if (typeof req.body?.name === 'string') {
        const trimmed = req.body.name.trim().slice(0, 120);
        if (!trimmed) {
          res.status(400).json({ error: 'Project name cannot be empty.' });
          return;
        }
        nextName = trimmed;
      }

      let nextPatternIds: string[] | undefined;
      if (Array.isArray(req.body?.patternIds)) {
        nextPatternIds = Array.from(
          new Set<string>(
            (req.body.patternIds as unknown[]).filter(
              (pid: unknown): pid is string => typeof pid === 'string' && accessibleSet.has(pid)
            )
          )
        ).slice(0, 100);
      }

      let nextActivePatternId: string | null | undefined;
      if (req.body?.activePatternId === null) {
        nextActivePatternId = null;
      } else if (typeof req.body?.activePatternId === 'string') {
        nextActivePatternId = accessibleSet.has(req.body.activePatternId)
          ? req.body.activePatternId
          : existing.activePatternId;
      }

      let nextPinnedPatternIds: string[] | undefined;
      if (Array.isArray(req.body?.pinnedPatternIds)) {
        nextPinnedPatternIds = sanitizePinnedList(req.body.pinnedPatternIds, accessibleSet);
      }

      let nextPatternStates: Record<string, ProjectPatternStateSnapshot> | undefined;
      if (
        req.body?.patternStates &&
        typeof req.body.patternStates === 'object' &&
        !Array.isArray(req.body.patternStates)
      ) {
        nextPatternStates = { ...existing.patternStates };
        for (const [pid, st] of Object.entries(
          req.body.patternStates as Record<string, unknown>
        ).slice(0, 100)) {
          if (!accessibleSet.has(pid)) continue;
          nextPatternStates[pid] = sanitizeProjectStateSnapshot(st, existing.patternStates[pid]);
        }
      }

      const now = Date.now();
      const updated = await updateKnittingProjectMeta(
        projectId,
        currentUser.id,
        {
          name: nextName,
          patternIds: nextPatternIds,
          activePatternId: nextActivePatternId,
          pinnedPatternIds: nextPinnedPatternIds,
          patternStates: nextPatternStates,
        },
        now
      );
      if (nextActivePatternId && nextActivePatternId !== existing.activePatternId) {
        const matchedRow = accessible.find((r) => r.pattern.id === nextActivePatternId);
        if (matchedRow) {
          const baseState =
            matchedRow.state || defaultStateForUser(currentUser.id, matchedRow.pattern);
          await touchUserPatternAccess(currentUser.id, nextActivePatternId, now, {
            ...baseState,
            updatedAt: matchedRow.state?.updatedAt ?? now,
            lastAccessedAt: now,
          });
        }
      }
      res.json({ ok: true, project: updated });
    })
  );

  app.put(
    '/api/projects/:id/pattern-state/:patternId',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const projectId = String(req.params.id || '');
      const patternId = String(req.params.patternId || '');

      const existing = await getKnittingProjectById(projectId, currentUser.id);
      if (!existing) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const accessible = await getAccessiblePatternForUser(patternId, currentUser.id);
      if (!accessible) {
        res.status(404).json({ error: 'Pattern not found.' });
        return;
      }

      const now = Date.now();
      const snapshot = sanitizeProjectStateSnapshot(
        { ...req.body, updatedAt: now },
        existing.patternStates[patternId]
      );
      const saved = await saveProjectPatternState(
        projectId,
        currentUser.id,
        patternId,
        snapshot,
        now
      );
      if (!saved) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json({ ok: true, updatedAt: now });
    })
  );

  app.delete(
    '/api/projects/:id',
    requireAuth,
    asyncRoute(async (req: AuthedRequest, res) => {
      const currentUser = req.authUser!;
      const projectId = String(req.params.id || '');
      const deleted = await deleteKnittingProject(projectId, currentUser.id);
      if (!deleted) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json({ ok: true });
    })
  );

  // Ensure unmatched /api/* endpoints return JSON rather than falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized API error handler so JSON/database errors always return JSON and never crash the server
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof DatabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    console.error('[API Error]', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  const httpServer = http.createServer(app);

  // Restrict direct /admin page requests before static or SPA fallback serving
  app.use(guardAdminPageRequest);

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    // Disable Vite HMR in proxied/AI Studio environments where WebSockets disconnect and trigger @vite/client reload loops
    const hmrDisabled =
      process.env.DISABLE_HMR === 'true' ||
      (process.env.DISABLE_HMR !== 'false' &&
        Boolean(process.env.K_SERVICE || process.env.NGINX_PORT || process.env.APP_URL));
    if (hmrDisabled) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ...(hmrDisabled
          ? { hmr: false, ws: false, watch: null }
          : { ws: { server: httpServer } }),
      },
      appType: 'spa',
    });
    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(`import "/@vite/env";
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends (typeof HTMLElement !== "undefined" ? HTMLElement : class {}) {
  constructor(err) {
    super();
    if (this && "textContent" in this) {
      this.textContent = err?.message || "Build Error";
    }
  }
}
if (typeof customElements !== "undefined" && !customElements.get("vite-error-overlay")) {
  customElements.define("vite-error-overlay", ErrorOverlay);
}
`);
      });
    }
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
