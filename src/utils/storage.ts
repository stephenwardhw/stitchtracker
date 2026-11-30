import {
  DEFAULT_USER_PREFERENCES,
  KnittingProject,
  LibraryFolder,
  PatternProject,
  UserPreferences,
} from '../types/pattern';

const DB_NAME = 'rowline-knitting-db-v2';
const DB_VERSION = 1;
const STORE_NAME = 'user_projects';
const THEME_KEY = 'rowline_theme';

interface CachedProjectRecord {
  cacheKey: string; // `${userId}:${projectId}`
  userId: string;
  project: PatternProject;
}

export interface ParsedPinnedEntry {
  canonical: string;
  patternId: string;
  pageNumber: number | null;
}

export function parsePinnedEntry(entry: string): ParsedPinnedEntry | null {
  const trimmed = entry.trim();
  if (!trimmed) return null;
  const pageMatch = /^([a-zA-Z0-9_-]{4,80})#page=([1-9]\d{0,3})$/.exec(trimmed);
  if (pageMatch) {
    const pageNumber = parseInt(pageMatch[2], 10);
    if (pageNumber < 1 || pageNumber > 2000) return null;
    return {
      canonical: `${pageMatch[1]}#page=${pageNumber}`,
      patternId: pageMatch[1],
      pageNumber,
    };
  }
  if (/^[a-zA-Z0-9_-]{4,80}$/.test(trimmed)) {
    return {
      canonical: trimmed,
      patternId: trimmed,
      pageNumber: null,
    };
  }
  return null;
}

