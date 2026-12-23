import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  Minus,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AccountSecurityModal } from './components/AccountSecurityModal';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthScreen } from './components/AuthScreen';
import { CollapsedCountersStrip, CounterPanel } from './components/CounterPanel';
import { ExportPdfModal } from './components/ExportPdfModal';
import {
  EditableGridPatternInput,
  GridPatternBuilderModal,
} from './components/GridPatternBuilderModal';
import {
  CapturePatternPayload,
  ImageCropModal,
  ImageCropMode,
} from './components/ImageCropModal';
import { CollapsedNotesStrip, NotesPanel } from './components/NotesPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PatternCanvas } from './components/PatternCanvas';
import { PreferencesModal } from './components/PreferencesModal';
import { ProjectLibraryModal } from './components/ProjectLibraryModal';
import { ProjectsModal } from './components/ProjectsModal';
import { QuickSwitchToolbar } from './components/QuickSwitchToolbar';
import { TutorialModal } from './components/TutorialModal';
import { WorkspaceHeader } from './components/WorkspaceHeader';
import { useAutoSavePattern } from './hooks/useAutoSavePattern';
import {
  AuthUser,
  CopiedPatternClip,
  CounterBgOpacity,
  CounterState,
  CounterSurfaceColor,
  CursorColor,
  CursorState,
  CustomGridData,
  DEFAULT_COUNTER_STATE,
  DEFAULT_CURSOR_STATE,
  DEFAULT_USER_PREFERENCES,
  DefaultRowDirectionOption,
  ImageCropRect,
  KnittingProject,
  LibraryFolder,
  PatternNote,
  PatternProject,
  PdfExportMarginPref,
  PdfExportPageSizePref,
  ProjectPatternStateSnapshot,
  TapCountDirection,
  UserPreferences,
} from './types/pattern';
import {
  assignPatternFolderOnServer,
  createKnittingProjectOnServer,
  createLibraryFolderOnServer,
  deleteKnittingProjectOnServer,
  deleteLibraryFolderOnServer,
  deletePatternOnServer,
  fetchKnittingProjects,
  fetchLibraryFolders,
  fetchPatternBinary,
  fetchPatternGridData,
  fetchServerPatterns,
  getSessionStatus,
  logoutAccount,
  savePatternStateToServer,
  saveUserPreferencesOnServer,
  ServerPatternSummary,
  setActiveKnittingProjectOnServer,
  setActivePatternOnServer,
  setPinnedPatternsOnServer,
  updateKnittingProjectOnServer,
  updateLibraryFolderOnServer,
  updatePatternFileOnServer,
  updatePatternGridOnServer,
  updatePatternMetaOnServer,
  updatePatternThumbnailOnServer,
  uploadPatternToServer,
} from './utils/api';
import { RenderedGridPng } from './utils/gridRenderer';
import { ClipPlacementRect, compositeClipOntoPattern } from './utils/patternComposite';
import { exportAnnotatedPdf, PdfExportOptions } from './utils/pdfExport';
import { renderPdfPageThumbnailDataUrl } from './utils/pdfRender';
import { generateSampleChartBuffer } from './utils/samplePattern';
import {
  cacheProjectForUser,
  formatPinnedEntry,
  getCachedProjectsForUser,
  getStoredActiveKnittingProjectId,
  getStoredActiveProjectId,
  getStoredKnittingProjects,
  getStoredLibraryFolders,
  getStoredPinnedPatternIds,
  getStoredTheme,
  getStoredUserPreferences,
  parsePinnedEntry,
  removeCachedProjectForUser,
  setStoredActiveKnittingProjectId,
  setStoredActiveProjectId,
  setStoredKnittingProjects,
  setStoredLibraryFolders,
  setStoredPinnedPatternIds,
  setStoredTheme,
  setStoredUserPreferences,
} from './utils/storage';

type RightRailMode = 'split' | 'counters' | 'notes';
type MobileSheet = 'none' | 'counters' | 'notes';

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeCursor(cursor?: Partial<CursorState>): CursorState {
  return {
    ...DEFAULT_CURSOR_STATE,
    ...cursor,
  };
}

function normalizeCounters(counters?: Partial<CounterState>): CounterState {
  return {
    ...DEFAULT_COUNTER_STATE,
    ...counters,
    extraCounters: Array.isArray(counters?.extraCounters) ? counters.extraCounters : [],
  };
}

function normalizeProject(project: PatternProject): PatternProject {
  return {
    ...project,
    cursor: normalizeCursor(project.cursor),
    counters: normalizeCounters(project.counters),
    notes: Array.isArray(project.notes) ? project.notes : [],
  };
}

function mergeSummaryWithCache(
  summary: ServerPatternSummary,
  cached: PatternProject | undefined
): PatternProject {
  const useCachedState = cached && cached.updatedAt > summary.updatedAt;
  return {
    id: summary.id,
    name: summary.name,
    sourceType: summary.sourceType,
    mimeType: summary.mimeType,
    fileData: cached?.fileData || new ArrayBuffer(0),
    pageCount: summary.pageCount,
    currentPage: useCachedState ? cached.currentPage : summary.currentPage,
    cursor: normalizeCursor(useCachedState ? cached.cursor : summary.cursor),
    counters: normalizeCounters(useCachedState ? cached.counters : summary.counters),
    notes: useCachedState ? cached.notes : summary.notes,
    thumbnailDataUrl:
      summary.thumbnailDataUrl !== undefined
        ? summary.thumbnailDataUrl
        : cached?.thumbnailDataUrl ?? null,
    folderId: summary.folderId !== undefined ? summary.folderId : cached?.folderId ?? null,
    createdAt: summary.createdAt ?? cached?.createdAt ?? summary.updatedAt,
    updatedAt: useCachedState ? cached.updatedAt : summary.updatedAt,
    lastAccessedAt:
      summary.lastAccessedAt !== undefined
        ? Math.max(summary.lastAccessedAt, cached?.lastAccessedAt ?? 0)
        : cached?.lastAccessedAt ?? summary.updatedAt,
    isSample: summary.isSample,
    isPublic: Boolean(summary.isPublic),
    hasGridData: Boolean(summary.hasGridData ?? cached?.hasGridData),
    gridData: cached?.gridData ?? null,
    isOwner: summary.isOwner,
    ownerUsername: summary.ownerUsername,
    ownerDisplayName: summary.ownerDisplayName || cached?.ownerDisplayName,
    sharedWithUsernames: summary.sharedWithUsernames,
  };
}

