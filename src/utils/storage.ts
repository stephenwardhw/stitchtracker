import { PatternProject } from '../types/pattern';

const DB_NAME = 'rowline-knitting-db-v2';
const DB_VERSION = 1;
const STORE_NAME = 'user_projects';
const THEME_KEY = 'rowline_theme';

interface CachedProjectRecord {
  cacheKey: string; // `${userId}:${projectId}`
  userId: string;
  project: PatternProject;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' });
        store.createIndex('by_user', 'userId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getCachedProjectsForUser(userId: string): Promise<PatternProject[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('by_user');
    const req = index.getAll(userId);
    req.onsuccess = () => {
      const records = (req.result as CachedProjectRecord[]) || [];
      const list = records.map((r) => r.project).sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function cacheProjectForUser(userId: string, project: PatternProject): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const record: CachedProjectRecord = {
      cacheKey: `${userId}:${project.id}`,
      userId,
      project,
    };
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function removeCachedProjectForUser(userId: string, projectId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(`${userId}:${projectId}`);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function getStoredActiveProjectId(userId: string): string | null {
  try {
    return localStorage.getItem(`rowline_active_project_${userId}`);
  } catch {
    return null;
  }
}

export function setStoredActiveProjectId(userId: string, id: string): void {
  try {
    localStorage.setItem(`rowline_active_project_${userId}`, id);
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredPinnedPatternIds(userId: string): string[] {
  try {
    const raw = localStorage.getItem(`rowline_pinned_patterns_${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function setStoredPinnedPatternIds(userId: string, ids: string[]): void {
  try {
    localStorage.setItem(`rowline_pinned_patterns_${userId}`, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export function setStoredTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}
