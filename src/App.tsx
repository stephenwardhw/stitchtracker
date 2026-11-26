import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileDown,
  FolderOpen,
  MessageSquareText,
  Minus,
  Moon,
  Plus,
  SlidersHorizontal,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { CounterPanel } from './components/CounterPanel';
import { ExportPdfModal } from './components/ExportPdfModal';
import { NotesPanel } from './components/NotesPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PatternCanvas } from './components/PatternCanvas';
import { ProjectLibraryModal } from './components/ProjectLibraryModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  CounterState,
  CursorState,
  DEFAULT_COUNTER_STATE,
  DEFAULT_CURSOR_STATE,
  PatternNote,
  PatternProject,
} from './types/pattern';
import { exportAnnotatedPdf } from './utils/pdfExport';
import { generateSampleChartBuffer } from './utils/samplePattern';
import {
  deleteProject as deleteStoredProject,
  getAllProjects,
  getStoredActiveProjectId,
  getStoredTheme,
  saveProject,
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

export default function App() {
  const [projects, setProjects] = useState<PatternProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [isInitializing, setIsInitializing] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => getStoredTheme());
  const [rightRailMode, setRightRailMode] = useState<RightRailMode>('split');
  const [mobileSheet, setMobileSheet] = useState<MobileSheet>('none');
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);

  const quickUploadRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<number | null>(null);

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

  // Load saved projects from IndexedDB, or seed with sample knitting chart
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let existing = await getAllProjects();
        if (existing.length === 0) {
          const sampleBuf = await generateSampleChartBuffer();
          const now = Date.now();
          const sampleProject: PatternProject = {
            id: createId(),
            name: 'Nordic Braided Cable (Sample)',
            sourceType: 'image',
            mimeType: 'image/png',
            fileData: sampleBuf,
            pageCount: 1,
            currentPage: 1,
            cursor: { ...DEFAULT_CURSOR_STATE, xPercent: 50, yPercent: 65.5 },
            counters: { ...DEFAULT_COUNTER_STATE, rowCount: 3, targetRows: 16, stitchCount: 8, targetStitches: 16 },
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
            updatedAt: now,
            isSample: true,
          };
          await saveProject(sampleProject);
          existing = [sampleProject];
        }

        if (!cancelled) {
          setProjects(existing);
          const storedId = getStoredActiveProjectId();
          const found = existing.find((p) => p.id === storedId);
          setActiveProjectId(found ? found.id : existing[0].id);
          setIsInitializing(false);
        }
      } catch (err) {
        if (!cancelled) {
          setIsInitializing(false);
          showToast(err instanceof Error ? err.message : 'Unable to load offline storage.', 'error');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [showToast]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  const updateActiveProject = useCallback(
    (updater: (prev: PatternProject) => PatternProject) => {
      setProjects((prev) => {
        const current = prev.find((p) => p.id === activeProjectId) || prev[0];
        if (!current) return prev;
        const next = { ...updater(current), updatedAt: Date.now() };
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
        }
        saveTimerRef.current = window.setTimeout(() => {
          saveProject(next).catch(() => {});
        }, 180);
        return prev.map((p) => (p.id === next.id ? next : p));
      });
    },
    [activeProjectId]
  );

  const handleSelectProject = (id: string) => {
    setActiveProjectId(id);
    setStoredActiveProjectId(id);
    setActiveNoteId(null);
  };

  const handleUploadFile = async (file: File) => {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name);

    if (!isPdf && !isImage) {
      throw new Error('Please choose a PDF document or an image file (PNG, JPG, WebP).');
    }

    const buffer = await file.arrayBuffer();
    const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Knitting Pattern';
    const newProject: PatternProject = {
      id: createId(),
      name: cleanName,
      sourceType: isPdf ? 'pdf' : 'image',
      mimeType: file.type || (isPdf ? 'application/pdf' : 'image/png'),
      fileData: buffer,
      pageCount: 1,
      currentPage: 1,
      cursor: {
        ...DEFAULT_CURSOR_STATE,
        yPercent: isPdf ? 20 : 50,
        rowDirection: isPdf ? 'top-down' : 'bottom-up',
      },
      counters: {
        ...DEFAULT_COUNTER_STATE,
        rowCount: 1,
        targetRows: null,
        stitchCount: 1,
        targetStitches: null,
      },
      notes: [],
      updatedAt: Date.now(),
    };

    await saveProject(newProject);
    setProjects((prev) => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    setStoredActiveProjectId(newProject.id);
    setActiveNoteId(null);
    showToast(`Loaded "${cleanName}"`);
  };

  const handleDeleteProject = async (id: string) => {
    await deleteStoredProject(id);
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (id === activeProjectId && remaining.length > 0) {
        setActiveProjectId(remaining[0].id);
        setStoredActiveProjectId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleRenameProject = async (id: string, newName: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    const updated = { ...target, name: newName, updatedAt: Date.now() };
    await saveProject(updated);
    setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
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
          // Charts count stitches right-to-left on RS rows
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

  const handleConfirmExportPdf = async (fileName: string) => {
    if (!activeProject || isExporting) return;
    setIsExporting(true);
    try {
      const savedName = await exportAnnotatedPdf(activeProject, fileName);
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
      if (!activeProject) return;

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
  }, [activeProject, handleNudgeCursor, handleStepRow]);

  // Quick-upload handler from top bar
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

  if (isInitializing || !activeProject) {
    return (
      <div className="h-dvh flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
        <p className="text-sm font-medium">Loading knitting workspace...</p>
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
      <header className="h-12 sm:h-14 px-3 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 sm:gap-8 shrink-0">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="/"
          onClick={(e) => e.preventDefault()}
          className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          Rowline
        </a>

        {/* Zone 2: Clean single-line workspace links */}
        <nav aria-label="Workspace actions" className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 min-w-0">
          <button
            type="button"
            onClick={() => setIsLibraryOpen(true)}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer max-w-[140px] sm:max-w-[240px]"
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
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{theme === 'light' ? 'Low Light' : 'Daylight'}</span>
          </button>
        </nav>

        {/* Zone 3: Install App + Primary Export CTA */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[40px] px-3 sm:px-4 py-1.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isExporting ? 'Exporting...' : 'Export PDF'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Pattern Document Stage */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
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
            onPageCountDetected={handlePageCountDetected}
            onPageChange={handlePageChange}
            onCursorChange={handleCursorChange}
            onSelectNote={(note) => {
              handleJumpToNote(note);
              if (window.innerWidth < 1024) {
                setMobileSheet('notes');
              } else if (rightRailMode === 'counters') {
                setRightRailMode('split');
              }
            }}
          />
        </div>

        {/* Desktop Side Rail: Stitch/Row Counters + Margin Notes */}
        <aside className="hidden lg:flex lg:flex-col w-[380px] xl:w-[416px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-h-0">
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900">
            <div className="grid grid-cols-3 w-full rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setRightRailMode('split')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  rightRailMode === 'split'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Split View
              </button>
              <button
                type="button"
                onClick={() => setRightRailMode('counters')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
                className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  rightRailMode === 'notes'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Notes ({activeProject.notes.length})
              </button>
            </div>
          </div>

          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {rightRailMode !== 'notes' && (
              <div
                className={
                  rightRailMode === 'counters'
                    ? 'flex-1 overflow-y-auto'
                    : 'shrink-0 border-b border-slate-200 dark:border-slate-800 max-h-[52%] overflow-y-auto'
                }
              >
                <CounterPanel
                  counters={activeProject.counters}
                  cursor={activeProject.cursor}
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

      {/* Mobile Compact Thumb Zone Bar (<= 64px, keeping total sticky chrome <= 15%) */}
      <div className="lg:hidden h-16 px-2.5 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0 pb-safe">
        {/* Quick Row Stepper */}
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

        {/* Quick Stitch Increment & Drawers */}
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

      {/* Mobile Slide-Up Bottom Sheet */}
      {mobileSheet !== 'none' && (
        <div
          className="lg:hidden fixed inset-0 z-40 flex items-end bg-slate-950/50 backdrop-blur-xs"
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
        projects={projects}
        activeProjectId={activeProject.id}
        onClose={() => setIsLibraryOpen(false)}
        onSelectProject={handleSelectProject}
        onUploadFile={handleUploadFile}
        onDeleteProject={handleDeleteProject}
        onRenameProject={handleRenameProject}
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