function toPatternSnapshot(project: PatternProject): ProjectPatternStateSnapshot {
  return {
    currentPage: project.currentPage,
    cursor: project.cursor,
    counters: project.counters,
    notes: project.notes,
    updatedAt: project.updatedAt,
  };
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [requiresSetupCode, setRequiresSetupCode] = useState<boolean>(false);
  const [adminNetworkAllowed, setAdminNetworkAllowed] = useState<boolean>(false);
  const [routePath, setRoutePath] = useState<string>(() => window.location.pathname);
  const [projects, setProjects] = useState<PatternProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [pinnedPatternIds, setPinnedPatternIds] = useState<string[]>([]);
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [knittingProjects, setKnittingProjects] = useState<KnittingProject[]>([]);
  const [activeKnittingProjectId, setActiveKnittingProjectId] = useState<string | null>(null);
  const [copiedClip, setCopiedClip] = useState<CopiedPatternClip | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [dirtyRevision, setDirtyRevision] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => getStoredTheme());
  const [uiScale, setUiScale] = useState<number>(DEFAULT_USER_PREFERENCES.uiScale);
  const [rightRailMode, setRightRailMode] = useState<RightRailMode>('split');
  const [countersCollapsed, setCountersCollapsed] = useState<boolean>(
    DEFAULT_USER_PREFERENCES.countersCollapsed
  );
  const [notesCollapsed, setNotesCollapsed] = useState<boolean>(
    DEFAULT_USER_PREFERENCES.notesCollapsed
  );
  const [showCursorTuning, setShowCursorTuning] = useState<boolean>(
    DEFAULT_USER_PREFERENCES.showCursorTuning
  );
  const [showNoteMarkers, setShowNoteMarkers] = useState<boolean>(
    DEFAULT_USER_PREFERENCES.showNoteMarkers
  );
  const [focusMode, setFocusMode] = useState<boolean>(
    Boolean(DEFAULT_USER_PREFERENCES.focusMode)
  );
  const [prefDefaults, setPrefDefaults] = useState<{
    showStitchCounter: boolean;
    showStitchLine: boolean;
    defaultCounterBgOpacity: CounterBgOpacity;
    defaultRowColor: CounterSurfaceColor;
    defaultStitchColor: CounterSurfaceColor;
    defaultRepeatColor: CounterSurfaceColor;
    defaultTapDirection: TapCountDirection;
    defaultCursorColor: CursorColor;
    defaultLineOpacity: number;
    defaultShowCenterLine: boolean;
    defaultRowDirection: DefaultRowDirectionOption;
    defaultLinkRowToCursor: boolean;
    defaultPdfPageSize: PdfExportPageSizePref;
    defaultPdfMarginWidth: PdfExportMarginPref;
  }>(() => ({
    showStitchCounter: DEFAULT_USER_PREFERENCES.showStitchCounter,
    showStitchLine: DEFAULT_USER_PREFERENCES.showStitchLine,
    defaultCounterBgOpacity: DEFAULT_USER_PREFERENCES.defaultCounterBgOpacity,
    defaultRowColor: DEFAULT_USER_PREFERENCES.defaultRowColor,
    defaultStitchColor: DEFAULT_USER_PREFERENCES.defaultStitchColor,
    defaultRepeatColor: DEFAULT_USER_PREFERENCES.defaultRepeatColor,
    defaultTapDirection: DEFAULT_USER_PREFERENCES.defaultTapDirection,
    defaultCursorColor: DEFAULT_USER_PREFERENCES.defaultCursorColor,
    defaultLineOpacity: DEFAULT_USER_PREFERENCES.defaultLineOpacity,
    defaultShowCenterLine: DEFAULT_USER_PREFERENCES.defaultShowCenterLine,
    defaultRowDirection: DEFAULT_USER_PREFERENCES.defaultRowDirection,
    defaultLinkRowToCursor: DEFAULT_USER_PREFERENCES.defaultLinkRowToCursor,
    defaultPdfPageSize: DEFAULT_USER_PREFERENCES.defaultPdfPageSize,
    defaultPdfMarginWidth: DEFAULT_USER_PREFERENCES.defaultPdfMarginWidth,
  }));
  const [mobileSheet, setMobileSheet] = useState<MobileSheet>('none');
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [isProjectsOpen, setIsProjectsOpen] = useState(false);
  const [isGridBuilderOpen, setIsGridBuilderOpen] = useState(false);
  const [editingGridPattern, setEditingGridPattern] =
    useState<EditableGridPatternInput | null>(null);
  const [cropModalTarget, setCropModalTarget] = useState<{
    projectId: string;
    mode: ImageCropMode;
  } | null>(null);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isCalibratingBox, setIsCalibratingBox] = useState(false);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);

  const quickUploadRef = useRef<HTMLInputElement>(null);
  const activeProjectIdRef = useRef<string>('');
  const activeKnittingProjectIdRef = useRef<string | null>(null);
  const currentUserRef = useRef<AuthUser | null>(null);
  const prefsHydratedUserIdRef = useRef<string | null>(null);
  const personalStatesRef = useRef<Record<string, ProjectPatternStateSnapshot>>({});
  const personalPinnedRef = useRef<string[]>([]);
  const preFocusPanelsRef = useRef<{ notesCollapsed: boolean; countersCollapsed: boolean } | null>(
    null
  );

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || null;
  const activeKnittingProject = activeKnittingProjectId
    ? knittingProjects.find((kp) => kp.id === activeKnittingProjectId) || null
    : null;

  const { syncStatus, hasUnsavedChanges, syncPendingNow, markSynced, markOffline } =
    useAutoSavePattern({
      userId: currentUser?.id ?? null,
      project: activeProject,
      activeKnittingProjectId,
      dirtyRevision,
      idleDelayMs: 2500,
    });

  useEffect(() => {
    activeKnittingProjectIdRef.current = activeKnittingProjectId;
  }, [activeKnittingProjectId]);

  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  // Sync browser back/forward navigation between / and /admin
  useEffect(() => {
    const onPopState = () => {
      setRoutePath(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback(
    async (targetPath: '/' | '/admin') => {
      if (targetPath === '/admin') {
        await syncPendingNow();
      }
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
        setRoutePath(targetPath);
      }
    },
    [syncPendingNow]
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    setStoredTheme(theme);
  }, [theme]);

  // Apply root UI scaling factor to html font-size so rem-based buttons & panels scale smoothly
  useEffect(() => {
    const safeScale = Number.isFinite(uiScale) ? Math.max(0.75, Math.min(1.35, uiScale)) : 1;
    document.documentElement.style.fontSize = `${Math.round(16 * safeScale * 100) / 100}px`;
  }, [uiScale]);

  const applyUserPreferences = useCallback((user: AuthUser) => {
    const stored = getStoredUserPreferences(user.id);
    const prefs: UserPreferences = {
      ...DEFAULT_USER_PREFERENCES,
      ...(stored || {}),
      ...(user.preferences || {}),
    };
    prefsHydratedUserIdRef.current = user.id;
    setTheme(prefs.theme === 'dark' ? 'dark' : 'light');
    setUiScale(
      typeof prefs.uiScale === 'number' && Number.isFinite(prefs.uiScale)
        ? Math.max(0.75, Math.min(1.35, Number(prefs.uiScale.toFixed(2))))
        : 1
    );
    setRightRailMode(
      prefs.rightRailMode === 'notes' || prefs.rightRailMode === 'counters'
        ? prefs.rightRailMode
        : 'split'
    );
    const nextFocus = Boolean(prefs.focusMode);
    setFocusMode(nextFocus);
    setCountersCollapsed(nextFocus ? true : Boolean(prefs.countersCollapsed));
    setNotesCollapsed(nextFocus ? true : Boolean(prefs.notesCollapsed));
    setShowCursorTuning(Boolean(prefs.showCursorTuning));
    setShowNoteMarkers(prefs.showNoteMarkers !== false);
    setPrefDefaults({
      showStitchCounter: prefs.showStitchCounter !== false,
      showStitchLine: prefs.showStitchLine !== false,
      defaultCounterBgOpacity: prefs.defaultCounterBgOpacity,
      defaultRowColor: prefs.defaultRowColor,
      defaultStitchColor: prefs.defaultStitchColor,
      defaultRepeatColor: prefs.defaultRepeatColor,
      defaultTapDirection: prefs.defaultTapDirection,
      defaultCursorColor: prefs.defaultCursorColor,
      defaultLineOpacity: prefs.defaultLineOpacity,
      defaultShowCenterLine: prefs.defaultShowCenterLine,
      defaultRowDirection: prefs.defaultRowDirection,
      defaultLinkRowToCursor: prefs.defaultLinkRowToCursor,
      defaultPdfPageSize: prefs.defaultPdfPageSize,
      defaultPdfMarginWidth: prefs.defaultPdfMarginWidth,
    });
  }, []);

  const currentUserId = currentUser?.id ?? null;

  // Persist workspace preferences locally + to MySQL whenever hydrated for the signed-in user
  useEffect(() => {
    if (!currentUserId || prefsHydratedUserIdRef.current !== currentUserId) return;
    const nextPrefs: UserPreferences = {
      theme,
      uiScale: Math.max(0.75, Math.min(1.35, Number(uiScale.toFixed(2)))),
      rightRailMode,
      countersCollapsed,
      notesCollapsed,
      showCursorTuning,
      showNoteMarkers,
      focusMode,
      ...prefDefaults,
    };
    setStoredUserPreferences(currentUserId, nextPrefs);
    const timer = window.setTimeout(() => {
      saveUserPreferencesOnServer(nextPrefs)
        .then((saved) => {
          setCurrentUser((prev) =>
            prev && prev.id === currentUserId ? { ...prev, preferences: saved } : prev
          );
        })
        .catch(() => {});
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    currentUserId,
    theme,
    uiScale,
    rightRailMode,
    countersCollapsed,
    notesCollapsed,
    showCursorTuning,
    showNoteMarkers,
    focusMode,
    prefDefaults,
  ]);

  const handleToggleFocusMode = useCallback(() => {
    if (!focusMode) {
      preFocusPanelsRef.current = {
        notesCollapsed,
        countersCollapsed,
      };
      setFocusMode(true);
      setNotesCollapsed(true);
      setCountersCollapsed(true);
      setIsCalibratingBox(false);
      setMobileSheet('none');
    } else {
      const saved = preFocusPanelsRef.current;
      preFocusPanelsRef.current = null;
      setFocusMode(false);
      setNotesCollapsed(saved ? saved.notesCollapsed : false);
      setCountersCollapsed(saved ? saved.countersCollapsed : false);
    }
  }, [countersCollapsed, focusMode, notesCollapsed]);

  const showToast = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3600);
  }, []);

  const ensureBinaryLoaded = useCallback(
    async (userId: string, project: PatternProject): Promise<PatternProject> => {
      if (project.fileData && project.fileData.byteLength > 0) {
        return project;
      }
      setIsLoadingFile(true);
      try {
        const buf = await fetchPatternBinary(project.id);
        const hydrated = { ...project, fileData: buf };
        await cacheProjectForUser(userId, hydrated);
        setProjects((prev) => prev.map((p) => (p.id === hydrated.id ? { ...p, fileData: buf } : p)));
        return hydrated;
      } finally {
        setIsLoadingFile(false);
      }
    },
    []
  );

  const loadUserWorkspace = useCallback(
    async (user: AuthUser) => {
      setIsInitializing(true);
      try {
        const cachedList = (await getCachedProjectsForUser(user.id)).map(normalizeProject);
        const cachedMap = new Map(cachedList.map((p) => [p.id, p]));

        let mergedProjects: PatternProject[] = [];
        let preferredId: string | null = null;
        let nextPinnedIds: string[] = [];
        let loadedFolders: LibraryFolder[] = getStoredLibraryFolders(user.id);
        let loadedKnittingProjects: KnittingProject[] = getStoredKnittingProjects(user.id);
        let preferredKpId: string | null = getStoredActiveKnittingProjectId(user.id);

        try {
          const [
            {
              patterns,
              lastActivePatternId,
              lastActiveProjectId,
              pinnedPatternIds: serverPinnedIds,
            },
            serverFolders,
            serverProjectsData,
          ] = await Promise.all([
            fetchServerPatterns(),
            fetchLibraryFolders().catch(() => loadedFolders),
            fetchKnittingProjects().catch(() => ({
              projects: loadedKnittingProjects,
              lastActiveProjectId: preferredKpId,
            })),
          ]);

          loadedFolders = serverFolders;
          setStoredLibraryFolders(user.id, loadedFolders);
          loadedKnittingProjects = serverProjectsData.projects;
          setStoredKnittingProjects(user.id, loadedKnittingProjects);

          if (patterns.length === 0) {
            const sampleBuf = await generateSampleChartBuffer();
            const now = Date.now();
            const sampleMeta = await uploadPatternToServer({
              name: 'Nordic Braided Cable (Sample)',
              sourceType: 'image',
              mimeType: 'image/png',
              pageCount: 1,
              fileData: sampleBuf,
              currentPage: 1,
              cursor: { ...DEFAULT_CURSOR_STATE, xPercent: 50, yPercent: 65.5 },
              counters: {
                ...DEFAULT_COUNTER_STATE,
                rowCount: 3,
                targetRows: 16,
                stitchCount: 8,
                targetStitches: 16,
              },
              notes: [
                {
                  id: createId(),
                  pageNumber: 1,
                  yPercent: 60.5,
                  xPercent: 50,
                  rowNumber: 3,
                  stitchNumber: 8,
                  text: 'First 2/2 cable crossing row — check yarn tension before crossing.',
                  createdAt: now,
                  updatedAt: now,
                },
              ],
              isSample: true,
            });
            const sampleProj: PatternProject = {
              ...mergeSummaryWithCache(sampleMeta, undefined),
              fileData: sampleBuf,
            };
            await cacheProjectForUser(user.id, sampleProj);
            mergedProjects = [sampleProj];
            preferredId = sampleProj.id;
            nextPinnedIds = [];
          } else {
            mergedProjects = patterns.map((summary) =>
              mergeSummaryWithCache(summary, cachedMap.get(summary.id))
            );
            for (const p of mergedProjects) {
              if (p.fileData.byteLength > 0) {
                cacheProjectForUser(user.id, p).catch(() => {});
              }
            }
            preferredId = lastActivePatternId || getStoredActiveProjectId(user.id);
            const mergedIds = new Set(mergedProjects.map((p) => p.id));
            nextPinnedIds = (serverPinnedIds || []).filter((entry) => {
              const parsed = parsePinnedEntry(entry);
              return Boolean(parsed && mergedIds.has(parsed.patternId));
            });
            setStoredPinnedPatternIds(user.id, nextPinnedIds);
          }

          preferredKpId =
            serverProjectsData.lastActiveProjectId ??
            lastActiveProjectId ??
            user.lastActiveProjectId ??
            getStoredActiveKnittingProjectId(user.id);
          markSynced();
        } catch {
          // Offline fallback using user's cached IndexedDB patterns
          if (cachedList.length > 0) {
            mergedProjects = cachedList;
            preferredId = getStoredActiveProjectId(user.id);
            const mergedIds = new Set(mergedProjects.map((p) => p.id));
            nextPinnedIds = getStoredPinnedPatternIds(user.id).filter((entry) => {
              const parsed = parsePinnedEntry(entry);
              return Boolean(parsed && mergedIds.has(parsed.patternId));
            });
            markOffline();
          } else {
            throw new Error('Could not reach server to load your patterns.');
          }
        }

        // Record personal workspace snapshots before any active knitting project override is overlayed
        const nextPersonalStates: Record<string, ProjectPatternStateSnapshot> = {};
        for (const p of mergedProjects) {
          nextPersonalStates[p.id] = toPatternSnapshot(p);
        }
        personalStatesRef.current = nextPersonalStates;
        personalPinnedRef.current = nextPinnedIds;

        const mergedIdSet = new Set(mergedProjects.map((p) => p.id));
        const activeKp =
          preferredKpId && loadedKnittingProjects.some((kp) => kp.id === preferredKpId)
            ? loadedKnittingProjects.find((kp) => kp.id === preferredKpId) || null
            : null;

        let workingProjects = mergedProjects;
        let workingPinnedIds = nextPinnedIds;

        if (activeKp) {
          workingPinnedIds = activeKp.pinnedPatternIds.filter((entry) => {
            const parsed = parsePinnedEntry(entry);
            return Boolean(parsed && mergedIdSet.has(parsed.patternId));
          });
          workingProjects = mergedProjects.map((p) => {
            const snap = activeKp.patternStates[p.id];
            if (!snap) return p;
            return {
              ...p,
              currentPage: snap.currentPage,
              cursor: normalizeCursor(snap.cursor),
              counters: normalizeCounters(snap.counters),
              notes: Array.isArray(snap.notes) ? snap.notes : [],
              updatedAt: snap.updatedAt,
            };
          });
          if (activeKp.activePatternId && mergedIdSet.has(activeKp.activePatternId)) {
            preferredId = activeKp.activePatternId;
          } else if (activeKp.patternIds.some((pid) => mergedIdSet.has(pid))) {
            preferredId = activeKp.patternIds.find((pid) => mergedIdSet.has(pid)) || preferredId;
          }
        }

        const chosen =
          workingProjects.find((p) => p.id === preferredId) || workingProjects[0] || null;
        setFolders(loadedFolders);
        setKnittingProjects(loadedKnittingProjects);
        setActiveKnittingProjectId(activeKp ? activeKp.id : null);
        setStoredActiveKnittingProjectId(user.id, activeKp ? activeKp.id : null);
        setProjects(workingProjects);
        setPinnedPatternIds(workingPinnedIds);
        if (chosen) {
          setActiveProjectId(chosen.id);
          setStoredActiveProjectId(user.id, chosen.id);
          if (chosen.fileData.byteLength === 0) {
            await ensureBinaryLoaded(user.id, chosen);
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load workspace.', 'error');
      } finally {
        setIsInitializing(false);
      }
    },
    [ensureBinaryLoaded, markOffline, markSynced, showToast]
  );

  const loadUserWorkspaceRef = useRef(loadUserWorkspace);
  loadUserWorkspaceRef.current = loadUserWorkspace;

  // Initial session check strictly once on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await getSessionStatus();
        if (cancelled) return;
        setHasAdmin(session.hasAdmin);
        setRequiresSetupCode(session.requiresSetupCode);
        setAdminNetworkAllowed(Boolean(session.adminNetworkAllowed));
        if (session.user) {
          setCurrentUser(session.user);
          applyUserPreferences(session.user);
          await loadUserWorkspaceRef.current(session.user);
        } else {
          setIsInitializing(false);
        }
      } catch {
        if (!cancelled) {
          setIsInitializing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyUserPreferences]);

  // Pull fresh cross-device updates when returning to this tab without pending local edits
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && currentUserRef.current && !hasUnsavedChanges()) {
        fetchServerPatterns()
          .then(({ patterns, pinnedPatternIds: serverPinnedIds }) => {
            setProjects((prev) => {
              const prevMap = new Map(prev.map((p) => [p.id, p]));
              return patterns.map((summary) => {
                const existing = prevMap.get(summary.id);
                if (existing && existing.updatedAt >= summary.updatedAt) {
                  return {
                    ...existing,
                    name: summary.name,
                    isPublic: Boolean(summary.isPublic),
                    hasGridData: Boolean(summary.hasGridData ?? existing.hasGridData),
                    ownerDisplayName: summary.ownerDisplayName || existing.ownerDisplayName,
                    thumbnailDataUrl: summary.thumbnailDataUrl ?? null,
                    sharedWithUsernames: summary.sharedWithUsernames,
                    createdAt: summary.createdAt ?? existing.createdAt,
                    lastAccessedAt: Math.max(
                      summary.lastAccessedAt ?? 0,
                      existing.lastAccessedAt ?? 0
                    ),
                  };
                }
                return mergeSummaryWithCache(summary, existing);
              });
            });
            if (Array.isArray(serverPinnedIds)) {
              const accessibleIds = new Set(patterns.map((p) => p.id));
              const validPinned = serverPinnedIds.filter((entry) => {
                const parsed = parsePinnedEntry(entry);
                return Boolean(parsed && accessibleIds.has(parsed.patternId));
              });
              setPinnedPatternIds(validPinned);
              if (currentUserRef.current) {
                setStoredPinnedPatternIds(currentUserRef.current.id, validPinned);
              }
            }
            markSynced();
          })
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hasUnsavedChanges, markSynced]);

  const updateActiveProject = useCallback(
    (updater: (prev: PatternProject) => PatternProject) => {
      const user = currentUserRef.current;
      if (!user) return;
      const targetId = activeProjectIdRef.current;
      const kpId = activeKnittingProjectIdRef.current;

      setProjects((prev) => {
        const current = prev.find((p) => p.id === targetId) || prev[0];
        if (!current) return prev;
        const now = Date.now();
        const next = { ...updater(current), updatedAt: now, lastAccessedAt: now };
        const snap = toPatternSnapshot(next);
        if (!kpId) {
          personalStatesRef.current[next.id] = snap;
        } else {
          setKnittingProjects((kps) => {
            const nextKps = kps.map((kp) => {
              if (kp.id !== kpId) return kp;
              const nextIds = kp.patternIds.includes(next.id)
                ? kp.patternIds
                : [...kp.patternIds, next.id];
              return {
                ...kp,
                patternIds: nextIds,
                activePatternId: next.id,
                patternStates: { ...kp.patternStates, [next.id]: snap },
                updatedAt: next.updatedAt,
              };
            });
            setStoredKnittingProjects(user.id, nextKps);
            return nextKps;
          });
        }
        return prev.map((p) => (p.id === next.id ? next : p));
      });
      setDirtyRevision((r) => r + 1);
    },
    []
  );

  const handleSelectProject = async (id: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    const accessedAt = Date.now();
    setActiveProjectId(id);
    setStoredActiveProjectId(user.id, id);
    setActiveNoteId(null);
    setIsCalibratingBox(false);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const touched = { ...p, lastAccessedAt: accessedAt };
        if (touched.fileData.byteLength > 0) {
          cacheProjectForUser(user.id, touched).catch(() => {});
        }
        return touched;
      })
    );

    const kpId = activeKnittingProjectIdRef.current;
    if (kpId) {
      const currentKp = knittingProjects.find((kp) => kp.id === kpId);
      const nextPatternIds =
        currentKp && !currentKp.patternIds.includes(id)
          ? [...currentKp.patternIds, id]
          : currentKp?.patternIds;
      updateKnittingProjectOnServer(kpId, {
        activePatternId: id,
        ...(nextPatternIds ? { patternIds: nextPatternIds } : {}),
      })
        .then((savedKp) => {
          setKnittingProjects((prev) =>
            prev.map((kp) => (kp.id === savedKp.id ? savedKp : kp))
          );
        })
        .catch(() => {});
    } else {
      setActivePatternOnServer(id).catch(() => {});
    }

    const target = projects.find((p) => p.id === id);
    if (target && target.fileData.byteLength === 0) {
      ensureBinaryLoaded(user.id, target).catch((err) => {
        showToast(err instanceof Error ? err.message : 'Unable to load pattern file.', 'error');
      });
    }
  };

  const handleSelectPinnedItem = async (patternId: string, pageNumber: number | null) => {
    await handleSelectProject(patternId);
    if (pageNumber !== null && pageNumber >= 1) {
      const user = currentUserRef.current;
      let pageUpdated = false;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== patternId) return p;
          const clampedPage = Math.min(Math.max(1, p.pageCount || pageNumber), pageNumber);
          if (p.currentPage === clampedPage) return p;
          pageUpdated = true;
          const updated = { ...p, currentPage: clampedPage, updatedAt: Date.now() };
          if (user && !activeKnittingProjectIdRef.current) {
            personalStatesRef.current[updated.id] = toPatternSnapshot(updated);
            cacheProjectForUser(user.id, updated).catch(() => {});
          }
          return updated;
        })
      );
      if (pageUpdated) {
        setDirtyRevision((r) => r + 1);
      }
    }
  };

  const handleUploadFile = async (file: File, folderId?: string | null) => {
    const user = currentUserRef.current;
    if (!user) {
      throw new Error('You must be signed in to upload patterns.');
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name);

    if (!isPdf && !isImage) {
      throw new Error('Please choose a PDF document or an image file (PNG, JPG, WebP).');
    }

    const buffer = await file.arrayBuffer();
    const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Knitting Pattern';
    const initialCursor: CursorState = {
      ...DEFAULT_CURSOR_STATE,
      yPercent: isPdf ? 20 : 50,
      rowDirection:
        prefDefaults.defaultRowDirection === 'auto'
          ? isPdf
            ? 'top-down'
            : 'bottom-up'
          : prefDefaults.defaultRowDirection,
      color: prefDefaults.defaultCursorColor,
      lineOpacity: prefDefaults.defaultLineOpacity,
      showCenterLine: prefDefaults.defaultShowCenterLine,
      linkRowToCursor: prefDefaults.defaultLinkRowToCursor,
      showVertical: prefDefaults.showStitchLine,
    };
    const initialCounters: CounterState = {
      ...DEFAULT_COUNTER_STATE,
      rowCount: 1,
      targetRows: null,
      stitchCount: 1,
      targetStitches: null,
      rowColor: prefDefaults.defaultRowColor,
      stitchColor: prefDefaults.defaultStitchColor,
      repeatColor: prefDefaults.defaultRepeatColor,
      rowBgOpacity: prefDefaults.defaultCounterBgOpacity,
      stitchBgOpacity: prefDefaults.defaultCounterBgOpacity,
      repeatBgOpacity: prefDefaults.defaultCounterBgOpacity,
      rowTapDirection: prefDefaults.defaultTapDirection,
      stitchTapDirection: prefDefaults.defaultTapDirection,
      repeatTapDirection: prefDefaults.defaultTapDirection,
    };

    const serverMeta = await uploadPatternToServer({
      name: cleanName,
      sourceType: isPdf ? 'pdf' : 'image',
      mimeType: file.type || (isPdf ? 'application/pdf' : 'image/png'),
      pageCount: 1,
      fileData: buffer,
      currentPage: 1,
      cursor: initialCursor,
      counters: initialCounters,
      notes: [],
      folderId: folderId ?? null,
    });

    const newProject: PatternProject = {
      ...mergeSummaryWithCache(serverMeta, undefined),
      fileData: buffer,
    };

    await cacheProjectForUser(user.id, newProject);
    personalStatesRef.current[newProject.id] = toPatternSnapshot(newProject);
    setProjects((prev) => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    setStoredActiveProjectId(user.id, newProject.id);
    setActiveNoteId(null);
    setIsCalibratingBox(false);
    markSynced();
    showToast(`Saved "${newProject.name}" to your library.`);
  };

  const handleOpenEditGrid = async (id: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    const target = projects.find((p) => p.id === id);
    if (!target) {
      throw new Error('Pattern not found.');
    }
    if (target.isOwner === false) {
      throw new Error('Only the pattern owner can edit this custom grid pattern.');
    }

    let gridData: CustomGridData | null = target.gridData || null;
    if (!gridData) {
      gridData = await fetchPatternGridData(id);
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          const updated = { ...p, gridData, hasGridData: true };
          cacheProjectForUser(user.id, updated).catch(() => {});
          return updated;
        })
      );
    }

    setEditingGridPattern({
      id: target.id,
      title: target.name,
      isPublic: Boolean(target.isPublic),
      gridData,
    });
    setIsLibraryOpen(false);
    setIsGridBuilderOpen(true);
  };

  const handleSaveGridPattern = async (
    rendered: RenderedGridPng,
    title: string,
    rows: number,
    cols: number,
    gridData: CustomGridData,
    isPublic: boolean,
    editingPatternId?: string
  ) => {
    const user = currentUserRef.current;
    if (!user) {
      throw new Error('You must be signed in to save patterns.');
    }

    const cleanName = title.trim() || 'Custom Grid Pattern';

    if (editingPatternId) {
      const res = await updatePatternGridOnServer(editingPatternId, {
        name: cleanName,
        fileData: rendered.buffer,
        gridData,
        isPublic,
      });

      let updatedProject: PatternProject | null = null;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== editingPatternId) return p;
          updatedProject = {
            ...p,
            name: res.name,
            fileData: rendered.buffer,
            gridData,
            hasGridData: true,
            isPublic: res.isPublic,
            cursor: {
              ...p.cursor,
              stepXPercent: rendered.stepXPercent,
              stepYPercent: rendered.stepYPercent,
              bandHeightPercent: rendered.stepYPercent,
              bandWidthPercent: rendered.stepXPercent,
            },
            counters: {
              ...p.counters,
              targetRows: rows,
              targetStitches: cols,
            },
            updatedAt: res.updatedAt,
          };
          return updatedProject;
        })
      );
      if (updatedProject) {
        await cacheProjectForUser(user.id, updatedProject);
      }
      setEditingGridPattern(null);
      setActiveProjectId(editingPatternId);
      setStoredActiveProjectId(user.id, editingPatternId);
      setIsCalibratingBox(false);
      markSynced();
      showToast(`Updated "${cleanName}" (${rows}×${cols} grid).`);
      return;
    }

    const initialCursor: CursorState = {
      ...DEFAULT_CURSOR_STATE,
      xPercent: rendered.startXPercent,
      yPercent: rendered.startYPercent,
      stepXPercent: rendered.stepXPercent,
      stepYPercent: rendered.stepYPercent,
      bandHeightPercent: rendered.stepYPercent,
      bandWidthPercent: rendered.stepXPercent,
      rowDirection:
        prefDefaults.defaultRowDirection === 'auto'
          ? 'bottom-up'
          : prefDefaults.defaultRowDirection,
      showHorizontal: true,
      showVertical: prefDefaults.showStitchLine,
      color: prefDefaults.defaultCursorColor,
      lineOpacity: prefDefaults.defaultLineOpacity,
      showCenterLine: prefDefaults.defaultShowCenterLine,
      linkRowToCursor: prefDefaults.defaultLinkRowToCursor,
    };
    const initialCounters: CounterState = {
      ...DEFAULT_COUNTER_STATE,
      rowCount: 1,
      targetRows: rows,
      stitchCount: 1,
      targetStitches: cols,
      rowColor: prefDefaults.defaultRowColor,
      stitchColor: prefDefaults.defaultStitchColor,
      repeatColor: prefDefaults.defaultRepeatColor,
      rowBgOpacity: prefDefaults.defaultCounterBgOpacity,
      stitchBgOpacity: prefDefaults.defaultCounterBgOpacity,
      repeatBgOpacity: prefDefaults.defaultCounterBgOpacity,
      rowTapDirection: prefDefaults.defaultTapDirection,
      stitchTapDirection: prefDefaults.defaultTapDirection,
      repeatTapDirection: prefDefaults.defaultTapDirection,
    };

    const serverMeta = await uploadPatternToServer({
      name: cleanName,
      sourceType: 'image',
      mimeType: 'image/png',
      pageCount: 1,
      fileData: rendered.buffer,
      currentPage: 1,
      cursor: initialCursor,
      counters: initialCounters,
      notes: [],
      isPublic,
      gridData,
    });

    const newProject: PatternProject = {
      ...mergeSummaryWithCache(serverMeta, undefined),
      fileData: rendered.buffer,
      gridData,
      hasGridData: true,
      isPublic,
    };

    await cacheProjectForUser(user.id, newProject);
    setProjects((prev) => [newProject, ...prev]);
    setEditingGridPattern(null);
    setActiveProjectId(newProject.id);
    setStoredActiveProjectId(user.id, newProject.id);
    setActiveNoteId(null);
    setIsCalibratingBox(false);
    markSynced();
    showToast(`Created "${newProject.name}" (${rows}×${cols} grid).`);
  };

  const handleDeleteProject = async (id: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    await deletePatternOnServer(id);
    await removeCachedProjectForUser(user.id, id);
    setPinnedPatternIds((prev) => {
      const next = prev.filter((entry) => {
        const parsed = parsePinnedEntry(entry);
        return !parsed || parsed.patternId !== id;
      });
      if (next.length === prev.length) return prev;
      setStoredPinnedPatternIds(user.id, next);
      setPinnedPatternsOnServer(next).catch(() => {});
      return next;
    });
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (id === activeProjectId && remaining.length > 0) {
        const nextId = remaining[0].id;
        setActiveProjectId(nextId);
        setStoredActiveProjectId(user.id, nextId);
        setActivePatternOnServer(nextId).catch(() => {});
        if (remaining[0].fileData.byteLength === 0) {
          ensureBinaryLoaded(user.id, remaining[0]).catch(() => {});
        }
      }
      return remaining;
    });
  };

  const handleRenameProject = async (id: string, newName: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    const res = await updatePatternMetaOnServer(id, { name: newName });
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const updated = { ...p, name: res.name, updatedAt: res.updatedAt };
        cacheProjectForUser(user.id, updated).catch(() => {});
        return updated;
      })
    );
  };

  const handleTogglePublic = async (id: string, nextIsPublic: boolean) => {
    const user = currentUserRef.current;
    if (!user) return;
    const res = await updatePatternMetaOnServer(id, { isPublic: nextIsPublic });
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const updated = { ...p, isPublic: res.isPublic, updatedAt: res.updatedAt };
        cacheProjectForUser(user.id, updated).catch(() => {});
        return updated;
      })
    );
    showToast(
      res.isPublic
        ? 'Pattern is now Public — any user can view and track it.'
        : 'Pattern is now Private.'
    );
  };

  const handleUpdateSharing = async (id: string, sharedWithUsernames: string[]) => {
    const res = await updatePatternMetaOnServer(id, { sharedWithUsernames });
    setProjects((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, sharedWithUsernames: res.sharedWithUsernames } : p
      )
    );
  };

  const handleUpdateThumbnail = async (id: string, thumbnailDataUrl: string | null) => {
    const user = currentUserRef.current;
    if (!user) return;
    const res = await updatePatternThumbnailOnServer(id, thumbnailDataUrl);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const updated = {
          ...p,
          thumbnailDataUrl: res.thumbnailDataUrl,
          updatedAt: res.updatedAt,
        };
        cacheProjectForUser(user.id, updated).catch(() => {});
        return updated;
      })
    );
    showToast(thumbnailDataUrl ? 'Pattern thumbnail updated.' : 'Pattern thumbnail removed.');
  };

  const handleOpenCropForProject = async (id: string, mode: ImageCropMode) => {
    const user = currentUserRef.current;
    if (!user) return;
    const target = projects.find((p) => p.id === id);
    if (!target) {
      throw new Error('Pattern not found.');
    }
    if (target.sourceType !== 'image' && target.sourceType !== 'pdf') {
      throw new Error('Cropping is supported for image and PDF patterns.');
    }
    if (mode === 'thumbnail' && target.sourceType !== 'pdf' && target.isOwner === false) {
      throw new Error('Only the pattern owner can update the pattern thumbnail.');
    }
    if (target.fileData.byteLength === 0) {
      await ensureBinaryLoaded(user.id, target);
    }
    setIsLibraryOpen(false);
    setCropModalTarget({ projectId: id, mode });
  };

  const handleApplyDisplayCrop = async (projectId: string, crop: ImageCropRect | null) => {
    const user = currentUserRef.current;
    if (!user) return;
    const now = Date.now();
    let updatedTarget: PatternProject | null = null;
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        updatedTarget = {
          ...p,
          cursor: {
            ...p.cursor,
            imageCrop: crop,
          },
          updatedAt: now,
        };
        return updatedTarget;
      })
    );

    if (updatedTarget) {
      const targetProj = updatedTarget as PatternProject;
      await cacheProjectForUser(user.id, targetProj);
      if (projectId === activeProjectIdRef.current) {
        setDirtyRevision((r) => r + 1);
      } else {
        await savePatternStateToServer(projectId, {
          currentPage: targetProj.currentPage,
          pageCount: targetProj.pageCount,
          cursor: targetProj.cursor,
          counters: targetProj.counters,
          notes: targetProj.notes,
        }).catch(() => {});
      }
    }

    showToast(
      crop
        ? 'Applied display crop — borders hidden.'
        : 'Restored full uploaded pattern image.'
    );
  };

  const handleApplyPdfPageCrops = async (
    projectId: string,
    pageCrops: Record<string, ImageCropRect> | null,
    viewedPage?: number
  ) => {
    const user = currentUserRef.current;
    if (!user) return;
    const now = Date.now();
    let updatedTarget: PatternProject | null = null;
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const nextPage =
          typeof viewedPage === 'number' && viewedPage >= 1
            ? Math.min(Math.max(1, p.pageCount || viewedPage), viewedPage)
            : p.currentPage;
        updatedTarget = {
          ...p,
          currentPage: nextPage,
          cursor: {
            ...p.cursor,
            pageCrops,
          },
          updatedAt: now,
        };
        return updatedTarget;
      })
    );

    if (updatedTarget) {
      const targetProj = updatedTarget as PatternProject;
      await cacheProjectForUser(user.id, targetProj);
      if (projectId === activeProjectIdRef.current) {
        setDirtyRevision((r) => r + 1);
      } else {
        await savePatternStateToServer(projectId, {
          currentPage: targetProj.currentPage,
          pageCount: targetProj.pageCount,
          cursor: targetProj.cursor,
          counters: targetProj.counters,
          notes: targetProj.notes,
        }).catch(() => {});
      }
    }

    const editedCount = pageCrops ? Object.keys(pageCrops).length : 0;
    showToast(
      editedCount > 0
        ? `Applied crop & alignment to ${editedCount} PDF ${editedCount === 1 ? 'page' : 'pages'}.`
        : 'Restored full original PDF pages.'
    );
  };

  const handleCreatePatternFromCapture = async (payload: CapturePatternPayload) => {
    const user = currentUserRef.current;
    if (!user) {
      throw new Error('You must be signed in to create patterns.');
    }

    const cleanName = payload.name.trim() || 'Captured Pattern';
    const initialCursor: CursorState = {
      ...DEFAULT_CURSOR_STATE,
      xPercent: 50,
      yPercent: 50,
      rowDirection:
        prefDefaults.defaultRowDirection === 'auto'
          ? 'bottom-up'
          : prefDefaults.defaultRowDirection,
      showHorizontal: true,
      showVertical: prefDefaults.showStitchLine,
      color: prefDefaults.defaultCursorColor,
      lineOpacity: prefDefaults.defaultLineOpacity,
      showCenterLine: prefDefaults.defaultShowCenterLine,
      linkRowToCursor: prefDefaults.defaultLinkRowToCursor,
    };
    const initialCounters: CounterState = {
      ...DEFAULT_COUNTER_STATE,
      rowCount: 1,
      targetRows: null,
      stitchCount: 1,
      targetStitches: null,
      rowColor: prefDefaults.defaultRowColor,
      stitchColor: prefDefaults.defaultStitchColor,
      repeatColor: prefDefaults.defaultRepeatColor,
      rowBgOpacity: prefDefaults.defaultCounterBgOpacity,
      stitchBgOpacity: prefDefaults.defaultCounterBgOpacity,
      repeatBgOpacity: prefDefaults.defaultCounterBgOpacity,
      rowTapDirection: prefDefaults.defaultTapDirection,
      stitchTapDirection: prefDefaults.defaultTapDirection,
      repeatTapDirection: prefDefaults.defaultTapDirection,
    };

    const serverMeta = await uploadPatternToServer({
      name: cleanName,
      sourceType: 'image',
      mimeType: 'image/png',
      pageCount: 1,
      fileData: payload.fileData,
      currentPage: 1,
      cursor: initialCursor,
      counters: initialCounters,
      notes: [],
      isPublic: payload.isPublic,
      thumbnailDataUrl: payload.thumbnailDataUrl,
    });

    const newProject: PatternProject = {
      ...mergeSummaryWithCache(serverMeta, undefined),
      fileData: payload.fileData,
      thumbnailDataUrl: serverMeta.thumbnailDataUrl ?? payload.thumbnailDataUrl,
      isPublic: serverMeta.isPublic ?? payload.isPublic,
    };

    await cacheProjectForUser(user.id, newProject);
    setProjects((prev) => [newProject, ...prev]);

    if (payload.openAfterCreate) {
      setActiveProjectId(newProject.id);
      setStoredActiveProjectId(user.id, newProject.id);
      setActivePatternOnServer(newProject.id).catch(() => {});
      setActiveNoteId(null);
      setIsCalibratingBox(false);
    }

    markSynced();
    showToast(`Created "${newProject.name}" from captured region.`);
  };

  const handleSetPinnedPatterns = useCallback(
    (nextIds: string[]) => {
      const user = currentUserRef.current;
      if (!user) return;
      const uniqueIds = Array.from(new Set(nextIds));
      setPinnedPatternIds(uniqueIds);

      const kpId = activeKnittingProjectIdRef.current;
      if (kpId) {
        setKnittingProjects((prev) => {
          const nextKps = prev.map((kp) =>
            kp.id === kpId ? { ...kp, pinnedPatternIds: uniqueIds, updatedAt: Date.now() } : kp
          );
          setStoredKnittingProjects(user.id, nextKps);
          return nextKps;
        });
        updateKnittingProjectOnServer(kpId, { pinnedPatternIds: uniqueIds }).catch(() => {
          showToast('Saved project toolbar locally; server sync will retry.', 'error');
        });
      } else {
        personalPinnedRef.current = uniqueIds;
        setStoredPinnedPatternIds(user.id, uniqueIds);
        setPinnedPatternsOnServer(uniqueIds).catch(() => {
          showToast('Saved quick-switch bar locally; server sync will retry.', 'error');
        });
      }
    },
    [showToast]
  );

  const handleTogglePinPattern = useCallback(
    (id: string) => {
      const next = pinnedPatternIds.includes(id)
        ? pinnedPatternIds.filter((pid) => pid !== id)
        : [...pinnedPatternIds, id];
      handleSetPinnedPatterns(next);
    },
    [handleSetPinnedPatterns, pinnedPatternIds]
  );

  // Folder Organization Handlers
  const handleCreateFolder = async (name: string, parentId: string | null) => {
    const user = currentUserRef.current;
    if (!user) return;
    const created = await createLibraryFolderOnServer(name, parentId);
    setFolders((prev) => {
      const next = [...prev, created];
      setStoredLibraryFolders(user.id, next);
      return next;
    });
    showToast(`Created folder "${created.name}".`);
  };

  const handleRenameFolder = async (folderId: string, name: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    const updated = await updateLibraryFolderOnServer(folderId, { name });
    if (!updated) return;
    setFolders((prev) => {
      const next = prev.map((f) => (f.id === folderId ? updated : f));
      setStoredLibraryFolders(user.id, next);
      return next;
    });
  };

  const handleDeleteFolder = async (folderId: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    await deleteLibraryFolderOnServer(folderId);
    setFolders((prev) => {
      const remaining = prev.filter((f) => f.id !== folderId && f.parentId !== folderId);
      setStoredLibraryFolders(user.id, remaining);
      return remaining;
    });
    setProjects((prev) =>
      prev.map((p) => (p.folderId === folderId ? { ...p, folderId: null } : p))
    );
    showToast('Folder removed; patterns moved to Unfiled.');
  };

  const handleMovePatternToFolder = async (patternId: string, folderId: string | null) => {
    const user = currentUserRef.current;
    if (!user) return;
    const assignedFolderId = await assignPatternFolderOnServer(patternId, folderId);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== patternId) return p;
        const updated = { ...p, folderId: assignedFolderId };
        if (!activeKnittingProjectIdRef.current) {
          cacheProjectForUser(user.id, updated).catch(() => {});
        }
        return updated;
      })
    );
  };

  // Multi-Pattern Knitting Project Handlers
  const handleSelectKnittingProject = async (targetKpId: string | null) => {
    const user = currentUserRef.current;
    if (!user) return;
    await syncPendingNow();

    const accessibleIds = new Set(projects.map((p) => p.id));
    if (targetKpId === null) {
      setActiveKnittingProjectId(null);
      setStoredActiveKnittingProjectId(user.id, null);
      setActiveKnittingProjectOnServer(null).catch(() => {});

      const restoredPinned = personalPinnedRef.current.filter((entry) => {
        const parsed = parsePinnedEntry(entry);
        return Boolean(parsed && accessibleIds.has(parsed.patternId));
      });
      setPinnedPatternIds(restoredPinned);

      setProjects((prev) =>
        prev.map((p) => {
          const snap = personalStatesRef.current[p.id];
          if (!snap) return p;
          return {
            ...p,
            currentPage: snap.currentPage,
            cursor: normalizeCursor(snap.cursor),
            counters: normalizeCounters(snap.counters),
            notes: Array.isArray(snap.notes) ? snap.notes : [],
            updatedAt: snap.updatedAt,
          };
        })
      );
      showToast('Switched to Personal Workspace.');
      return;
    }

    const targetKp = knittingProjects.find((kp) => kp.id === targetKpId);
    if (!targetKp) return;

    setActiveKnittingProjectId(targetKp.id);
    setStoredActiveKnittingProjectId(user.id, targetKp.id);
    setActiveKnittingProjectOnServer(targetKp.id).catch(() => {});

    const nextPins = targetKp.pinnedPatternIds.filter((entry) => {
      const parsed = parsePinnedEntry(entry);
      return Boolean(parsed && accessibleIds.has(parsed.patternId));
    });
    setPinnedPatternIds(nextPins);

    setProjects((prev) =>
      prev.map((p) => {
        const projSnap = targetKp.patternStates[p.id];
        const fallbackSnap = personalStatesRef.current[p.id];
        const snap = projSnap || fallbackSnap;
        if (!snap) return p;
        return {
          ...p,
          currentPage: snap.currentPage,
          cursor: normalizeCursor(snap.cursor),
          counters: normalizeCounters(snap.counters),
          notes: Array.isArray(snap.notes) ? snap.notes : [],
          updatedAt: snap.updatedAt,
        };
      })
    );

    const nextActivePatternId =
      targetKp.activePatternId && accessibleIds.has(targetKp.activePatternId)
        ? targetKp.activePatternId
        : targetKp.patternIds.find((pid) => accessibleIds.has(pid)) || activeProjectId;

    if (nextActivePatternId && nextActivePatternId !== activeProjectId) {
      setActiveProjectId(nextActivePatternId);
      setStoredActiveProjectId(user.id, nextActivePatternId);
      const targetPat = projects.find((p) => p.id === nextActivePatternId);
      if (targetPat && targetPat.fileData.byteLength === 0) {
        ensureBinaryLoaded(user.id, targetPat).catch(() => {});
      }
    }
    showToast(`Opened project "${targetKp.name}".`);
  };

  const handleCreateKnittingProject = async (payload: {
    name: string;
    patternIds: string[];
    pinnedPatternIds: string[];
    seedFromCurrentStates: boolean;
  }) => {
    const user = currentUserRef.current;
    if (!user) return;
    const seedStates: Record<string, ProjectPatternStateSnapshot> = {};
    if (payload.seedFromCurrentStates) {
      for (const pid of payload.patternIds) {
        const proj = projects.find((p) => p.id === pid);
        if (proj) {
          seedStates[pid] = toPatternSnapshot(proj);
        }
      }
    }

    const created = await createKnittingProjectOnServer({
      name: payload.name,
      patternIds: payload.patternIds,
      activePatternId: payload.patternIds[0] ?? activeProjectId ?? null,
      pinnedPatternIds: payload.pinnedPatternIds,
      patternStates: seedStates,
    });

    setKnittingProjects((prev) => {
      const next = [created, ...prev];
      setStoredKnittingProjects(user.id, next);
      return next;
    });

    // Activate newly created project immediately
    setActiveKnittingProjectId(created.id);
    setStoredActiveKnittingProjectId(user.id, created.id);
    setActiveKnittingProjectOnServer(created.id).catch(() => {});
    setPinnedPatternIds(created.pinnedPatternIds);
    if (created.activePatternId && created.activePatternId !== activeProjectId) {
      setActiveProjectId(created.activePatternId);
      setStoredActiveProjectId(user.id, created.activePatternId);
      const pat = projects.find((p) => p.id === created.activePatternId);
      if (pat && pat.fileData.byteLength === 0) {
        ensureBinaryLoaded(user.id, pat).catch(() => {});
      }
    }
    showToast(`Created project "${created.name}".`);
  };

  const handleUpdateKnittingProject = async (
    kpId: string,
    patch: {
      name?: string;
      patternIds?: string[];
      pinnedPatternIds?: string[];
    }
  ) => {
    const user = currentUserRef.current;
    if (!user) return;
    const updated = await updateKnittingProjectOnServer(kpId, patch);
    setKnittingProjects((prev) => {
      const next = prev.map((kp) => (kp.id === kpId ? updated : kp));
      setStoredKnittingProjects(user.id, next);
      return next;
    });
    if (activeKnittingProjectIdRef.current === kpId && patch.pinnedPatternIds) {
      setPinnedPatternIds(updated.pinnedPatternIds);
    }
  };

  const handleDeleteKnittingProject = async (kpId: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    await deleteKnittingProjectOnServer(kpId);
    setKnittingProjects((prev) => {
      const remaining = prev.filter((kp) => kp.id !== kpId);
      setStoredKnittingProjects(user.id, remaining);
      return remaining;
    });
    if (activeKnittingProjectIdRef.current === kpId) {
      await handleSelectKnittingProject(null);
    }
    showToast('Deleted knitting project.');
  };

  const handleTogglePatternInActiveKnittingProject = async (patternId: string) => {
    if (!activeKnittingProject) return;
    const exists = activeKnittingProject.patternIds.includes(patternId);
    const nextIds = exists
      ? activeKnittingProject.patternIds.filter((id) => id !== patternId)
      : [...activeKnittingProject.patternIds, patternId];
    const nextPinned = exists
      ? activeKnittingProject.pinnedPatternIds.filter((entry) => {
          const parsed = parsePinnedEntry(entry);
          return !parsed || parsed.patternId !== patternId;
        })
      : activeKnittingProject.pinnedPatternIds;
    await handleUpdateKnittingProject(activeKnittingProject.id, {
      patternIds: nextIds,
      pinnedPatternIds: nextPinned,
    });
  };

  // Copy & Paste Region Handlers
  const handleCopyClipFromCapture = useCallback(
    (
      sourceProject: PatternProject,
      payload: {
        sourcePageNumber: number;
        fileData: ArrayBuffer;
        width: number;
        height: number;
      }
    ) => {
      const blob = new Blob([payload.fileData], { type: 'image/png' });
      const previewUrl = URL.createObjectURL(blob);
      setCopiedClip((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          id: createId(),
          sourcePatternId: sourceProject.id,
          sourcePatternName: sourceProject.name,
          sourcePageNumber: payload.sourcePageNumber,
          mimeType: 'image/png',
          fileData: payload.fileData,
          previewUrl,
          width: payload.width,
          height: payload.height,
          createdAt: Date.now(),
        };
      });
      setCropModalTarget(null);
      showToast(`Copied clip from "${sourceProject.name}" — open any pattern to paste.`);
    },
    [showToast]
  );

  const handleClearCopiedClip = useCallback(() => {
    setCopiedClip((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const handleApplyPastedClip = async (placement: ClipPlacementRect, saveAsCopy: boolean) => {
    const user = currentUserRef.current;
    if (!user || !activeProject || !copiedClip) return;

    const targetWithBinary =
      activeProject.fileData.byteLength > 0
        ? activeProject
        : await ensureBinaryLoaded(user.id, activeProject);

    const composited = await compositeClipOntoPattern(targetWithBinary, copiedClip, placement);
    const nextCursor = normalizeCursor({
      ...targetWithBinary.cursor,
      ...composited.transformedCursor,
    });
    const nextNotes = composited.transformedNotes;

    if (!saveAsCopy && targetWithBinary.isOwner !== false) {
      const res = await updatePatternFileOnServer(targetWithBinary.id, {
        fileData: composited.fileData,
        mimeType: composited.mimeType,
        pageCount: composited.pageCount,
      });

      const updated: PatternProject = {
        ...targetWithBinary,
        fileData: composited.fileData,
        mimeType: res.mimeType,
        pageCount: res.pageCount,
        hasGridData: res.hasGridData,
        gridData: res.hasGridData ? targetWithBinary.gridData : null,
        cursor: nextCursor,
        notes: nextNotes,
        updatedAt: Date.now(),
      };

      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      const snap = toPatternSnapshot(updated);
      if (!activeKnittingProjectIdRef.current) {
        personalStatesRef.current[updated.id] = snap;
        await cacheProjectForUser(user.id, updated);
      } else {
        const kpId = activeKnittingProjectIdRef.current;
        setKnittingProjects((prev) => {
          const nextKps = prev.map((kp) =>
            kp.id === kpId
              ? {
                  ...kp,
                  patternStates: { ...kp.patternStates, [updated.id]: snap },
                  updatedAt: updated.updatedAt,
                }
              : kp
          );
          setStoredKnittingProjects(user.id, nextKps);
          return nextKps;
        });
      }
      setDirtyRevision((r) => r + 1);
      handleClearCopiedClip();
      showToast(
        composited.expanded
          ? 'Pasted clip and automatically expanded page canvas.'
          : 'Pasted clip onto pattern.'
      );
      return;
    }

    const copyName = `${targetWithBinary.name} (Pasted)`.slice(0, 120);
    const serverMeta = await uploadPatternToServer({
      name: copyName,
      sourceType: targetWithBinary.sourceType,
      mimeType: composited.mimeType,
      pageCount: composited.pageCount,
      fileData: composited.fileData,
      currentPage: targetWithBinary.currentPage,
      cursor: nextCursor,
      counters: targetWithBinary.counters,
      notes: nextNotes,
      folderId: targetWithBinary.folderId ?? null,
    });

    const newProject: PatternProject = {
      ...mergeSummaryWithCache(serverMeta, undefined),
      fileData: composited.fileData,
    };

    await cacheProjectForUser(user.id, newProject);
    personalStatesRef.current[newProject.id] = toPatternSnapshot(newProject);
    setProjects((prev) => [newProject, ...prev]);

    const kpId = activeKnittingProjectIdRef.current;
    if (kpId) {
      const currentKp = knittingProjects.find((kp) => kp.id === kpId);
      if (currentKp) {
        updateKnittingProjectOnServer(kpId, {
          patternIds: [...currentKp.patternIds, newProject.id],
          activePatternId: newProject.id,
        })
          .then((savedKp) => {
            setKnittingProjects((prev) =>
              prev.map((kp) => (kp.id === savedKp.id ? savedKp : kp))
            );
          })
          .catch(() => {});
      }
    }

    setActiveProjectId(newProject.id);
    setStoredActiveProjectId(user.id, newProject.id);
    setActivePatternOnServer(newProject.id).catch(() => {});
    handleClearCopiedClip();
    markSynced();
    showToast(
      composited.expanded
        ? `Saved "${newProject.name}" with expanded page size.`
        : `Saved "${newProject.name}" to your library.`
    );
  };

  const handleSavePdfPageThumbnail = async (
    projectId: string,
    pageNumber: number,
    thumbnailDataUrl: string,
    pinPageToToolbar: boolean
  ) => {
    const user = currentUserRef.current;
    if (!user) return;
    const now = Date.now();
    let updatedTarget: PatternProject | null = null;
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        updatedTarget = {
          ...p,
          cursor: {
            ...p.cursor,
            pageThumbnails: {
              ...(p.cursor.pageThumbnails || {}),
              [String(pageNumber)]: thumbnailDataUrl,
            },
          },
          updatedAt: now,
        };
        return updatedTarget;
      })
    );

    if (updatedTarget) {
      const targetProj = updatedTarget as PatternProject;
      await cacheProjectForUser(user.id, targetProj);
      if (projectId === activeProjectIdRef.current) {
        setDirtyRevision((r) => r + 1);
      } else {
        await savePatternStateToServer(projectId, {
          currentPage: targetProj.currentPage,
          pageCount: targetProj.pageCount,
          cursor: targetProj.cursor,
          counters: targetProj.counters,
          notes: targetProj.notes,
        }).catch(() => {});
      }
    }

    if (pinPageToToolbar) {
      const pinEntry = formatPinnedEntry(projectId, pageNumber);
      if (!pinnedPatternIds.includes(pinEntry)) {
        handleSetPinnedPatterns([...pinnedPatternIds, pinEntry]);
      }
    }

    showToast(
      pinPageToToolbar
        ? `Saved Page ${pageNumber} thumbnail and pinned to Quick-Switch bar.`
        : `Saved Page ${pageNumber} thumbnail.`
    );
  };

  const handleTogglePinPdfPage = async (projectId: string, pageNumber: number) => {
    const user = currentUserRef.current;
    if (!user) return;
    const pinEntry = formatPinnedEntry(projectId, pageNumber);
    if (pinnedPatternIds.includes(pinEntry)) {
      handleSetPinnedPatterns(pinnedPatternIds.filter((entry) => entry !== pinEntry));
      showToast(`Unpinned Page ${pageNumber} from Quick-Switch bar.`);
      return;
    }

    let target = projects.find((p) => p.id === projectId) || null;
    if (target && target.sourceType === 'pdf' && !target.cursor.pageThumbnails?.[String(pageNumber)]) {
      try {
        if (target.fileData.byteLength === 0) {
          target = await ensureBinaryLoaded(user.id, target);
        }
        const pageCrop = target.cursor.pageCrops?.[String(pageNumber)] || null;
        const thumbUrl = await renderPdfPageThumbnailDataUrl(target.fileData, pageNumber, pageCrop);
        await handleSavePdfPageThumbnail(projectId, pageNumber, thumbUrl, true);
        return;
      } catch {
        // Fallback to pinning with default cover thumbnail
      }
    }

    handleSetPinnedPatterns([...pinnedPatternIds, pinEntry]);
    showToast(`Pinned Page ${pageNumber} to Quick-Switch bar.`);
  };

  const handleLogout = async () => {
    await syncPendingNow();
    await logoutAccount();
    prefsHydratedUserIdRef.current = null;
    personalStatesRef.current = {};
    personalPinnedRef.current = [];
    handleClearCopiedClip();
    setCurrentUser(null);
    setProjects([]);
    setFolders([]);
    setKnittingProjects([]);
    setActiveKnittingProjectId(null);
    setActiveProjectId('');
    setPinnedPatternIds([]);
    setActiveNoteId(null);
    setIsCalibratingBox(false);
    setUiScale(DEFAULT_USER_PREFERENCES.uiScale);
    setCountersCollapsed(DEFAULT_USER_PREFERENCES.countersCollapsed);
    setNotesCollapsed(DEFAULT_USER_PREFERENCES.notesCollapsed);
    setShowCursorTuning(DEFAULT_USER_PREFERENCES.showCursorTuning);
    setShowNoteMarkers(DEFAULT_USER_PREFERENCES.showNoteMarkers);
    setFocusMode(Boolean(DEFAULT_USER_PREFERENCES.focusMode));
    setPrefDefaults({
      showStitchCounter: DEFAULT_USER_PREFERENCES.showStitchCounter,
      showStitchLine: DEFAULT_USER_PREFERENCES.showStitchLine,
      defaultCounterBgOpacity: DEFAULT_USER_PREFERENCES.defaultCounterBgOpacity,
      defaultRowColor: DEFAULT_USER_PREFERENCES.defaultRowColor,
      defaultStitchColor: DEFAULT_USER_PREFERENCES.defaultStitchColor,
      defaultRepeatColor: DEFAULT_USER_PREFERENCES.defaultRepeatColor,
      defaultTapDirection: DEFAULT_USER_PREFERENCES.defaultTapDirection,
      defaultCursorColor: DEFAULT_USER_PREFERENCES.defaultCursorColor,
      defaultLineOpacity: DEFAULT_USER_PREFERENCES.defaultLineOpacity,
      defaultShowCenterLine: DEFAULT_USER_PREFERENCES.defaultShowCenterLine,
      defaultRowDirection: DEFAULT_USER_PREFERENCES.defaultRowDirection,
      defaultLinkRowToCursor: DEFAULT_USER_PREFERENCES.defaultLinkRowToCursor,
      defaultPdfPageSize: DEFAULT_USER_PREFERENCES.defaultPdfPageSize,
      defaultPdfMarginWidth: DEFAULT_USER_PREFERENCES.defaultPdfMarginWidth,
    });
    preFocusPanelsRef.current = null;
    setRightRailMode('split');
    setIsAccountOpen(false);
    setIsPreferencesOpen(false);
    setIsLibraryOpen(false);
    setIsProjectsOpen(false);
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
      setRoutePath('/');
    }
  };

  const handleChangePreferences = useCallback(
    (patch: Partial<UserPreferences>) => {
      if (patch.theme !== undefined) setTheme(patch.theme);
      if (patch.uiScale !== undefined) setUiScale(patch.uiScale);
      if (patch.rightRailMode !== undefined) setRightRailMode(patch.rightRailMode);
      if (patch.countersCollapsed !== undefined) setCountersCollapsed(patch.countersCollapsed);
      if (patch.notesCollapsed !== undefined) setNotesCollapsed(patch.notesCollapsed);
      if (patch.showCursorTuning !== undefined) setShowCursorTuning(patch.showCursorTuning);
      if (patch.showNoteMarkers !== undefined) setShowNoteMarkers(patch.showNoteMarkers);
      if (patch.focusMode !== undefined) setFocusMode(patch.focusMode);

      setPrefDefaults((prev) => ({
        showStitchCounter:
          patch.showStitchCounter !== undefined ? patch.showStitchCounter : prev.showStitchCounter,
        showStitchLine:
          patch.showStitchLine !== undefined ? patch.showStitchLine : prev.showStitchLine,
        defaultCounterBgOpacity:
          patch.defaultCounterBgOpacity !== undefined
            ? patch.defaultCounterBgOpacity
            : prev.defaultCounterBgOpacity,
        defaultRowColor:
          patch.defaultRowColor !== undefined ? patch.defaultRowColor : prev.defaultRowColor,
        defaultStitchColor:
          patch.defaultStitchColor !== undefined
            ? patch.defaultStitchColor
            : prev.defaultStitchColor,
        defaultRepeatColor:
          patch.defaultRepeatColor !== undefined
            ? patch.defaultRepeatColor
            : prev.defaultRepeatColor,
        defaultTapDirection:
          patch.defaultTapDirection !== undefined
            ? patch.defaultTapDirection
            : prev.defaultTapDirection,
        defaultCursorColor:
          patch.defaultCursorColor !== undefined
            ? patch.defaultCursorColor
            : prev.defaultCursorColor,
        defaultLineOpacity:
          patch.defaultLineOpacity !== undefined
            ? patch.defaultLineOpacity
            : prev.defaultLineOpacity,
        defaultShowCenterLine:
          patch.defaultShowCenterLine !== undefined
            ? patch.defaultShowCenterLine
            : prev.defaultShowCenterLine,
        defaultRowDirection:
          patch.defaultRowDirection !== undefined
            ? patch.defaultRowDirection
            : prev.defaultRowDirection,
        defaultLinkRowToCursor:
          patch.defaultLinkRowToCursor !== undefined
            ? patch.defaultLinkRowToCursor
            : prev.defaultLinkRowToCursor,
        defaultPdfPageSize:
          patch.defaultPdfPageSize !== undefined
            ? patch.defaultPdfPageSize
            : prev.defaultPdfPageSize,
        defaultPdfMarginWidth:
          patch.defaultPdfMarginWidth !== undefined
            ? patch.defaultPdfMarginWidth
            : prev.defaultPdfMarginWidth,
      }));

      if (patch.showStitchLine === true) {
        updateActiveProject((proj) =>
          proj.cursor.showVertical
            ? proj
            : { ...proj, cursor: { ...proj.cursor, showVertical: true } }
        );
      }
    },
    [updateActiveProject]
  );

  const handleApplyDefaultsToActivePattern = useCallback(() => {
    updateActiveProject((proj) => ({
      ...proj,
      cursor: {
        ...proj.cursor,
        color: prefDefaults.defaultCursorColor,
        lineOpacity: prefDefaults.defaultLineOpacity,
        showCenterLine: prefDefaults.defaultShowCenterLine,
        linkRowToCursor: prefDefaults.defaultLinkRowToCursor,
        showVertical: prefDefaults.showStitchLine,
        rowDirection:
          prefDefaults.defaultRowDirection === 'auto'
            ? proj.cursor.rowDirection
            : prefDefaults.defaultRowDirection,
      },
      counters: {
        ...proj.counters,
        rowBgOpacity: prefDefaults.defaultCounterBgOpacity,
        stitchBgOpacity: prefDefaults.defaultCounterBgOpacity,
        repeatBgOpacity: prefDefaults.defaultCounterBgOpacity,
        rowColor: prefDefaults.defaultRowColor,
        stitchColor: prefDefaults.defaultStitchColor,
        repeatColor: prefDefaults.defaultRepeatColor,
        rowTapDirection: prefDefaults.defaultTapDirection,
        stitchTapDirection: prefDefaults.defaultTapDirection,
        repeatTapDirection: prefDefaults.defaultTapDirection,
        extraCounters: proj.counters.extraCounters.map((ec) => ({
          ...ec,
          bgOpacity: prefDefaults.defaultCounterBgOpacity,
          tapDirection: prefDefaults.defaultTapDirection,
        })),
      },
    }));
    showToast('Applied your default counter & guide settings to the current pattern.');
  }, [prefDefaults, showToast, updateActiveProject]);

  const handleResetPreferencesDefaults = useCallback(() => {
    setTheme(DEFAULT_USER_PREFERENCES.theme);
    setUiScale(DEFAULT_USER_PREFERENCES.uiScale);
    setShowNoteMarkers(DEFAULT_USER_PREFERENCES.showNoteMarkers);
    setPrefDefaults({
      showStitchCounter: DEFAULT_USER_PREFERENCES.showStitchCounter,
      showStitchLine: DEFAULT_USER_PREFERENCES.showStitchLine,
      defaultCounterBgOpacity: DEFAULT_USER_PREFERENCES.defaultCounterBgOpacity,
      defaultRowColor: DEFAULT_USER_PREFERENCES.defaultRowColor,
      defaultStitchColor: DEFAULT_USER_PREFERENCES.defaultStitchColor,
      defaultRepeatColor: DEFAULT_USER_PREFERENCES.defaultRepeatColor,
      defaultTapDirection: DEFAULT_USER_PREFERENCES.defaultTapDirection,
      defaultCursorColor: DEFAULT_USER_PREFERENCES.defaultCursorColor,
      defaultLineOpacity: DEFAULT_USER_PREFERENCES.defaultLineOpacity,
      defaultShowCenterLine: DEFAULT_USER_PREFERENCES.defaultShowCenterLine,
      defaultRowDirection: DEFAULT_USER_PREFERENCES.defaultRowDirection,
      defaultLinkRowToCursor: DEFAULT_USER_PREFERENCES.defaultLinkRowToCursor,
      defaultPdfPageSize: DEFAULT_USER_PREFERENCES.defaultPdfPageSize,
      defaultPdfMarginWidth: DEFAULT_USER_PREFERENCES.defaultPdfMarginWidth,
    });
    showToast('Preferences reset to Rowline defaults.');
  }, [showToast]);

  const handleCursorChange = useCallback(
    (patch: Partial<CursorState>) => {
      updateActiveProject((proj) => ({
        ...proj,
        cursor: { ...proj.cursor, ...patch },
      }));
    },
    [updateActiveProject]
  );

  const handleCountersChange = useCallback(
    (patch: Partial<CounterState>) => {
      updateActiveProject((proj) => ({
        ...proj,
        counters: { ...proj.counters, ...patch },
      }));
    },
    [updateActiveProject]
  );

  const handleStepRow = useCallback(
    (delta: number) => {
      updateActiveProject((proj) => {
        const nextRow = Math.max(0, proj.counters.rowCount + delta);
        const actualDelta = nextRow - proj.counters.rowCount;
        let nextY = proj.cursor.yPercent;

        if (proj.cursor.linkRowToCursor && !proj.cursor.locked && actualDelta !== 0) {
          const directionSign = proj.cursor.rowDirection === 'bottom-up' ? -1 : 1;
          nextY = Math.max(
            0,
            Math.min(100, Number((proj.cursor.yPercent + actualDelta * proj.cursor.stepYPercent * directionSign).toFixed(2)))
          );
        }

        return {
          ...proj,
          counters: { ...proj.counters, rowCount: nextRow },
          cursor: { ...proj.cursor, yPercent: nextY },
        };
      });
    },
    [updateActiveProject]
  );

  const handleStepStitch = useCallback(
    (delta: number) => {
      updateActiveProject((proj) => {
        const nextStitch = Math.max(0, proj.counters.stitchCount + delta);
        const actualDelta = nextStitch - proj.counters.stitchCount;
        let nextX = proj.cursor.xPercent;

        if (proj.cursor.linkStitchToCursor && !proj.cursor.locked && actualDelta !== 0) {
          nextX = Math.max(
            0,
            Math.min(100, Number((proj.cursor.xPercent - actualDelta * proj.cursor.stepXPercent).toFixed(2)))
          );
        }

        return {
          ...proj,
          counters: { ...proj.counters, stitchCount: nextStitch },
          cursor: { ...proj.cursor, xPercent: nextX },
        };
      });
    },
    [updateActiveProject]
  );

  const handleNudgeCursor = useCallback(
    (dx: number, dy: number) => {
      updateActiveProject((proj) => {
        if (proj.cursor.locked) return proj;
        return {
          ...proj,
          cursor: {
            ...proj.cursor,
            xPercent: Math.max(0, Math.min(100, Number((proj.cursor.xPercent + dx).toFixed(2)))),
            yPercent: Math.max(0, Math.min(100, Number((proj.cursor.yPercent + dy).toFixed(2)))),
          },
        };
      });
    },
    [updateActiveProject]
  );

  const handlePageCountDetected = useCallback(
    (count: number) => {
      updateActiveProject((proj) => (proj.pageCount === count ? proj : { ...proj, pageCount: count }));
    },
    [updateActiveProject]
  );

  const handlePageChange = useCallback(
    (page: number) => {
      updateActiveProject((proj) => ({ ...proj, currentPage: page }));
    },
    [updateActiveProject]
  );

  const handleAddNote = useCallback(
    (draft: Omit<PatternNote, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = Date.now();
      const note: PatternNote = {
        ...draft,
        id: createId(),
        createdAt: now,
        updatedAt: now,
      };
      updateActiveProject((proj) => ({
        ...proj,
        notes: [...proj.notes, note],
      }));
      setActiveNoteId(note.id);
    },
    [updateActiveProject]
  );

  const handleUpdateNote = useCallback(
    (id: string, text: string, rowNumber: number | null) => {
      updateActiveProject((proj) => ({
        ...proj,
        notes: proj.notes.map((n) =>
          n.id === id ? { ...n, text, rowNumber, updatedAt: Date.now() } : n
        ),
      }));
    },
    [updateActiveProject]
  );

  const handleDeleteNote = useCallback(
    (id: string) => {
      updateActiveProject((proj) => ({
        ...proj,
        notes: proj.notes.filter((n) => n.id !== id),
      }));
      setActiveNoteId((prev) => (prev === id ? null : prev));
    },
    [updateActiveProject]
  );

  const handleJumpToNote = useCallback(
    (note: PatternNote) => {
      setActiveNoteId(note.id);
      updateActiveProject((proj) => ({
        ...proj,
        currentPage: note.pageNumber,
        cursor: {
          ...proj.cursor,
          yPercent: note.yPercent,
          xPercent: note.xPercent ?? proj.cursor.xPercent,
        },
      }));
    },
    [updateActiveProject]
  );

  const handleExportPdf = () => {
    if (!activeProject || isExporting) return;
    setIsExportModalOpen(true);
  };

  const handleConfirmExportPdf = async (fileName: string, options: PdfExportOptions) => {
    if (!activeProject || isExporting) return;
    setIsExporting(true);
    try {
      const target =
        activeProject.fileData.byteLength > 0 || !currentUser
          ? activeProject
          : await ensureBinaryLoaded(currentUser.id, activeProject);
      const savedName = await exportAnnotatedPdf(target, fileName, options);
      setIsExportModalOpen(false);
      showToast(`Saved ${savedName} with side margin notes.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  // Keyboard shortcuts for hands-friendly desktop knitting
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (!activeProject || !currentUser) return;

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleStepRow(1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleStepRow(-1);
      } else if (e.key === 'ArrowLeft') {
        if (prefDefaults.showStitchLine) {
          e.preventDefault();
          handleNudgeCursor(-activeProject.cursor.stepXPercent, 0);
        }
      } else if (e.key === 'ArrowRight') {
        if (prefDefaults.showStitchLine) {
          e.preventDefault();
          handleNudgeCursor(activeProject.cursor.stepXPercent, 0);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProject, currentUser, handleNudgeCursor, handleStepRow, prefDefaults.showStitchLine]);

  const onQuickFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await handleUploadFile(file);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  if (isInitializing) {
    return (
      <div className="h-dvh flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
        <p className="text-sm font-medium">Loading knitting workspace...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <AuthScreen
          onAuthenticated={(user) => {
            setCurrentUser(user);
            applyUserPreferences(user);
            if (user.role === 'admin') {
              setHasAdmin(true);
            }
            loadUserWorkspace(user);
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  const isAdminRoute = routePath === '/admin' || routePath.startsWith('/admin/');
  if (isAdminRoute) {
    return (
      <>
        <AdminDashboard
          currentUser={currentUser}
          hasAdmin={hasAdmin}
          requiresSetupCode={requiresSetupCode}
          adminNetworkAllowed={adminNetworkAllowed}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onUserUpdated={(updated) => setCurrentUser(updated)}
          onAdminClaimed={() => setHasAdmin(true)}
          onBackToStudio={() => void navigateTo('/')}
          onLogout={handleLogout}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (!activeProject) {
    return (
      <div className="h-dvh flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
        <p className="text-sm font-medium">Preparing your patterns...</p>
      </div>
    );
  }

  const quickSwitchPinnedItems = pinnedPatternIds
    .map((entry) => {
      const parsed = parsePinnedEntry(entry);
      if (!parsed) return null;
      const proj = projects.find((p) => p.id === parsed.patternId);
      if (!proj) return null;
      const pageThumb =
        parsed.pageNumber !== null
          ? proj.cursor.pageThumbnails?.[String(parsed.pageNumber)] || null
          : null;
      return {
        key: parsed.canonical,
        patternId: parsed.patternId,
        pageNumber: parsed.pageNumber,
        project: proj,
        thumbnailUrl: pageThumb || proj.thumbnailDataUrl || null,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <input
        ref={quickUploadRef}
        type="file"
        accept="application/pdf,image/*"
        onChange={onQuickFileInput}
        className="hidden"
      />

      {/* Responsive Top Navigation Bar — collapsed automatically in Focus Mode */}
      {!focusMode && (
        <WorkspaceHeader
          activeProjectName={activeProject.name}
          activeKnittingProjectName={activeKnittingProject?.name ?? null}
          currentUser={currentUser}
          theme={theme}
          uiScale={uiScale}
          focusMode={focusMode}
          isExporting={isExporting}
          adminNetworkAllowed={adminNetworkAllowed}
          onChangeUiScale={setUiScale}
          onToggleFocusMode={handleToggleFocusMode}
          onOpenProjects={() => setIsProjectsOpen(true)}
          onOpenLibrary={() => setIsLibraryOpen(true)}
          onImportFile={() => quickUploadRef.current?.click()}
          onOpenGridBuilder={() => {
            setEditingGridPattern(null);
            setIsGridBuilderOpen(true);
          }}
          onOpenTutorial={() => setIsTutorialOpen(true)}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onOpenAdmin={() => void navigateTo('/admin')}
          onOpenAccount={() => setIsAccountOpen(true)}
          onOpenPreferences={() => setIsPreferencesOpen(true)}
          onExportPdf={handleExportPdf}
        />
      )}

      {/* Top Quick-Switch Pattern & PDF Page Thumbnail Toolbar */}
      <QuickSwitchToolbar
        pinnedItems={quickSwitchPinnedItems}
        activeProjectId={activeProject.id}
        activePageNumber={activeProject.currentPage}
        onSelectPinnedItem={(patternId, pageNum) => void handleSelectPinnedItem(patternId, pageNum)}
        onOpenLibrary={() => setIsLibraryOpen(true)}
      />

      {/* Main Split Workspace — desktop split kept down to 400px viewport width */}
      <main className="flex-1 flex flex-col min-[400px]:flex-row min-h-0 overflow-hidden">
        {/* Pattern Document Stage */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col relative">
          {isLoadingFile || activeProject.fileData.byteLength === 0 ? (
            <div className="flex-1 flex items-center justify-center bg-slate-100/80 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-400">
              Loading pattern file...
            </div>
          ) : (
            <PatternCanvas
              projectId={activeProject.id}
              sourceType={activeProject.sourceType}
              mimeType={activeProject.mimeType}
              fileData={activeProject.fileData}
              currentPage={activeProject.currentPage}
              pageCount={activeProject.pageCount}
              cursor={activeProject.cursor}
              rowCount={activeProject.counters.rowCount}
              stitchCount={activeProject.counters.stitchCount}
              notes={activeProject.notes}
              activeNoteId={activeNoteId}
              isCalibratingBox={isCalibratingBox}
              canEditGrid={Boolean(activeProject.isOwner !== false && activeProject.hasGridData)}
              canSaveThumbnail={activeProject.isOwner !== false}
              canSavePageThumbnail={activeProject.sourceType === 'pdf'}
              showNoteMarkers={showNoteMarkers}
              showStitchLine={prefDefaults.showStitchLine}
              isCurrentPagePinned={
                activeProject.sourceType === 'pdf' &&
                pinnedPatternIds.includes(
                  formatPinnedEntry(activeProject.id, activeProject.currentPage)
                )
              }
              patternName={activeProject.name}
              focusMode={focusMode}
              copiedClip={copiedClip}
              canOverwriteTargetFile={activeProject.isOwner !== false}
              onToggleFocusMode={handleToggleFocusMode}
              onToggleNoteMarkers={() => setShowNoteMarkers((v) => !v)}
              onTogglePinCurrentPage={
                activeProject.sourceType === 'pdf'
                  ? () => void handleTogglePinPdfPage(activeProject.id, activeProject.currentPage)
                  : undefined
              }
              onEditGrid={() => {
                void handleOpenEditGrid(activeProject.id).catch((err) => {
                  showToast(
                    err instanceof Error ? err.message : 'Unable to open grid pattern editor.',
                    'error'
                  );
                });
              }}
              onOpenCropModal={(mode) => {
                void handleOpenCropForProject(activeProject.id, mode).catch((err) => {
                  showToast(
                    err instanceof Error ? err.message : 'Unable to open image cropper.',
                    'error'
                  );
                });
              }}
              onApplyPastedClip={handleApplyPastedClip}
              onClearCopiedClip={handleClearCopiedClip}
              onCalibratingBoxChange={setIsCalibratingBox}
              onPageCountDetected={handlePageCountDetected}
              onPageChange={handlePageChange}
              onCursorChange={handleCursorChange}
              onSelectNote={(note) => {
                handleJumpToNote(note);
                if (!focusMode) {
                  if (window.innerWidth < 400) {
                    setMobileSheet('notes');
                  } else if (window.innerWidth < 1024 && rightRailMode === 'counters') {
                    setRightRailMode('split');
                  }
                }
              }}
            />
          )}
        </div>

        {/* Dedicated Notes Column immediately to the right of the pattern image (>= 1024px) */}
        <aside
          aria-label="Pattern margin notes"
          className={`hidden lg:flex lg:flex-col shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-h-0 transition-[width] duration-150 ${
            notesCollapsed ? 'w-[52px]' : 'w-[248px] xl:w-[292px]'
          }`}
        >
          {notesCollapsed ? (
            <CollapsedNotesStrip
              notes={activeProject.notes}
              currentPage={activeProject.currentPage}
              pageCount={activeProject.pageCount}
              activeNoteId={activeNoteId}
              layout="vertical"
              onJumpToNote={handleJumpToNote}
              onExpand={() => setNotesCollapsed(false)}
            />
          ) : (
            <NotesPanel
              notes={activeProject.notes}
              currentPage={activeProject.currentPage}
              pageCount={activeProject.pageCount}
              currentRow={activeProject.counters.rowCount}
              currentStitch={activeProject.counters.stitchCount}
              cursorXPercent={activeProject.cursor.xPercent}
              cursorYPercent={activeProject.cursor.yPercent}
              activeNoteId={activeNoteId}
              isExporting={isExporting}
              onAddNote={handleAddNote}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
              onJumpToNote={handleJumpToNote}
              onExportPdf={handleExportPdf}
              onCollapse={() => setNotesCollapsed(true)}
            />
          )}
        </aside>

        {/* Dedicated Counters Column (>= 1024px) */}
        <aside
          aria-label="Row and stitch counters"
          className={`hidden lg:flex lg:flex-col shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-h-0 transition-[width] duration-150 ${
            countersCollapsed ? 'w-[84px]' : 'w-[252px] xl:w-[284px]'
          }`}
        >
          {countersCollapsed ? (
            <>
              <div className="px-1.5 py-1.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-1 bg-slate-50/70 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setCountersCollapsed(false)}
                  title="Expand counters panel"
                  aria-label="Expand counters panel"
                  className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F5C6E] text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <span
                  title={
                    syncStatus === 'pending'
                      ? 'Auto-saving...'
                      : syncStatus === 'saving'
                      ? 'Syncing...'
                      : syncStatus === 'offline'
                      ? 'Offline'
                      : 'Synced'
                  }
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    syncStatus === 'offline'
                      ? 'bg-red-500'
                      : syncStatus === 'pending' || syncStatus === 'saving'
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto">
                <CollapsedCountersStrip
                  counters={activeProject.counters}
                  layout="vertical"
                  showStitchCounter={prefDefaults.showStitchCounter}
                  onStepRow={handleStepRow}
                  onStepStitch={handleStepStitch}
                  onCountersChange={handleCountersChange}
                />
              </div>
            </>
          ) : (
            <>
              <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500 bg-slate-50/70 dark:bg-slate-900">
                <span className="truncate">@{currentUser.username}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span>
                    {syncStatus === 'pending'
                      ? 'Auto-saving...'
                      : syncStatus === 'saving'
                      ? 'Syncing...'
                      : syncStatus === 'offline'
                      ? 'Offline'
                      : 'Synced'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCountersCollapsed(true)}
                    title="Collapse counters panel"
                    aria-label="Collapse counters panel"
                    className="w-6 h-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F5C6E] text-slate-500 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto">
                <CounterPanel
                  counters={activeProject.counters}
                  cursor={activeProject.cursor}
                  isCalibratingBox={isCalibratingBox}
                  showCursorTuning={showCursorTuning}
                  showStitchCounter={prefDefaults.showStitchCounter}
                  showStitchLine={prefDefaults.showStitchLine}
                  defaultCounterBgOpacity={prefDefaults.defaultCounterBgOpacity}
                  defaultTapDirection={prefDefaults.defaultTapDirection}
                  onToggleCursorTuning={() => setShowCursorTuning((v) => !v)}
                  onStartBoxCalibration={() => setIsCalibratingBox((v) => !v)}
                  onStepRow={handleStepRow}
                  onStepStitch={handleStepStitch}
                  onCountersChange={handleCountersChange}
                  onCursorChange={handleCursorChange}
                  onNudgeCursor={handleNudgeCursor}
                />
              </div>
            </>
          )}
        </aside>

        {/* Compact Side Rail (400px - 1023px): Split View with Counters + Margin Notes right of image */}
        <aside
          className={`hidden min-[400px]:flex min-[400px]:flex-col lg:hidden shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-h-0 transition-[width] duration-150 ${
            focusMode ? 'w-[112px] sm:w-[144px]' : 'w-[196px] sm:w-[272px] md:w-[320px]'
          }`}
        >
          {!focusMode && (
            <>
              <div className="px-2 sm:px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900">
                <div className="grid grid-cols-3 w-full rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setRightRailMode('split')}
                    className={`py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      rightRailMode === 'split'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="sm:hidden">Split</span>
                    <span className="hidden sm:inline">Split View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightRailMode('counters')}
                    className={`py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      rightRailMode === 'counters'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Counters
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightRailMode('notes')}
                    className={`py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      rightRailMode === 'notes'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Notes ({activeProject.notes.length})
                  </button>
                </div>
              </div>

              <div className="px-2.5 sm:px-3 py-1 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500">
                <span className="truncate">@{currentUser.username}</span>
                <span className="shrink-0">
                  {syncStatus === 'pending'
                    ? 'Auto-saving...'
                    : syncStatus === 'saving'
                    ? 'Syncing...'
                    : syncStatus === 'offline'
                    ? 'Offline'
                    : 'Synced'}
                </span>
              </div>
            </>
          )}

          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {(focusMode || rightRailMode !== 'notes') && (
              <div
                className={
                  countersCollapsed
                    ? focusMode
                      ? 'flex-1 overflow-y-auto border-b border-slate-200 dark:border-slate-800'
                      : 'shrink-0 border-b border-slate-200 dark:border-slate-800'
                    : rightRailMode === 'counters'
                    ? 'flex-1 overflow-y-auto'
                    : 'shrink-0 border-b border-slate-200 dark:border-slate-800 max-h-[52%] overflow-y-auto'
                }
              >
                {!focusMode && (
                  <div className="px-2.5 py-1 border-b border-slate-100 dark:border-slate-800/70 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Counters
                    </span>
                    <button
                      type="button"
                      onClick={() => setCountersCollapsed((v) => !v)}
                      aria-label={countersCollapsed ? 'Expand counters panel' : 'Collapse counters panel'}
                      className="text-[10px] font-semibold text-[#0F5C6E] dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      {countersCollapsed ? 'Expand' : 'Collapse'}
                    </button>
                  </div>
                )}

                {countersCollapsed ? (
                  <CollapsedCountersStrip
                    counters={activeProject.counters}
                    layout={focusMode ? 'vertical' : 'horizontal'}
                    showStitchCounter={prefDefaults.showStitchCounter}
                    onStepRow={handleStepRow}
                    onStepStitch={handleStepStitch}
                    onCountersChange={handleCountersChange}
                  />
                ) : (
                  <CounterPanel
                    counters={activeProject.counters}
                    cursor={activeProject.cursor}
                    isCalibratingBox={isCalibratingBox}
                    showCursorTuning={showCursorTuning}
                    showStitchCounter={prefDefaults.showStitchCounter}
                    showStitchLine={prefDefaults.showStitchLine}
                    defaultCounterBgOpacity={prefDefaults.defaultCounterBgOpacity}
                    defaultTapDirection={prefDefaults.defaultTapDirection}
                    onToggleCursorTuning={() => setShowCursorTuning((v) => !v)}
                    onStartBoxCalibration={() => setIsCalibratingBox((v) => !v)}
                    onStepRow={handleStepRow}
                    onStepStitch={handleStepStitch}
                    onCountersChange={handleCountersChange}
                    onCursorChange={handleCursorChange}
                    onNudgeCursor={handleNudgeCursor}
                  />
                )}
              </div>
            )}

            {(focusMode || rightRailMode !== 'counters') &&
              (notesCollapsed ? (
                <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60">
                  <CollapsedNotesStrip
                    notes={activeProject.notes}
                    currentPage={activeProject.currentPage}
                    pageCount={activeProject.pageCount}
                    activeNoteId={activeNoteId}
                    layout="horizontal"
                    onJumpToNote={handleJumpToNote}
                    onExpand={() => setNotesCollapsed(false)}
                  />
                </div>
              ) : (
                <div className="flex-1 min-h-0 flex flex-col">
                  <NotesPanel
                    notes={activeProject.notes}
                    currentPage={activeProject.currentPage}
                    pageCount={activeProject.pageCount}
                    currentRow={activeProject.counters.rowCount}
                    currentStitch={activeProject.counters.stitchCount}
                    cursorXPercent={activeProject.cursor.xPercent}
                    cursorYPercent={activeProject.cursor.yPercent}
                    activeNoteId={activeNoteId}
                    isExporting={isExporting}
                    onAddNote={handleAddNote}
                    onUpdateNote={handleUpdateNote}
                    onDeleteNote={handleDeleteNote}
                    onJumpToNote={handleJumpToNote}
                    onExportPdf={handleExportPdf}
                    onCollapse={() => setNotesCollapsed(true)}
                  />
                </div>
              ))}
          </div>
        </aside>
      </main>

      {/* Mobile Compact Thumb Zone Bar (< 400px) */}
      <div className="min-[400px]:hidden h-16 px-2.5 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0 pb-safe">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleStepRow(-1)}
            aria-label="Decrease row count"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 active:scale-[0.96] cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!focusMode) {
                setMobileSheet((s) => (s === 'counters' ? 'none' : 'counters'));
              }
            }}
            className="min-h-[44px] px-2.5 flex flex-col items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 leading-none">ROW</span>
            <span className="text-lg font-bold font-mono-tabular text-slate-900 dark:text-white leading-tight">
              {activeProject.counters.rowCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleStepRow(1)}
            aria-label="Increase row count"
            className="min-w-[52px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#0F5C6E] text-white font-semibold active:scale-[0.96] cursor-pointer shadow-xs"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {prefDefaults.showStitchCounter ? (
            <button
              type="button"
              onClick={() => handleStepStitch(1)}
              aria-label="Increase stitch count"
              className="min-h-[44px] px-2.5 flex flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 active:scale-[0.96] cursor-pointer"
            >
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 leading-none">
                ST +1
              </span>
              <span className="text-sm font-bold font-mono-tabular text-slate-900 dark:text-white leading-tight">
                {activeProject.counters.stitchCount}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                handleCountersChange({
                  repeatCount: Math.max(
                    0,
                    activeProject.counters.repeatCount +
                      (activeProject.counters.repeatTapDirection === 'down' ? -1 : 1)
                  ),
                })
              }
              aria-label={`Step ${activeProject.counters.repeatLabel || 'Repeat'} counter`}
              className="min-h-[44px] px-2.5 flex flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 active:scale-[0.96] cursor-pointer"
            >
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 leading-none uppercase truncate max-w-[52px]">
                {activeProject.counters.repeatLabel || 'REP'}
              </span>
              <span className="text-sm font-bold font-mono-tabular text-slate-900 dark:text-white leading-tight">
                {activeProject.counters.repeatCount}
              </span>
            </button>
          )}

          {!focusMode && (
            <>
              <button
                type="button"
                onClick={() => setMobileSheet((s) => (s === 'counters' ? 'none' : 'counters'))}
                aria-label="Open counters and cursor controls"
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border cursor-pointer ${
                  mobileSheet === 'counters'
                    ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:bg-sky-400/15 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setMobileSheet((s) => (s === 'notes' ? 'none' : 'notes'))}
                aria-label="Open pattern margin notes"
                className={`min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  mobileSheet === 'notes'
                    ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:bg-sky-400/15 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                }`}
              >
                <MessageSquareText className="w-4 h-4" aria-hidden="true" />
                <span className="font-mono-tabular">{activeProject.notes.length}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mobile Slide-Up Bottom Sheet (< 400px) */}
      {mobileSheet !== 'none' && (
        <div
          className="min-[400px]:hidden fixed inset-0 z-40 flex items-end bg-slate-950/50 backdrop-blur-xs"
          onClick={() => setMobileSheet('none')}
        >
          <div
            className="w-full max-h-[82dvh] flex flex-col rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pt-2.5 pb-1 flex items-center justify-center shrink-0">
              <span className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>

            <div className="px-4 pb-2 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileSheet('counters')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    mobileSheet === 'counters'
                      ? 'bg-[#0F5C6E] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Counters &amp; Cursors
                </button>
                <button
                  type="button"
                  onClick={() => setMobileSheet('notes')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    mobileSheet === 'notes'
                      ? 'bg-[#0F5C6E] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Margin Notes ({activeProject.notes.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileSheet('none')}
                aria-label="Close panel"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pb-safe">
              {mobileSheet === 'counters' ? (
                <CounterPanel
                  counters={activeProject.counters}
                  cursor={activeProject.cursor}
                  isCalibratingBox={isCalibratingBox}
                  showCursorTuning={showCursorTuning}
                  showStitchCounter={prefDefaults.showStitchCounter}
                  showStitchLine={prefDefaults.showStitchLine}
                  defaultCounterBgOpacity={prefDefaults.defaultCounterBgOpacity}
                  defaultTapDirection={prefDefaults.defaultTapDirection}
                  onToggleCursorTuning={() => setShowCursorTuning((v) => !v)}
                  onStartBoxCalibration={() => {
                    setIsCalibratingBox((v) => !v);
                    setMobileSheet('none');
                  }}
                  onStepRow={handleStepRow}
                  onStepStitch={handleStepStitch}
                  onCountersChange={handleCountersChange}
                  onCursorChange={handleCursorChange}
                  onNudgeCursor={handleNudgeCursor}
                />
              ) : (
                <NotesPanel
                  notes={activeProject.notes}
                  currentPage={activeProject.currentPage}
                  pageCount={activeProject.pageCount}
                  currentRow={activeProject.counters.rowCount}
                  currentStitch={activeProject.counters.stitchCount}
                  cursorXPercent={activeProject.cursor.xPercent}
                  cursorYPercent={activeProject.cursor.yPercent}
                  activeNoteId={activeNoteId}
                  isExporting={isExporting}
                  onAddNote={handleAddNote}
                  onUpdateNote={handleUpdateNote}
                  onDeleteNote={handleDeleteNote}
                  onJumpToNote={(note) => {
                    handleJumpToNote(note);
                    setMobileSheet('none');
                  }}
                  onExportPdf={handleExportPdf}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Project Library & File Import Modal */}
      <ProjectLibraryModal
        isOpen={isLibraryOpen}
        currentUser={currentUser}
        projects={projects}
        activeProjectId={activeProject.id}
        pinnedPatternIds={pinnedPatternIds}
        folders={folders}
        activeKnittingProject={activeKnittingProject}
        onClose={() => setIsLibraryOpen(false)}
        onSelectProject={handleSelectProject}
        onUploadFile={handleUploadFile}
        onOpenGridBuilder={() => {
          setEditingGridPattern(null);
          setIsLibraryOpen(false);
          setIsGridBuilderOpen(true);
        }}
        onEditGridPattern={handleOpenEditGrid}
        onOpenCropForProject={handleOpenCropForProject}
        onDeleteProject={handleDeleteProject}
        onRenameProject={handleRenameProject}
        onTogglePublic={handleTogglePublic}
        onUpdateSharing={handleUpdateSharing}
        onUpdateThumbnail={handleUpdateThumbnail}
        onTogglePinPattern={handleTogglePinPattern}
        onSetPinnedPatterns={handleSetPinnedPatterns}
        onCreateFolder={handleCreateFolder}
        onRenameFolder={handleRenameFolder}
        onDeleteFolder={handleDeleteFolder}
        onMovePatternToFolder={handleMovePatternToFolder}
        onTogglePatternInKnittingProject={
          activeKnittingProject ? handleTogglePatternInActiveKnittingProject : undefined
        }
        onOpenAccount={() => setIsAccountOpen(true)}
        onOpenAdmin={() => void navigateTo('/admin')}
        adminNetworkAllowed={adminNetworkAllowed}
        onLogout={handleLogout}
      />

      {/* Multi-Pattern Knitting Projects Modal */}
      <ProjectsModal
        isOpen={isProjectsOpen}
        knittingProjects={knittingProjects}
        activeKnittingProjectId={activeKnittingProjectId}
        patterns={projects}
        onClose={() => setIsProjectsOpen(false)}
        onSelectKnittingProject={handleSelectKnittingProject}
        onCreateKnittingProject={handleCreateKnittingProject}
        onUpdateKnittingProject={handleUpdateKnittingProject}
        onDeleteKnittingProject={handleDeleteKnittingProject}
      />

      {/* Custom Grid Knitting Pattern Builder */}
      <GridPatternBuilderModal
        isOpen={isGridBuilderOpen}
        initialPattern={editingGridPattern}
        onClose={() => {
          setIsGridBuilderOpen(false);
          setEditingGridPattern(null);
        }}
        onSaveToWorkspace={handleSaveGridPattern}
        onPdfExported={(fileName) => showToast(`Exported ${fileName}.`)}
      />

      {/* Image & PDF Page Cropper + Thumbnail Region Selector */}
      {(() => {
        const cropProject = cropModalTarget
          ? projects.find((p) => p.id === cropModalTarget.projectId) || null
          : null;
        return (
          <ImageCropModal
            isOpen={Boolean(cropModalTarget && cropProject && cropProject.fileData.byteLength > 0)}
            patternName={cropProject?.name || ''}
            sourceType={cropProject?.sourceType || 'image'}
            fileData={cropProject?.fileData || new ArrayBuffer(0)}
            mimeType={cropProject?.mimeType || 'image/png'}
            pageCount={cropProject?.pageCount || 1}
            initialPage={cropProject?.currentPage || 1}
            initialMode={cropModalTarget?.mode || 'display'}
            initialDisplayCrop={cropProject?.cursor.imageCrop}
            initialPageCrops={cropProject?.cursor.pageCrops}
            canSaveThumbnail={cropProject ? cropProject.isOwner !== false : false}
            onClose={() => setCropModalTarget(null)}
            onApplyDisplayCrop={async (crop) => {
              if (!cropProject) return;
              await handleApplyDisplayCrop(cropProject.id, crop);
            }}
            onApplyPdfPageCrops={async (pageCrops, viewedPage) => {
              if (!cropProject) return;
              await handleApplyPdfPageCrops(cropProject.id, pageCrops, viewedPage);
            }}
            onSaveThumbnail={async (thumbUrl) => {
              if (!cropProject) return;
              await handleUpdateThumbnail(cropProject.id, thumbUrl);
            }}
            onSavePdfPageThumbnail={async (pageNumber, thumbUrl, pinPageToToolbar) => {
              if (!cropProject) return;
              await handleSavePdfPageThumbnail(
                cropProject.id,
                pageNumber,
                thumbUrl,
                pinPageToToolbar
              );
            }}
            onCreatePatternFromCapture={handleCreatePatternFromCapture}
            onCopyClipFromCapture={(payload) => {
              if (!cropProject) return;
              handleCopyClipFromCapture(cropProject, payload);
            }}
          />
        );
      })()}

      {/* Interactive Tutorial / User Guide */}
      <TutorialModal
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
      />

      {/* Account & Password Settings Modal */}
      <AccountSecurityModal
        isOpen={isAccountOpen}
        currentUser={currentUser}
        hasAdmin={hasAdmin}
        adminNetworkAllowed={adminNetworkAllowed}
        uiScale={uiScale}
        onChangeUiScale={setUiScale}
        onOpenPreferences={() => setIsPreferencesOpen(true)}
        onClose={() => setIsAccountOpen(false)}
        onUserUpdated={(updated) => setCurrentUser(updated)}
        onOpenAdmin={() => void navigateTo('/admin')}
        onLogout={handleLogout}
      />

      {/* User Preferences & Counter/Guide Defaults Modal */}
      <PreferencesModal
        isOpen={isPreferencesOpen}
        preferences={{
          theme,
          uiScale,
          rightRailMode,
          countersCollapsed,
          notesCollapsed,
          showCursorTuning,
          showNoteMarkers,
          focusMode,
          ...prefDefaults,
        }}
        activePatternName={activeProject.name}
        onChangePreferences={handleChangePreferences}
        onApplyDefaultsToActivePattern={handleApplyDefaultsToActivePattern}
        onResetDefaults={handleResetPreferencesDefaults}
        onClose={() => setIsPreferencesOpen(false)}
      />

      {/* Export PDF Filename Prompt Modal */}
      <ExportPdfModal
        isOpen={isExportModalOpen}
        defaultFileName={`${activeProject.name.replace(/\.pdf$/i, '')}-annotated`}
        noteCount={activeProject.notes.length}
        pageCount={activeProject.pageCount}
        isExporting={isExporting}
        previewProject={activeProject}
        defaultPageSize={prefDefaults.defaultPdfPageSize}
        defaultMarginWidth={prefDefaults.defaultPdfMarginWidth}
        onClose={() => setIsExportModalOpen(false)}
        onConfirm={handleConfirmExportPdf}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed top-16 right-4 z-50 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            toast.tone === 'error'
              ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100'
              : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
          }`}
        >
          {toast.message}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
