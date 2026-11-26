import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type {
  CounterState,
  CursorState,
  PatternNote,
  PatternSourceType,
  UserRole,
} from '../src/types/pattern.ts';

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  tokenVersion: number;
  resetTokenHash?: string | null;
  resetTokenExpiresAt?: number | null;
  lastActivePatternId: string | null;
  createdAt: number;
}

export interface PatternMetadataRecord {
  id: string;
  ownerId: string;
  name: string;
  sourceType: PatternSourceType;
  mimeType: string;
  pageCount: number;
  sharedWithUserIds: string[];
  isSample?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface UserPatternStateRecord {
  userId: string;
  patternId: string;
  currentPage: number;
  cursor: CursorState;
  counters: CounterState;
  notes: PatternNote[];
  updatedAt: number;
}

export interface StoreSchema {
  users: Record<string, UserRecord>;
  patterns: Record<string, PatternMetadataRecord>;
  states: Record<string, UserPatternStateRecord>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const FILES_DIR = path.resolve(DATA_DIR, 'files');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

let storeCache: StoreSchema | null = null;
let writeChain: Promise<void> = Promise.resolve();

async function ensureDirs(): Promise<void> {
  await fs.mkdir(FILES_DIR, { recursive: true });
}

export function resolveSafePatternFilePath(patternId: string): string {
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(patternId)) {
    throw new Error('Invalid pattern ID');
  }
  const resolved = path.resolve(FILES_DIR, `${patternId}.bin`);
  if (!resolved.startsWith(FILES_DIR + path.sep)) {
    throw new Error('Unsafe pattern file path');
  }
  return resolved;
}

export async function loadStore(): Promise<StoreSchema> {
  if (storeCache) return storeCache;
  await ensureDirs();
  try {
    const raw = await fs.readFile(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreSchema>;
    const rawUsers = parsed.users && typeof parsed.users === 'object' ? parsed.users : {};
    const normalizedUsers: Record<string, UserRecord> = {};
    for (const [uid, rec] of Object.entries(rawUsers)) {
      if (!rec || typeof rec !== 'object') continue;
      normalizedUsers[uid] = {
        ...rec,
        role: rec.role === 'admin' ? 'admin' : 'user',
        tokenVersion: typeof rec.tokenVersion === 'number' ? rec.tokenVersion : 0,
        resetTokenHash: typeof rec.resetTokenHash === 'string' ? rec.resetTokenHash : null,
        resetTokenExpiresAt:
          typeof rec.resetTokenExpiresAt === 'number' ? rec.resetTokenExpiresAt : null,
      };
    }
    storeCache = {
      users: normalizedUsers,
      patterns: parsed.patterns && typeof parsed.patterns === 'object' ? parsed.patterns : {},
      states: parsed.states && typeof parsed.states === 'object' ? parsed.states : {},
    };
  } catch {
    storeCache = { users: {}, patterns: {}, states: {} };
  }
  return storeCache;
}

export async function persistStore(mutate: (store: StoreSchema) => void): Promise<StoreSchema> {
  const run = writeChain.then(async () => {
    const store = await loadStore();
    mutate(store);
    await ensureDirs();
    const tmpPath = `${STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    await fs.rename(tmpPath, STORE_PATH);
    return store;
  });
  writeChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function savePatternBinary(patternId: string, buf: Buffer): Promise<void> {
  await ensureDirs();
  const target = resolveSafePatternFilePath(patternId);
  const tmp = `${target}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmp, buf);
  await fs.rename(tmp, target);
}

export async function readPatternBinary(patternId: string): Promise<Buffer> {
  const target = resolveSafePatternFilePath(patternId);
  return fs.readFile(target);
}

export async function deletePatternBinary(patternId: string): Promise<void> {
  const target = resolveSafePatternFilePath(patternId);
  await fs.unlink(target).catch(() => {});
}

export function stateKey(userId: string, patternId: string): string {
  return `${userId}:${patternId}`;
}

export function canAccessPattern(userId: string, pattern: PatternMetadataRecord): boolean {
  return pattern.ownerId === userId || pattern.sharedWithUserIds.includes(userId);
}
