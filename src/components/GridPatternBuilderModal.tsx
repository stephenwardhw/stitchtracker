import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eraser,
  FileDown,
  Globe,
  Grid,
  ImagePlus,
  Lock,
  RotateCcw,
  Save,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CustomGridData } from '../types/pattern';
import {
  BUILTIN_STITCH_STAMPS,
  cellKey,
  exportGridPatternPdf,
  fileToStampDataUrl,
  GridStamp,
  RenderedGridPng,
  renderGridPatternToPng,
} from '../utils/gridRenderer';
import { ConfirmModal } from './ConfirmModal';
import { ExportPdfModal } from './ExportPdfModal';

export interface EditableGridPatternInput {
  id: string;
  title: string;
  isPublic: boolean;
  gridData: CustomGridData;
}

interface GridPatternBuilderModalProps {
  isOpen: boolean;
  initialPattern?: EditableGridPatternInput | null;
  onClose: () => void;
  onSaveToWorkspace: (
    rendered: RenderedGridPng,
    title: string,
    rows: number,
    cols: number,
    gridData: CustomGridData,
    isPublic: boolean,
    editingPatternId?: string
  ) => Promise<void>;
  onPdfExported?: (fileName: string) => void;
}

const MAX_ROWS = 80;
const MAX_COLS = 60;

