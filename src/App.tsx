import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Columns2,
  FileDown,
  FolderOpen,
  MessageSquareText,
  Minus,
  Moon,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Upload,
  User,
  X,
} from 'lucide-react';
import { AccountSecurityModal } from './components/AccountSecurityModal';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthScreen } from './components/AuthScreen';
import { CounterPanel } from './components/CounterPanel';
import { CreateProjectModal } from './components/CreateProjectModal';
import { ExportPdfModal } from './components/ExportPdfModal';
import { NotesPanel } from './components/NotesPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PatternCanvas } from './components/PatternCanvas';
import { ProjectLibraryModal } from './components/ProjectLibraryModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { TutorialModal } from './components/TutorialModal';
import { useAutoSavePattern } from './hooks/useAutoSavePattern';
import {
  AuthUser,
  CompositePanelLayout,
  CounterState,
  CursorState,
  DEFAULT_COUNTER_STATE,
  DEFAULT_CURSOR_STATE,
  PatternNote,
  PatternProject,
} from './types/pattern';
import {
  deletePatternOnServer,
  fetchPatternBinary,
  fetchServerPatterns,
  getSessionStatus,
  logoutAccount,
  ServerPatternSummary,
  setActivePatternOnServer,
  updatePatternMetaOnServer,
  uploadPatternToServer,
} from './utils/api';
import { exportAnnotatedPdf } from './utils/pdfExport';
import { generateSampleChartBuffer } from './utils/samplePattern';
import {
  cacheProjectForUser,
  getCachedProjectsForUser,
  getStoredActiveProjectId,
  getStoredTheme,
  removeCachedProjectForUser,
  setStoredActiveProjectId,
  setStoredTheme,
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
    panels: Array.isArray(counters?.panels) ? counters.panels : undefined,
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
    updatedAt: useCachedState ? cached.updatedAt : summary.updatedAt,
    isSample: summary.isSample,
    isOwner: summary.isOwner,
    ownerUsername: summary.ownerUsername,
    sharedWithUsernames: summary.sharedWithUsernames,
  };
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [requiresSetupCode, setRequiresSetupCode] = useState<boolean>(false);
  const [routePath, setRoutePath] = useState<string>(() => window.location.pathname);
  const [projects, setProjects] = useState<PatternProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [panelBinaries, setPanelBinaries] = useState<Record<string, ArrayBuffer>>({});
  const [isInitializing, setIsInitializing] = useState(true);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [dirtyRevision, setDirtyRevision] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => getStoredTheme());
  const [rightRailMode, setRightRailMode] = useState<RightRailMode>('split');
  const [mobileSheet, setMobileSheet] = useState<MobileSheet>('none');
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isCalibratingBox, setIsCalibratingBox] = useState(false);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);

  const quickUploadRef = useRef<HTMLInputElement>(null);
  const activeProjectIdRef = useRef<string>('');
  const currentUserRef = useRef<AuthUser | null>(null);
  const attemptedPanelFetchRef = useRef<Set<string>>(new Set());

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  const mergedPanelBinaries = useMemo(() => {
    const map: Record<string, ArrayBuffer> = { ...panelBinaries };
    for (const proj of projects) {
      if (proj.sourceType !== 'composite' && proj.fileData.byteLength > 0) {
        map[proj.id] = proj.fileData;
      }
    }
    return map;
  }, [panelBinaries, projects]);

  const mergedPanelBinariesRef = useRef<Record<string, ArrayBuffer>>(mergedPanelBinaries);
  mergedPanelBinariesRef.current = mergedPanelBinaries;

  const availableSinglePatterns = useMemo(
    () => projects.filter((p) => p.sourceType !== 'composite'),
    [projects]
  );

  const { syncStatus, hasUnsavedChanges, syncPendingNow, markSynced, markOffline } =
    useAutoSavePattern({
      userId: currentUser?.id ?? null,
      project: activeProject,
      dirtyRevision,
      idleDelayMs: 2500,
    });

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

  const showToast = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3600);
  }, []);

  const ensureCompositePanelBinaries = useCallback(
    async (
      project: PatternProject,
      knownBinaries: Record<string, ArrayBuffer>
    ): Promise<Record<string, ArrayBuffer>> => {
      if (project.sourceType !== 'composite' || !project.counters.panels?.length) {
        return knownBinaries;
      }
      const uniqueIds = Array.from(new Set(project.counters.panels.map((p) => p.patternId)));
      const missingIds = uniqueIds.filter((id) => {
        if (knownBinaries[id] && knownBinaries[id].byteLength > 0) return false;
        return !attemptedPanelFetchRef.current.has(`${project.id}:${id}`);
      });
      if (missingIds.length === 0) {
        return knownBinaries;
      }
      const fetchedEntries: Record<string, ArrayBuffer> = {};
      await Promise.all(
        missingIds.map(async (panelPatternId) => {
          attemptedPanelFetchRef.current.add(`${project.id}:${panelPatternId}`);
          try {
            const buf = await fetchPatternBinary(panelPatternId, project.id);
            fetchedEntries[panelPatternId] = buf;
          } catch {
            // Leave missing so individual panel UI can show unavailable state cleanly
          }
        })
      );
      if (Object.keys(fetchedEntries).length > 0) {
        setPanelBinaries((prev) => ({ ...prev, ...fetchedEntries }));
      }
      return { ...knownBinaries, ...fetchedEntries };
    },
    []
  );

  const ensureBinaryLoaded = useCallback(
    async (userId: string, project: PatternProject): Promise<PatternProject> => {
      if (project.sourceType === 'composite') {
        await ensureCompositePanelBinaries(project, mergedPanelBinariesRef.current);
        return project;
      }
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
    [ensureCompositePanelBinaries]
  );

  // Hydrate missing constituent binaries whenever a composite project is active or gains new panels
  useEffect(() => {
    if (!activeProject || activeProject.sourceType !== 'composite') return;
    void ensureCompositePanelBinaries(activeProject, mergedPanelBinaries);
  }, [activeProject, mergedPanelBinaries, ensureCompositePanelBinaries]);

  const loadUserWorkspace = useCallback(
    async (user: AuthUser) => {
      setIsInitializing(true);
      try {
        const cachedList = (await getCachedProjectsForUser(user.id)).map(normalizeProject);
        const cachedMap = new Map(cachedList.map((p) => [p.id, p]));

        let mergedProjects: PatternProject[] = [];
        let preferredId: string | null = null;

        try {
          const { patterns, lastActivePatternId } = await fetchServerPatterns();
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
          }
          markSynced();
        } catch {
          // Offline fallback using user's cached IndexedDB patterns
          if (cachedList.length > 0) {
            mergedProjects = cachedList;
            preferredId = getStoredActiveProjectId(user.id);
            markOffline();
          } else {
            throw new Error('Could not reach server to load your patterns.');
          }
        }

        const chosen =
          mergedProjects.find((p) => p.id === preferredId) || mergedProjects[0] || null;
        setProjects(mergedProjects);
        if (chosen) {
          setActiveProjectId(chosen.id);
          setStoredActiveProjectId(user.id, chosen.id);
          if (chosen.sourceType === 'composite') {
            const initialBinaries: Record<string, ArrayBuffer> = {};
            for (const proj of mergedProjects) {
              if (proj.sourceType !== 'composite' && proj.fileData.byteLength > 0) {
                initialBinaries[proj.id] = proj.fileData;
              }
            }
            await ensureCompositePanelBinaries(chosen, initialBinaries);
          } else if (chosen.fileData.byteLength === 0) {
            await ensureBinaryLoaded(user.id, chosen);
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load workspace.', 'error');
      } finally {
        setIsInitializing(false);
      }
    },
    [ensureBinaryLoaded, ensureCompositePanelBinaries, markOffline, markSynced, showToast]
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
        if (session.user) {
          setCurrentUser(session.user);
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
  }, []);

  // Pull fresh cross-device updates when returning to this tab without pending local edits
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && currentUserRef.current && !hasUnsavedChanges()) {
        fetchServerPatterns()
          .then(({ patterns }) => {
            setProjects((prev) => {
              const prevMap = new Map(prev.map((p) => [p.id, p]));
              return patterns.map((summary) => {
                const existing = prevMap.get(summary.id);
                if (existing && existing.updatedAt >= summary.updatedAt) {
                  return {
                    ...existing,
                    name: summary.name,
                    sharedWithUsernames: summary.sharedWithUsernames,
                  };
                }
                return mergeSummaryWithCache(summary, existing);
              });
            });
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
      if (!currentUserRef.current) return;
      const targetId = activeProjectIdRef.current;

      setProjects((prev) => {
        const current = prev.find((p) => p.id === targetId) || prev[0];
        if (!current) return prev;
        const next = { ...updater(current), updatedAt: Date.now() };
        return prev.map((p) => (p.id === next.id ? next : p));
      });
      setDirtyRevision((r) => r + 1);
    },
    []
  );

  const handleSelectProject = async (id: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    setActiveProjectId(id);
    setStoredActiveProjectId(user.id, id);
    setActiveNoteId(null);
    setIsCalibratingBox(false);

    setActivePatternOnServer(id).catch(() => {});
    const target = projects.find((p) => p.id === id);
    if (target) {
      if (target.sourceType === 'composite') {
        ensureCompositePanelBinaries(target, mergedPanelBinaries).catch(() => {});
      } else if (target.fileData.byteLength === 0) {
        ensureBinaryLoaded(user.id, target).catch((err) => {
          showToast(err instanceof Error ? err.message : 'Unable to load pattern file.', 'error');
        });
      }
    }
  };

  const uploadSinglePatternFile = async (
    file: File,
    activateAfterUpload = true
  ): Promise<PatternProject> => {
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
      rowDirection: isPdf ? 'top-down' : 'bottom-up',
    };
    const initialCounters: CounterState = {
      ...DEFAULT_COUNTER_STATE,
      rowCount: 1,
      targetRows: null,
      stitchCount: 1,
      targetStitches: null,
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
    });

    const newProject: PatternProject = {
      ...mergeSummaryWithCache(serverMeta, undefined),
      fileData: buffer,
    };

    await cacheProjectForUser(user.id, newProject);
    setProjects((prev) => [newProject, ...prev]);
    if (activateAfterUpload) {
      setActiveProjectId(newProject.id);
      setStoredActiveProjectId(user.id, newProject.id);
      setActiveNoteId(null);
      setIsCalibratingBox(false);
    }
    markSynced();
    return newProject;
  };

  const handleUploadFile = async (file: File) => {
    const uploaded = await uploadSinglePatternFile(file, true);
    showToast(`Saved "${uploaded.name}" to your library.`);
  };

  const handleCreateCompositeProject = async (
    name: string,
    panels: CompositePanelLayout[]
  ) => {
    const user = currentUserRef.current;
    if (!user) return;
    const initialCursor: CursorState = {
      ...DEFAULT_CURSOR_STATE,
      xPercent: 50,
      yPercent: 50,
      rowDirection: 'bottom-up',
    };
    const initialCounters: CounterState = {
      ...DEFAULT_COUNTER_STATE,
      rowCount: 1,
      stitchCount: 1,
      panels,
    };

    const serverMeta = await uploadPatternToServer({
      name,
      sourceType: 'composite',
      mimeType: 'application/vnd.rowline-composite',
      pageCount: 1,
      currentPage: 1,
      cursor: initialCursor,
      counters: initialCounters,
      notes: [],
    });

    const newProject: PatternProject = {
      ...mergeSummaryWithCache(serverMeta, undefined),
      fileData: new ArrayBuffer(0),
    };

    await cacheProjectForUser(user.id, newProject);
    setProjects((prev) => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    setStoredActiveProjectId(user.id, newProject.id);
    setActiveNoteId(null);
    setIsCalibratingBox(false);
    setIsCreateProjectOpen(false);
    setIsLibraryOpen(false);
    markSynced();
    await ensureCompositePanelBinaries(newProject, mergedPanelBinaries);
    showToast(`Created side-by-side project "${name}".`);
  };

  const handleDeleteProject = async (id: string) => {
    const user = currentUserRef.current;
    if (!user) return;
    await deletePatternOnServer(id);
    await removeCachedProjectForUser(user.id, id);
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (id === activeProjectId && remaining.length > 0) {
        const nextId = remaining[0].id;
        setActiveProjectId(nextId);
        setStoredActiveProjectId(user.id, nextId);
        setActivePatternOnServer(nextId).catch(() => {});
        if (remaining[0].sourceType === 'composite') {
          ensureCompositePanelBinaries(remaining[0], mergedPanelBinaries).catch(() => {});
        } else if (remaining[0].fileData.byteLength === 0) {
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

  const handleUpdateSharing = async (id: string, sharedWithUsernames: string[]) => {
    const res = await updatePatternMetaOnServer(id, { sharedWithUsernames });
    setProjects((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, sharedWithUsernames: res.sharedWithUsernames } : p
      )
    );
  };

  const handleLogout = async () => {
    await syncPendingNow();
    await logoutAccount();
    setCurrentUser(null);
    setProjects([]);
    setPanelBinaries({});
    setActiveProjectId('');
    setActiveNoteId(null);
    setIsCalibratingBox(false);
    setIsAccountOpen(false);
    setIsLibraryOpen(false);
    setIsCreateProjectOpen(false);
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
      setRoutePath('/');
    }
  };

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

  const handleUpdatePanels = useCallback(
    (panels: CompositePanelLayout[]) => {
      updateActiveProject((proj) => ({
        ...proj,
        counters: { ...proj.counters, panels },
      }));
    },
    [updateActiveProject]
  );

  const handleExportPdf = () => {
    if (!activeProject || isExporting) return;
    setIsExportModalOpen(true);
  };

  const handleConfirmExportPdf = async (fileName: string) => {
    if (!activeProject || isExporting) return;
    setIsExporting(true);
    try {
      if (activeProject.sourceType === 'composite') {
        const loadedBins = await ensureCompositePanelBinaries(
          activeProject,
          mergedPanelBinaries
        );
        const savedName = await exportAnnotatedPdf(activeProject, fileName, loadedBins);
        setIsExportModalOpen(false);
        showToast(`Saved ${savedName} with side margin notes.`);
      } else {
        const target =
          activeProject.fileData.byteLength > 0 || !currentUser
            ? activeProject
            : await ensureBinaryLoaded(currentUser.id, activeProject);
        const savedName = await exportAnnotatedPdf(target, fileName);
        setIsExportModalOpen(false);
        showToast(`Saved ${savedName} with side margin notes.`);
      }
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
        e.preventDefault();
        handleNudgeCursor(-activeProject.cursor.stepXPercent, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNudgeCursor(activeProject.cursor.stepXPercent, 0);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProject, currentUser, handleNudgeCursor, handleStepRow]);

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

  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <input
        ref={quickUploadRef}
        type="file"
        accept="application/pdf,image/*"
        onChange={onQuickFileInput}
        className="hidden"
      />

      {/* Top Navigation Bar — 3-Zone Contract */}
      <header className="h-12 sm:h-14 px-2.5 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 sm:gap-6 shrink-0">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="/"
          onClick={(e) => e.preventDefault()}
          className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          Rowline
        </a>

        {/* Zone 2: Clean single-line workspace links */}
        <nav aria-label="Workspace actions" className="flex items-center gap-2 sm:gap-5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 min-w-0">
          <button
            type="button"
            onClick={() => setIsLibraryOpen(true)}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer max-w-[92px] sm:max-w-[200px]"
            title={`Switch pattern (${activeProject.name})`}
          >
            <FolderOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{activeProject.name}</span>
          </button>

          <button
            type="button"
            onClick={() => quickUploadRef.current?.click()}
            className="hidden sm:inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import File</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCreateProjectOpen(true)}
            title="Create side-by-side multi-pattern project"
            className="hidden md:inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Side-by-Side</span>
          </button>

          <button
            type="button"
            onClick={() => setIsTutorialOpen(true)}
            title="Open Rowline user guide"
            aria-label="Open Rowline tutorial"
            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Tutorial</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">{theme === 'light' ? 'Low Light' : 'Daylight'}</span>
          </button>

          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => void navigateTo('/admin')}
              className="hidden sm:inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsAccountOpen(true)}
            title={`Account settings for @${currentUser.username}`}
            className="hidden lg:inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <User className="w-3.5 h-3.5" aria-hidden="true" />
            <span>@{currentUser.username}</span>
          </button>
        </nav>

        {/* Zone 3: Install App + Primary Export CTA */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{isExporting ? 'Exporting...' : 'Export PDF'}</span>
            <span className="sm:hidden">{isExporting ? '...' : 'PDF'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace — desktop split kept down to 400px viewport width */}
      <main className="flex-1 flex flex-col min-[400px]:flex-row min-h-0 overflow-hidden">
        {/* Pattern Document Stage */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col relative">
          {activeProject.sourceType !== 'composite' &&
          (isLoadingFile || activeProject.fileData.byteLength === 0) ? (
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
              panels={activeProject.counters.panels}
              panelBinaries={mergedPanelBinaries}
              availableSinglePatterns={availableSinglePatterns}
              isCalibratingBox={isCalibratingBox}
              onCalibratingBoxChange={setIsCalibratingBox}
              onUpdatePanels={handleUpdatePanels}
              onPageCountDetected={handlePageCountDetected}
              onPageChange={handlePageChange}
              onCursorChange={handleCursorChange}
              onSelectNote={(note) => {
                handleJumpToNote(note);
                if (window.innerWidth < 400) {
                  setMobileSheet('notes');
                } else if (rightRailMode === 'counters') {
                  setRightRailMode('split');
                }
              }}
            />
          )}
        </div>

        {/* Desktop Side Rail (>= 400px): Stitch/Row Counters + Margin Notes */}
        <aside className="hidden min-[400px]:flex min-[400px]:flex-col w-[196px] sm:w-[272px] md:w-[330px] lg:w-[380px] xl:w-[416px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-h-0">
          <div className="px-2 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900">
            <div className="grid grid-cols-3 w-full rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setRightRailMode('split')}
                className={`py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
                className={`py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
                className={`py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  rightRailMode === 'notes'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Notes ({activeProject.notes.length})
              </button>
            </div>
          </div>

          <div className="px-2.5 sm:px-4 py-1.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500">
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

          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {rightRailMode !== 'notes' && (
              <div
                className={
                  rightRailMode === 'counters'
                    ? 'flex-1 overflow-y-auto'
                    : 'shrink-0 border-b border-slate-200 dark:border-slate-800 max-h-[54%] overflow-y-auto'
                }
              >
                <CounterPanel
                  counters={activeProject.counters}
                  cursor={activeProject.cursor}
                  isCalibratingBox={isCalibratingBox}
                  onStartBoxCalibration={() => setIsCalibratingBox((v) => !v)}
                  onStepRow={handleStepRow}
                  onStepStitch={handleStepStitch}
                  onCountersChange={handleCountersChange}
                  onCursorChange={handleCursorChange}
                  onNudgeCursor={handleNudgeCursor}
                />
              </div>
            )}

            {rightRailMode !== 'counters' && (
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
                />
              </div>
            )}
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
            onClick={() => setMobileSheet((s) => (s === 'counters' ? 'none' : 'counters'))}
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
          <button
            type="button"
            onClick={() => handleStepStitch(1)}
            aria-label="Increase stitch count"
            className="min-h-[44px] px-2.5 flex flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 active:scale-[0.96] cursor-pointer"
          >
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 leading-none">ST +1</span>
            <span className="text-sm font-bold font-mono-tabular text-slate-900 dark:text-white leading-tight">
              {activeProject.counters.stitchCount}
            </span>
          </button>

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
        onClose={() => setIsLibraryOpen(false)}
        onSelectProject={handleSelectProject}
        onUploadFile={handleUploadFile}
        onOpenCreateComposite={() => {
          setIsLibraryOpen(false);
          setIsCreateProjectOpen(true);
        }}
        onDeleteProject={handleDeleteProject}
        onRenameProject={handleRenameProject}
        onUpdateSharing={handleUpdateSharing}
        onOpenAccount={() => setIsAccountOpen(true)}
        onOpenAdmin={() => void navigateTo('/admin')}
        onLogout={handleLogout}
      />

      {/* Side-by-Side Multi-Pattern Project Builder */}
      <CreateProjectModal
        isOpen={isCreateProjectOpen}
        patterns={projects}
        onClose={() => setIsCreateProjectOpen(false)}
        onUploadSinglePattern={(file) => uploadSinglePatternFile(file, false)}
        onCreateCompositeProject={handleCreateCompositeProject}
      />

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
        onClose={() => setIsAccountOpen(false)}
        onUserUpdated={(updated) => setCurrentUser(updated)}
        onOpenAdmin={() => void navigateTo('/admin')}
        onLogout={handleLogout}
      />

      {/* Export PDF Filename Prompt Modal */}
      <ExportPdfModal
        isOpen={isExportModalOpen}
        defaultFileName={`${activeProject.name.replace(/\.pdf$/i, '')}-annotated`}
        noteCount={activeProject.notes.length}
        pageCount={activeProject.pageCount}
        isExporting={isExporting}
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