export function formatPinnedEntry(patternId: string, pageNumber?: number | null): string {
  if (typeof pageNumber === 'number' && Number.isFinite(pageNumber) && pageNumber >= 1) {
    return `${patternId}#page=${Math.round(pageNumber)}`;
  }
  return patternId;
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

export function getStoredUserPreferences(userId: string): UserPreferences | null {
  try {
    const raw = localStorage.getItem(`rowline_prefs_${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const validSurfaceColors = new Set(['slate', 'teal', 'amber', 'sky', 'rose', 'violet', 'emerald']);
    const validCursorColors = new Set(['amber', 'sky', 'teal', 'rose']);
    const validPageSizes = new Set(['auto', 'letter', 'a4', 'legal', 'tabloid']);
    const validMargins = new Set(['narrow', 'standard', 'wide']);

    return {
      theme: parsed.theme === 'dark' ? 'dark' : parsed.theme === 'light' ? 'light' : DEFAULT_USER_PREFERENCES.theme,
      uiScale:
        typeof parsed.uiScale === 'number' && Number.isFinite(parsed.uiScale)
          ? Math.max(0.75, Math.min(1.35, Number(parsed.uiScale.toFixed(2))))
          : DEFAULT_USER_PREFERENCES.uiScale,
      rightRailMode:
        parsed.rightRailMode === 'notes'
          ? 'notes'
          : parsed.rightRailMode === 'counters'
          ? 'counters'
          : parsed.rightRailMode === 'split'
          ? 'split'
          : DEFAULT_USER_PREFERENCES.rightRailMode,
      countersCollapsed:
        typeof parsed.countersCollapsed === 'boolean'
          ? parsed.countersCollapsed
          : DEFAULT_USER_PREFERENCES.countersCollapsed,
      notesCollapsed:
        typeof parsed.notesCollapsed === 'boolean'
          ? parsed.notesCollapsed
          : DEFAULT_USER_PREFERENCES.notesCollapsed,
      showCursorTuning:
        typeof parsed.showCursorTuning === 'boolean'
          ? parsed.showCursorTuning
          : DEFAULT_USER_PREFERENCES.showCursorTuning,
      showNoteMarkers:
        typeof parsed.showNoteMarkers === 'boolean'
          ? parsed.showNoteMarkers
          : DEFAULT_USER_PREFERENCES.showNoteMarkers,
      focusMode:
        typeof parsed.focusMode === 'boolean'
          ? parsed.focusMode
          : DEFAULT_USER_PREFERENCES.focusMode,
      showStitchCounter:
        typeof parsed.showStitchCounter === 'boolean'
          ? parsed.showStitchCounter
          : DEFAULT_USER_PREFERENCES.showStitchCounter,
      showStitchLine:
        typeof parsed.showStitchLine === 'boolean'
          ? parsed.showStitchLine
          : DEFAULT_USER_PREFERENCES.showStitchLine,
      defaultCounterBgOpacity:
        parsed.defaultCounterBgOpacity === 15 ||
        parsed.defaultCounterBgOpacity === 35 ||
        parsed.defaultCounterBgOpacity === 65 ||
        parsed.defaultCounterBgOpacity === 90
          ? parsed.defaultCounterBgOpacity
          : DEFAULT_USER_PREFERENCES.defaultCounterBgOpacity,
      defaultRowColor:
        typeof parsed.defaultRowColor === 'string' && validSurfaceColors.has(parsed.defaultRowColor)
          ? parsed.defaultRowColor
          : DEFAULT_USER_PREFERENCES.defaultRowColor,
      defaultStitchColor:
        typeof parsed.defaultStitchColor === 'string' && validSurfaceColors.has(parsed.defaultStitchColor)
          ? parsed.defaultStitchColor
          : DEFAULT_USER_PREFERENCES.defaultStitchColor,
      defaultRepeatColor:
        typeof parsed.defaultRepeatColor === 'string' && validSurfaceColors.has(parsed.defaultRepeatColor)
          ? parsed.defaultRepeatColor
          : DEFAULT_USER_PREFERENCES.defaultRepeatColor,
      defaultTapDirection:
        parsed.defaultTapDirection === 'down'
          ? 'down'
          : parsed.defaultTapDirection === 'up'
          ? 'up'
          : DEFAULT_USER_PREFERENCES.defaultTapDirection,
      defaultCursorColor:
        typeof parsed.defaultCursorColor === 'string' && validCursorColors.has(parsed.defaultCursorColor)
          ? parsed.defaultCursorColor
          : DEFAULT_USER_PREFERENCES.defaultCursorColor,
      defaultLineOpacity:
        typeof parsed.defaultLineOpacity === 'number' && Number.isFinite(parsed.defaultLineOpacity)
          ? Math.round(Math.max(0, Math.min(100, parsed.defaultLineOpacity)))
          : DEFAULT_USER_PREFERENCES.defaultLineOpacity,
      defaultShowCenterLine:
        typeof parsed.defaultShowCenterLine === 'boolean'
          ? parsed.defaultShowCenterLine
          : DEFAULT_USER_PREFERENCES.defaultShowCenterLine,
      defaultRowDirection:
        parsed.defaultRowDirection === 'bottom-up' ||
        parsed.defaultRowDirection === 'top-down' ||
        parsed.defaultRowDirection === 'auto'
          ? parsed.defaultRowDirection
          : DEFAULT_USER_PREFERENCES.defaultRowDirection,
      defaultLinkRowToCursor:
        typeof parsed.defaultLinkRowToCursor === 'boolean'
          ? parsed.defaultLinkRowToCursor
          : DEFAULT_USER_PREFERENCES.defaultLinkRowToCursor,
      defaultPdfPageSize:
        typeof parsed.defaultPdfPageSize === 'string' && validPageSizes.has(parsed.defaultPdfPageSize)
          ? parsed.defaultPdfPageSize
          : DEFAULT_USER_PREFERENCES.defaultPdfPageSize,
      defaultPdfMarginWidth:
        typeof parsed.defaultPdfMarginWidth === 'string' && validMargins.has(parsed.defaultPdfMarginWidth)
          ? parsed.defaultPdfMarginWidth
          : DEFAULT_USER_PREFERENCES.defaultPdfMarginWidth,
    };
  } catch {
    return null;
  }
}

export function setStoredUserPreferences(userId: string, preferences: UserPreferences): void {
  try {
    localStorage.setItem(`rowline_prefs_${userId}`, JSON.stringify(preferences));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredActiveKnittingProjectId(userId: string): string | null {
  try {
    return localStorage.getItem(`rowline_active_kp_${userId}`);
  } catch {
    return null;
  }
}

export function setStoredActiveKnittingProjectId(userId: string, id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(`rowline_active_kp_${userId}`, id);
    } else {
      localStorage.removeItem(`rowline_active_kp_${userId}`);
    }
  } catch {
    // ignore
  }
}

export function getStoredKnittingProjects(userId: string): KnittingProject[] {
  try {
    const raw = localStorage.getItem(`rowline_kps_${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as KnittingProject[]) : [];
  } catch {
    return [];
  }
}

export function setStoredKnittingProjects(userId: string, projects: KnittingProject[]): void {
  try {
    localStorage.setItem(`rowline_kps_${userId}`, JSON.stringify(projects));
  } catch {
    // ignore
  }
}

export function getStoredLibraryFolders(userId: string): LibraryFolder[] {
  try {
    const raw = localStorage.getItem(`rowline_folders_${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LibraryFolder[]) : [];
  } catch {
    return [];
  }
}

export function setStoredLibraryFolders(userId: string, folders: LibraryFolder[]): void {
  try {
    localStorage.setItem(`rowline_folders_${userId}`, JSON.stringify(folders));
  } catch {
    // ignore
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