export const GridPatternBuilderModal: React.FC<GridPatternBuilderModalProps> = ({
  isOpen,
  initialPattern = null,
  onClose,
  onSaveToWorkspace,
  onPdfExported,
}) => {
  const [title, setTitle] = useState('Custom Grid Pattern');
  const [isPublic, setIsPublic] = useState(false);
  const [rows, setRows] = useState(16);
  const [cols, setCols] = useState(16);
  const [draftRows, setDraftRows] = useState(16);
  const [draftCols, setDraftCols] = useState(16);
  const [showNumbers, setShowNumbers] = useState(true);

  const [customStamps, setCustomStamps] = useState<GridStamp[]>([]);
  const [selectedTool, setSelectedTool] = useState<string>(BUILTIN_STITCH_STAMPS[0].id);
  const [cells, setCells] = useState<Record<string, string>>({});
  const [undoStack, setUndoStack] = useState<Array<Record<string, string>>>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [hoveredCell, setHoveredCell] = useState<{ row: number; col: number } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [pendingShrink, setPendingShrink] = useState<{
    nextRows: number;
    nextCols: number;
    droppedCount: number;
  } | null>(null);
  const [pendingDeleteStamp, setPendingDeleteStamp] = useState<GridStamp | null>(null);

  const stampInputRef = useRef<HTMLInputElement>(null);
  const gridBodyRef = useRef<HTMLDivElement>(null);
  const isPaintingRef = useRef(false);
  const lastCellRef = useRef<{ row: number; col: number } | null>(null);
  const strokeStartSnapshotRef = useRef<Record<string, string> | null>(null);
  const strokeChangedRef = useRef(false);

  const allStamps = useMemo(
    () => [...customStamps, ...BUILTIN_STITCH_STAMPS],
    [customStamps]
  );

  const stampsById = useMemo(() => {
    const map = new Map<string, GridStamp>();
    for (const s of allStamps) {
      map.set(s.id, s);
    }
    return map;
  }, [allStamps]);

  const activeStamp = selectedTool === 'eraser' ? null : stampsById.get(selectedTool) || null;
  const filledCellCount = useMemo(() => Object.keys(cells).length, [cells]);

  const isEditing = Boolean(initialPattern);

  useEffect(() => {
    if (!isOpen) return;
    if (initialPattern) {
      const g = initialPattern.gridData;
      const safeRows = Math.max(1, Math.min(MAX_ROWS, Math.round(g.rows) || 16));
      const safeCols = Math.max(1, Math.min(MAX_COLS, Math.round(g.cols) || 16));
      setTitle(initialPattern.title || 'Custom Grid Pattern');
      setIsPublic(Boolean(initialPattern.isPublic));
      setRows(safeRows);
      setCols(safeCols);
      setDraftRows(safeRows);
      setDraftCols(safeCols);
      setShowNumbers(g.showNumbers !== false);
      setCustomStamps(
        Array.isArray(g.customStamps)
          ? g.customStamps.map((s) => ({
              id: s.id,
              name: s.name,
              dataUrl: s.dataUrl,
              isBuiltin: false,
            }))
          : []
      );
      setCells({ ...(g.cells || {}) });
      setUndoStack([]);
      setHasUnsavedChanges(false);
      setSelectedTool(BUILTIN_STITCH_STAMPS[0].id);
      setUploadError(null);
      setZoom(1);
    } else {
      setTitle('Custom Grid Pattern');
      setIsPublic(false);
      setRows(16);
      setCols(16);
      setDraftRows(16);
      setDraftCols(16);
      setShowNumbers(true);
      setCustomStamps([]);
      setCells({});
      setUndoStack([]);
      setHasUnsavedChanges(false);
      setSelectedTool(BUILTIN_STITCH_STAMPS[0].id);
      setUploadError(null);
      setZoom(1);
    }
    setConfirmClearOpen(false);
    setConfirmDiscardOpen(false);
    setPendingShrink(null);
    setPendingDeleteStamp(null);
  }, [isOpen, initialPattern]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setCells(last);
      setHasUnsavedChanges(true);
      return prev.slice(0, -1);
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (!isInput && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'Escape' && !isSaving && !isExportingPdf && !isExportModalOpen) {
        if (hasUnsavedChanges && filledCellCount > 0) {
          setConfirmDiscardOpen(true);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isOpen,
    isSaving,
    isExportingPdf,
    isExportModalOpen,
    hasUnsavedChanges,
    filledCellCount,
    handleUndo,
    onClose,
  ]);

  if (!isOpen) return null;

  const requestClose = () => {
    if (isSaving || isExportingPdf) return;
    if (hasUnsavedChanges && filledCellCount > 0) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  };

  const applyGridDimensions = (nextRows: number, nextCols: number) => {
    setUndoStack((prev) => [...prev.slice(-39), cells]);
    setCells((prev) => {
      const cropped: Record<string, string> = {};
      for (const [key, val] of Object.entries(prev)) {
        const [rStr, cStr] = key.split(',');
        const r = Number(rStr);
        const c = Number(cStr);
        if (r >= 0 && r < nextRows && c >= 0 && c < nextCols) {
          cropped[key] = val;
        }
      }
      return cropped;
    });
    setRows(nextRows);
    setCols(nextCols);
    setDraftRows(nextRows);
    setDraftCols(nextCols);
    setHasUnsavedChanges(true);
  };

  const handleApplyGridSize = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clampedRows = Math.max(1, Math.min(MAX_ROWS, Math.round(draftRows) || 1));
    const clampedCols = Math.max(1, Math.min(MAX_COLS, Math.round(draftCols) || 1));

    let droppedCount = 0;
    for (const key of Object.keys(cells)) {
      const [rStr, cStr] = key.split(',');
      const r = Number(rStr);
      const c = Number(cStr);
      if (r >= clampedRows || c >= clampedCols) {
        droppedCount++;
      }
    }

    if (droppedCount > 0) {
      setPendingShrink({ nextRows: clampedRows, nextCols: clampedCols, droppedCount });
      return;
    }

    applyGridDimensions(clampedRows, clampedCols);
  };

  const handleUploadStamps = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadError(null);
    try {
      const created: GridStamp[] = [];
      for (const file of files) {
        const dataUrl = await fileToStampDataUrl(file);
        const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Stitch Image';
        created.push({
          id:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? `custom-${crypto.randomUUID()}`
              : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: cleanName.slice(0, 36),
          dataUrl,
          isBuiltin: false,
        });
      }
      if (created.length > 0) {
        setCustomStamps((prev) => [...created, ...prev]);
        setSelectedTool(created[0].id);
        setHasUnsavedChanges(true);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to load image file.');
    } finally {
      e.target.value = '';
    }
  };

  const getCellFromClientPoint = (clientX: number, clientY: number): { row: number; col: number } | null => {
    const el = gridBodyRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      return null;
    }
    const col = Math.max(0, Math.min(cols - 1, Math.floor(((clientX - rect.left) / rect.width) * cols)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor(((clientY - rect.top) / rect.height) * rows)));
    return { row, col };
  };

  // Paint along a Bresenham line between cells so rapid pointer drags never leave gaps
  const paintBetweenCells = (
    from: { row: number; col: number },
    to: { row: number; col: number }
  ) => {
    const coords: Array<{ row: number; col: number }> = [];
    let r0 = from.row;
    let c0 = from.col;
    const r1 = to.row;
    const c1 = to.col;
    const dr = Math.abs(r1 - r0);
    const dc = Math.abs(c1 - c0);
    const sr = r0 < r1 ? 1 : -1;
    const sc = c0 < c1 ? 1 : -1;
    let err = dc - dr;

    while (true) {
      coords.push({ row: r0, col: c0 });
      if (r0 === r1 && c0 === c1) break;
      const e2 = 2 * err;
      if (e2 > -dr) {
        err -= dr;
        c0 += sc;
      }
      if (e2 < dc) {
        err += dc;
        r0 += sr;
      }
    }

    setCells((prev) => {
      let next: Record<string, string> | null = null;
      for (const pt of coords) {
        const key = cellKey(pt.row, pt.col);
        if (selectedTool === 'eraser') {
          if (key in prev) {
            if (!next) next = { ...prev };
            delete next[key];
          }
        } else if (prev[key] !== selectedTool) {
          if (!next) next = { ...prev };
          next[key] = selectedTool;
        }
      }
      if (next) {
        strokeChangedRef.current = true;
        setHasUnsavedChanges(true);
        return next;
      }
      return prev;
    });
  };

  const handleGridPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const cell = getCellFromClientPoint(e.clientX, e.clientY);
    if (!cell) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    isPaintingRef.current = true;
    lastCellRef.current = cell;
    strokeStartSnapshotRef.current = cells;
    strokeChangedRef.current = false;
    setHoveredCell(cell);
    paintBetweenCells(cell, cell);
  };

  const handleGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cell = getCellFromClientPoint(e.clientX, e.clientY);
    setHoveredCell(cell);
    if (!isPaintingRef.current || !cell) return;
    const prevCell = lastCellRef.current || cell;
    paintBetweenCells(prevCell, cell);
    lastCellRef.current = cell;
  };

  const finishStroke = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPaintingRef.current) return;
    isPaintingRef.current = false;
    lastCellRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (strokeChangedRef.current && strokeStartSnapshotRef.current) {
      const snap = strokeStartSnapshotRef.current;
      setUndoStack((prev) => [...prev.slice(-39), snap]);
    }
    strokeStartSnapshotRef.current = null;
    strokeChangedRef.current = false;
  };

  const handleSavePattern = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setUploadError(null);
    try {
      const cleanTitle = title.trim() || 'Custom Grid Pattern';
      const rendered = await renderGridPatternToPng({
        title: cleanTitle,
        rows,
        cols,
        cells,
        stampsById,
        showNumbers,
      });
      const gridData: CustomGridData = {
        version: 1,
        rows,
        cols,
        showNumbers,
        cells: { ...cells },
        customStamps: customStamps.map((s) => ({
          id: s.id,
          name: s.name,
          dataUrl: s.dataUrl,
          isBuiltin: false,
        })),
      };
      await onSaveToWorkspace(
        rendered,
        cleanTitle,
        rows,
        cols,
        gridData,
        isPublic,
        initialPattern?.id
      );
      setHasUnsavedChanges(false);
      onClose();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to save grid pattern.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmExportPdf = async (fileName: string) => {
    setIsExportingPdf(true);
    setUploadError(null);
    try {
      const savedName = await exportGridPatternPdf(
        {
          title: title.trim() || 'Custom Grid Pattern',
          rows,
          cols,
          cells,
          stampsById,
          showNumbers,
        },
        fileName
      );
      setIsExportModalOpen(false);
      onPdfExported?.(savedName);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const removeCustomStamp = (stamp: GridStamp) => {
    setCustomStamps((prev) => prev.filter((s) => s.id !== stamp.id));
    setUndoStack((prev) => [...prev.slice(-39), cells]);
    setCells((prev) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (v !== stamp.id) next[k] = v;
      }
      return next;
    });
    setHasUnsavedChanges(true);
    if (selectedTool === stamp.id) {
      setSelectedTool(BUILTIN_STITCH_STAMPS[0].id);
    }
  };

  const cellPx = Math.max(18, Math.min(40, Math.round(32 * zoom)));
  const gridWidthPx = cols * cellPx;
  const gridHeightPx = rows * cellPx;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="grid-builder-title"
      onClick={requestClose}
    >
      <div
        className="w-full sm:max-w-6xl h-[94dvh] sm:h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Grid className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="grid-builder-title"
                className="text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                {isEditing ? 'Edit Custom Grid Pattern' : 'Create Grid Knitting Pattern'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Set grid size, pick or upload a knitting image, then click or drag across cells to paint.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving || isExportingPdf}
            onClick={requestClose}
            aria-label="Close grid pattern creator"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Workspace Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Controls & Image Stamp Palette */}
          <aside className="w-full md:w-80 lg:w-88 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 overflow-y-auto p-4 space-y-5 max-h-[40vh] md:max-h-none">
            {/* Pattern Name & Library Visibility */}
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="grid-pattern-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Pattern Name
                </label>
                <input
                  id="grid-pattern-name"
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setHasUnsavedChanges(true);
                  }}
                  maxLength={100}
                  placeholder="Custom Grid Pattern"
                  className="mt-1.5 w-full h-10 px-3 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Library Visibility
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsPublic(false);
                      setHasUnsavedChanges(true);
                    }}
                    aria-pressed={!isPublic}
                    className={`min-h-[36px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      !isPublic
                        ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:bg-sky-400/15 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Private</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPublic(true);
                      setHasUnsavedChanges(true);
                    }}
                    aria-pressed={isPublic}
                    className={`min-h-[36px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      isPublic
                        ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:bg-sky-400/15 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Public</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Grid Dimensions */}
            <form onSubmit={handleApplyGridSize} className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Grid Size
                </span>
                <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                  {cols} × {rows}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="grid-cols-input"
                    className="block text-[11px] font-medium text-slate-500 dark:text-slate-400"
                  >
                    Columns (Stitches)
                  </label>
                  <input
                    id="grid-cols-input"
                    type="number"
                    min={1}
                    max={MAX_COLS}
                    value={draftCols}
                    onChange={(e) => setDraftCols(Math.max(1, Math.min(MAX_COLS, parseInt(e.target.value, 10) || 1)))}
                    className="mt-1 w-full h-9 px-2.5 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="grid-rows-input"
                    className="block text-[11px] font-medium text-slate-500 dark:text-slate-400"
                  >
                    Rows
                  </label>
                  <input
                    id="grid-rows-input"
                    type="number"
                    min={1}
                    max={MAX_ROWS}
                    value={draftRows}
                    onChange={(e) => setDraftRows(Math.max(1, Math.min(MAX_ROWS, parseInt(e.target.value, 10) || 1)))}
                    className="mt-1 w-full h-9 px-2.5 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showNumbers}
                    onChange={(e) => {
                      setShowNumbers(e.target.checked);
                      setHasUnsavedChanges(true);
                    }}
                    className="w-3.5 h-3.5 accent-[#0F5C6E]"
                  />
                  <span>Show row/stitch numbers</span>
                </label>

                <button
                  type="submit"
                  disabled={draftRows === rows && draftCols === cols}
                  className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  Apply Size
                </button>
              </div>
            </form>

            {/* Stamp / Knitting Image Selector */}
            <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Knitting Images &amp; Symbols
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTool('eraser')}
                  aria-pressed={selectedTool === 'eraser'}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer whitespace-nowrap ${
                    selectedTool === 'eraser'
                      ? 'border-amber-600 bg-amber-50 text-amber-800 dark:border-amber-400 dark:bg-amber-950/60 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Eraser className="w-3 h-3" aria-hidden="true" />
                  <span>Eraser</span>
                </button>
              </div>

              <input
                ref={stampInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleUploadStamps}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => stampInputRef.current?.click()}
                className="w-full min-h-[40px] px-3 inline-flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#0F5C6E]/60 bg-[#0F5C6E]/6 hover:bg-[#0F5C6E]/12 text-[#0F5C6E] dark:border-sky-400/50 dark:bg-sky-400/10 dark:text-sky-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Upload Knitting Image(s)</span>
              </button>

              {uploadError && (
                <p className="text-xs text-red-600 dark:text-red-400">{uploadError}</p>
              )}

              {/* Custom Uploaded Images */}
              {customStamps.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Uploaded Images ({customStamps.length})
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {customStamps.map((stamp) => {
                      const isSelected = selectedTool === stamp.id;
                      return (
                        <div key={stamp.id} className="relative group">
                          <button
                            type="button"
                            onClick={() => setSelectedTool(stamp.id)}
                            aria-pressed={isSelected}
                            title={`Select ${stamp.name}`}
                            className={`w-full flex flex-col items-center gap-1 p-1.5 rounded-xl border text-center transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 ring-2 ring-[#0F5C6E]/25 dark:border-sky-400 dark:bg-sky-400/15'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-400'
                            }`}
                          >
                            <img
                              src={stamp.dataUrl}
                              alt={stamp.name}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 object-contain rounded bg-white"
                            />
                            <span className="w-full text-[10px] font-medium text-slate-700 dark:text-slate-200 truncate">
                              {stamp.name}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const usedInGrid = Object.values(cells).includes(stamp.id);
                              if (usedInGrid) {
                                setPendingDeleteStamp(stamp);
                              } else {
                                removeCustomStamp(stamp);
                              }
                            }}
                            aria-label={`Delete uploaded image ${stamp.name}`}
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-500 hover:text-red-600 flex items-center justify-center shadow-xs opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Built-in Knitting Stitches */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Built-in Stitch Library
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {BUILTIN_STITCH_STAMPS.map((stamp) => {
                    const isSelected = selectedTool === stamp.id;
                    return (
                      <button
                        key={stamp.id}
                        type="button"
                        onClick={() => setSelectedTool(stamp.id)}
                        aria-pressed={isSelected}
                        className={`flex items-center gap-2 p-1.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 ring-2 ring-[#0F5C6E]/25 dark:border-sky-400 dark:bg-sky-400/15'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-400'
                        }`}
                      >
                        <img
                          src={stamp.dataUrl}
                          alt={stamp.name}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 object-contain rounded border border-slate-200 bg-white shrink-0"
                        />
                        <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                          {stamp.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>

          {/* Right Interactive Grid Stage */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-slate-100/80 dark:bg-slate-950">
            {/* Grid Toolbar */}
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {activeStamp ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src={activeStamp.dataUrl}
                      alt={activeStamp.name}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 object-contain rounded border border-slate-200 bg-white shrink-0"
                    />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      Active: {activeStamp.name}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    Active: Eraser
                  </span>
                )}

                <span className="text-xs font-mono-tabular text-slate-400 dark:text-slate-500 whitespace-nowrap">
                  {hoveredCell
                    ? `· Row ${rows - hoveredCell.row}, St ${cols - hoveredCell.col}`
                    : `· ${filledCellCount} filled`}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                    aria-label="Zoom out grid"
                    className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="px-2 min-h-[30px] text-[11px] font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 rounded cursor-pointer"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                    aria-label="Zoom in grid"
                    className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Undo</span>
                </button>

                <button
                  type="button"
                  disabled={filledCellCount === 0}
                  onClick={() => setConfirmClearOpen(true)}
                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {/* Interactive Paintable Grid Canvas */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 flex items-start justify-center">
              <div className="inline-flex flex-col items-center select-none bg-white p-4 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs">
                <div className="flex items-stretch">
                  {/* Left Row Labels (Even rows) */}
                  {showNumbers && (
                    <div
                      style={{ height: `${gridHeightPx}px` }}
                      className="w-7 flex flex-col justify-around pr-1.5 text-right font-mono-tabular text-[10px] font-semibold text-slate-400"
                    >
                      {Array.from({ length: rows }).map((_, r) => {
                        const rowNum = rows - r;
                        return (
                          <span key={`lr-${r}`} style={{ height: `${cellPx}px` }} className="flex items-center justify-end">
                            {rowNum % 2 === 0 ? rowNum : ''}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Paintable Grid Matrix */}
                  <div
                    ref={gridBodyRef}
                    onPointerDown={handleGridPointerDown}
                    onPointerMove={handleGridPointerMove}
                    onPointerUp={finishStroke}
                    onPointerCancel={finishStroke}
                    onPointerLeave={() => setHoveredCell(null)}
                    style={{
                      width: `${gridWidthPx}px`,
                      height: `${gridHeightPx}px`,
                      gridTemplateColumns: `repeat(${cols}, ${cellPx}px)`,
                      gridTemplateRows: `repeat(${rows}, ${cellPx}px)`,
                      touchAction: 'none',
                    }}
                    className="grid border-2 border-slate-700 bg-white cursor-crosshair"
                  >
                    {Array.from({ length: rows }).map((_, r) =>
                      Array.from({ length: cols }).map((__, c) => {
                        const key = cellKey(r, c);
                        const stampId = cells[key];
                        const stamp = stampId ? stampsById.get(stampId) : undefined;
                        const isMajorRight = c < cols - 1 && (cols - (c + 1)) % 5 === 0;
                        const isMajorBottom = r < rows - 1 && (rows - (r + 1)) % 5 === 0;

                        return (
                          <div
                            key={key}
                            className={`relative flex items-center justify-center overflow-hidden border-r border-b ${
                              isMajorRight ? 'border-r-slate-500' : 'border-r-slate-200'
                            } ${
                              isMajorBottom ? 'border-b-slate-500' : 'border-b-slate-200'
                            } hover:bg-sky-50/70`}
                          >
                            {stamp && (
                              <img
                                src={stamp.dataUrl}
                                alt={stamp.name}
                                referrerPolicy="no-referrer"
                                draggable={false}
                                className="w-full h-full object-contain pointer-events-none p-[1px]"
                              />
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Right Row Labels (Odd rows) */}
                  {showNumbers && (
                    <div
                      style={{ height: `${gridHeightPx}px` }}
                      className="w-7 flex flex-col justify-around pl-1.5 text-left font-mono-tabular text-[10px] font-bold text-[#0F5C6E]"
                    >
                      {Array.from({ length: rows }).map((_, r) => {
                        const rowNum = rows - r;
                        return (
                          <span key={`rr-${r}`} style={{ height: `${cellPx}px` }} className="flex items-center">
                            {rowNum % 2 === 1 ? rowNum : ''}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Bottom Column Numbers (Stitch 1 on right) */}
                {showNumbers && (
                  <div
                    style={{ width: `${gridWidthPx}px` }}
                    className="mt-1.5 flex font-mono-tabular text-[10px] font-semibold text-slate-500"
                  >
                    {Array.from({ length: cols }).map((_, c) => {
                      const colNum = cols - c;
                      const hideNum = cols > 32 && colNum % 2 === 1 && colNum !== 1 && colNum !== cols;
                      return (
                        <span
                          key={`bc-${c}`}
                          style={{ width: `${cellPx}px` }}
                          className="text-center shrink-0"
                        >
                          {hideNum ? '' : colNum}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click a cell to place an image, drag to paint multiple cells, or pick another image to overwrite.
          </p>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={isSaving || isExportingPdf}
              onClick={requestClose}
              className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={isSaving || isExportingPdf}
              onClick={() => setIsExportModalOpen(true)}
              className="min-h-[40px] px-4 inline-flex items-center gap-1.5 rounded-xl border border-[#0F5C6E]/40 bg-white dark:bg-slate-800 text-[#0F5C6E] dark:text-sky-300 hover:bg-[#0F5C6E]/8 text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" aria-hidden="true" />
              <span>Export PDF</span>
            </button>

            <button
              type="button"
              disabled={isSaving || isExportingPdf}
              onClick={handleSavePattern}
              className="min-h-[40px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>
                {isSaving
                  ? 'Saving...'
                  : isEditing
                  ? 'Save Changes'
                  : 'Save to Workspace'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Confirmations for Destructive Grid Actions */}
      <ConfirmModal
        isOpen={confirmClearOpen}
        title="Clear entire grid?"
        description={`This will remove all ${filledCellCount} placed cell images from "${title.trim() || 'Custom Grid Pattern'}".`}
        confirmLabel="Clear Grid"
        onConfirm={() => {
          setUndoStack((prev) => [...prev.slice(-39), cells]);
          setCells({});
          setHasUnsavedChanges(true);
          setConfirmClearOpen(false);
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <ConfirmModal
        isOpen={pendingShrink !== null}
        title="Resize grid and crop cells?"
        description={
          pendingShrink
            ? `Shrinking the grid to ${pendingShrink.nextCols} × ${pendingShrink.nextRows} will delete ${pendingShrink.droppedCount} placed cell${pendingShrink.droppedCount === 1 ? '' : 's'} outside the new boundary.`
            : ''
        }
        confirmLabel="Resize & Crop"
        onConfirm={() => {
          if (pendingShrink) {
            applyGridDimensions(pendingShrink.nextRows, pendingShrink.nextCols);
          }
          setPendingShrink(null);
        }}
        onCancel={() => {
          setPendingShrink(null);
          setDraftRows(rows);
          setDraftCols(cols);
        }}
      />

      <ConfirmModal
        isOpen={pendingDeleteStamp !== null}
        title={`Remove "${pendingDeleteStamp?.name}"?`}
        description={`Removing "${pendingDeleteStamp?.name}" will also clear it from any grid cells where it is currently placed.`}
        confirmLabel="Remove Image"
        onConfirm={() => {
          if (pendingDeleteStamp) {
            removeCustomStamp(pendingDeleteStamp);
          }
          setPendingDeleteStamp(null);
        }}
        onCancel={() => setPendingDeleteStamp(null)}
      />

      <ConfirmModal
        isOpen={confirmDiscardOpen}
        title="Discard unsaved grid pattern?"
        description={`You have ${filledCellCount} filled cell${filledCellCount === 1 ? '' : 's'} that haven't been saved to your workspace yet.`}
        confirmLabel="Discard Changes"
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onClose();
        }}
        onCancel={() => setConfirmDiscardOpen(false)}
      />

      {/* Export Grid Pattern as PDF */}
      <ExportPdfModal
        isOpen={isExportModalOpen}
        defaultFileName={`${(title.trim() || 'grid-pattern').replace(/\.pdf$/i, '')}-chart`}
        noteCount={0}
        pageCount={1}
        isExporting={isExportingPdf}
        onClose={() => setIsExportModalOpen(false)}
        onConfirm={handleConfirmExportPdf}
      />
    </div>
  );
};
