import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  GripHorizontal,
  GripVertical,
  Lock,
  MapPin,
  MessageSquareText,
  MoveHorizontal,
  MoveVertical,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CursorColor, CursorState, PatternNote, PatternSourceType } from '../types/pattern';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PatternCanvasProps {
  projectId: string;
  sourceType: PatternSourceType;
  mimeType: string;
  fileData: ArrayBuffer;
  currentPage: number;
  pageCount: number;
  cursor: CursorState;
  rowCount: number;
  stitchCount: number;
  notes: PatternNote[];
  activeNoteId: string | null;
  onPageCountDetected: (count: number) => void;
  onPageChange: (page: number) => void;
  onCursorChange: (patch: Partial<CursorState>) => void;
  onSelectNote: (note: PatternNote) => void;
}

const CURSOR_PALETTE: Record<
  CursorColor,
  {
    bandBg: string;
    lineBg: string;
    handleBg: string;
    handleText: string;
    ringBorder: string;
  }
> = {
  amber: {
    bandBg: 'bg-amber-400/20 dark:bg-amber-400/25',
    lineBg: 'bg-amber-600 dark:bg-amber-400',
    handleBg: 'bg-amber-600 dark:bg-amber-500',
    handleText: 'text-white dark:text-slate-950',
    ringBorder: 'border-amber-600 dark:border-amber-400',
  },
  sky: {
    bandBg: 'bg-sky-400/20 dark:bg-sky-400/25',
    lineBg: 'bg-sky-600 dark:bg-sky-400',
    handleBg: 'bg-sky-600 dark:bg-sky-500',
    handleText: 'text-white dark:text-slate-950',
    ringBorder: 'border-sky-600 dark:border-sky-400',
  },
  teal: {
    bandBg: 'bg-teal-500/20 dark:bg-teal-400/25',
    lineBg: 'bg-[#0F5C6E] dark:bg-teal-400',
    handleBg: 'bg-[#0F5C6E] dark:bg-teal-500',
    handleText: 'text-white dark:text-slate-950',
    ringBorder: 'border-[#0F5C6E] dark:border-teal-400',
  },
  rose: {
    bandBg: 'bg-rose-400/20 dark:bg-rose-400/25',
    lineBg: 'bg-rose-600 dark:bg-rose-400',
    handleBg: 'bg-rose-600 dark:bg-rose-500',
    handleText: 'text-white dark:text-slate-950',
    ringBorder: 'border-rose-600 dark:border-rose-400',
  },
};

export const PatternCanvas: React.FC<PatternCanvasProps> = ({
  projectId,
  sourceType,
  mimeType,
  fileData,
  currentPage,
  pageCount,
  cursor,
  rowCount,
  stitchCount,
  notes,
  activeNoteId,
  onPageCountDetected,
  onPageChange,
  onCursorChange,
  onSelectNote,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [zoom, setZoom] = useState(1);
  const [tapToPlace, setTapToPlace] = useState(false);
  const [showNoteMarkers, setShowNoteMarkers] = useState(true);
  const [hoveredNoteId, setHoveredNoteId] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState(720);
  const [pdfAspectRatio, setPdfAspectRatio] = useState<number>(8.5 / 11);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draggingAxis, setDraggingAxis] = useState<'x' | 'y' | 'xy' | null>(null);

  // Measure available width so PDF/image fits cleanly on both 375px mobile and 1440px desktop
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const update = () => {
      const padding = window.innerWidth < 640 ? 24 : 48;
      setContainerWidth(Math.max(280, el.clientWidth - padding));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load Image URL when sourceType === 'image'
  useEffect(() => {
    if (sourceType !== 'image') {
      setImageUrl(null);
      return;
    }
    setLoadError(null);
    const blob = new Blob([fileData], { type: mimeType || 'image/png' });
    const url = URL.createObjectURL(blob);
    setImageUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [projectId, sourceType, mimeType, fileData]);

  // Load PDF document when sourceType === 'pdf'
  useEffect(() => {
    if (sourceType !== 'pdf') {
      if (pdfDocRef.current) {
        pdfDocRef.current.cleanup().catch(() => {});
        pdfDocRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setIsLoadingDoc(true);
    setLoadError(null);

    const loadingTask = pdfjsLib.getDocument({ data: fileData.slice(0) });
    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          doc.cleanup().catch(() => {});
          return;
        }
        pdfDocRef.current = doc;
        onPageCountDetected(doc.numPages);
        setIsLoadingDoc(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to read PDF document.');
          setIsLoadingDoc(false);
        }
      });

    return () => {
      cancelled = true;
      loadingTask.destroy().catch(() => {});
    };
  }, [projectId, sourceType, fileData, onPageCountDetected]);

  // Render active PDF page at sharp HiDPI resolution
  const renderPdfPage = useCallback(async () => {
    if (sourceType !== 'pdf' || !pdfDocRef.current || !canvasRef.current) return;
    const doc = pdfDocRef.current;
    const clampedPage = Math.max(1, Math.min(doc.numPages, currentPage));

    try {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
      const page = await doc.getPage(clampedPage);
      const baseViewport = page.getViewport({ scale: 1 });
      setPdfAspectRatio(baseViewport.width / baseViewport.height);

      const displayWidth = Math.min(1100, containerWidth) * zoom;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const scale = (displayWidth / baseViewport.width) * dpr;
      const viewport = page.getViewport({ scale });

      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(displayWidth)}px`;
      canvas.style.height = `${Math.floor(displayWidth / (baseViewport.width / baseViewport.height))}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const task = page.render({ canvasContext: ctx, viewport, canvas });
      renderTaskRef.current = task;
      await task.promise;
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'RenderingCancelledException') {
        return;
      }
    }
  }, [sourceType, currentPage, containerWidth, zoom, isLoadingDoc]);

  useEffect(() => {
    if (sourceType === 'pdf' && !isLoadingDoc) {
      renderPdfPage();
    }
  }, [sourceType, isLoadingDoc, renderPdfPage]);

  const updateCursorFromClientPoint = useCallback(
    (clientX: number, clientY: number, axis: 'x' | 'y' | 'xy') => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const nextX = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      const nextY = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));

      if (axis === 'x') {
        onCursorChange({ xPercent: Number(nextX.toFixed(2)) });
      } else if (axis === 'y') {
        onCursorChange({ yPercent: Number(nextY.toFixed(2)) });
      } else {
        const patch: Partial<CursorState> = {};
        if (cursor.showHorizontal) patch.yPercent = Number(nextY.toFixed(2));
        if (cursor.showVertical) patch.xPercent = Number(nextX.toFixed(2));
        onCursorChange(patch);
      }
    },
    [cursor.showHorizontal, cursor.showVertical, onCursorChange]
  );

  const handleStartDrag = (axis: 'x' | 'y' | 'xy') => (e: React.PointerEvent<HTMLElement>) => {
    if (cursor.locked) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingAxis(axis);
  };

  const handleDragMove = (axis: 'x' | 'y' | 'xy') => (e: React.PointerEvent<HTMLElement>) => {
    if (draggingAxis !== axis || cursor.locked) return;
    e.stopPropagation();
    updateCursorFromClientPoint(e.clientX, e.clientY, axis);
  };

  const handleEndDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (draggingAxis) {
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setDraggingAxis(null);
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (cursor.locked || !tapToPlace) return;
    updateCursorFromClientPoint(e.clientX, e.clientY, 'xy');
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (cursor.locked) return;
    updateCursorFromClientPoint(e.clientX, e.clientY, 'xy');
  };

  const palette = CURSOR_PALETTE[cursor.color] || CURSOR_PALETTE.amber;
  const pageNotes = notes
    .filter((n) => n.pageNumber === currentPage)
    .sort((a, b) => a.yPercent - b.yPercent);
  const displayWidth = Math.min(1100, containerWidth) * zoom;

  return (
    <div className="flex flex-col h-full min-h-0 bg-slate-100/80 dark:bg-slate-950">
      {/* Pattern Canvas Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {/* Left: Zoom & Page Navigation */}
        <div className="flex items-center gap-1.5">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-2 min-h-[36px] text-xs font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 rounded-md cursor-pointer whitespace-nowrap"
              title="Reset zoom to fit width"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          {sourceType === 'pdf' && pageCount > 1 && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-0.5 ml-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => onPageChange(Math.max(1, currentPage - 1))}
                aria-label="Previous page"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-mono-tabular font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                {currentPage} / {pageCount}
              </span>
              <button
                type="button"
                disabled={currentPage >= pageCount}
                onClick={() => onPageChange(Math.min(pageCount, currentPage + 1))}
                aria-label="Next page"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Cursor Visibility, Tap-to-Place & Lock */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => onCursorChange({ showHorizontal: !cursor.showHorizontal })}
            aria-pressed={cursor.showHorizontal}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              cursor.showHorizontal
                ? 'border-[#0F5C6E]/30 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400'
            }`}
            title="Toggle horizontal row cursor"
          >
            <MoveHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Row Line</span>
          </button>

          <button
            type="button"
            onClick={() => onCursorChange({ showVertical: !cursor.showVertical })}
            aria-pressed={cursor.showVertical}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              cursor.showVertical
                ? 'border-[#0F5C6E]/30 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400'
            }`}
            title="Toggle vertical stitch cursor"
          >
            <MoveVertical className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Stitch Line</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNoteMarkers((v) => !v)}
            aria-pressed={showNoteMarkers}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              showNoteMarkers
                ? 'border-amber-500/35 bg-amber-50 text-amber-800 dark:border-amber-400/35 dark:bg-amber-950/50 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400'
            }`}
            title="Show or hide note markers on the pattern"
          >
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Markers</span>
          </button>

          <button
            type="button"
            onClick={() => setTapToPlace((v) => !v)}
            aria-pressed={tapToPlace}
            disabled={cursor.locked}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
              tapToPlace && !cursor.locked
                ? 'border-amber-500/40 bg-amber-50 text-amber-800 dark:border-amber-400/40 dark:bg-amber-950/60 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
            title="Tap anywhere on pattern to snap cursors (or double-tap anytime)"
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Tap to Place</span>
          </button>

          <button
            type="button"
            onClick={() => onCursorChange({ locked: !cursor.locked })}
            aria-pressed={cursor.locked}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              cursor.locked
                ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
            title={cursor.locked ? 'Unlock cursors to drag' : 'Lock cursors to prevent accidental bumps'}
          >
            {cursor.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            <span>{cursor.locked ? 'Locked' : 'Lock'}</span>
          </button>

          <span
            className="pl-1.5 text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500 whitespace-nowrap select-none"
            title={__APP_BUILD_TIME__ ? `Built ${__APP_BUILD_TIME__}` : undefined}
          >
            b{__APP_BUILD__}
          </span>
        </div>
      </div>

      {/* Pattern Scroll Viewport */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-auto p-3 sm:p-6 flex justify-center items-start"
      >
        {loadError ? (
          <div className="max-w-md w-full my-12 rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-6 text-center">
            <p className="text-sm font-semibold text-red-700 dark:text-red-400">Could not open pattern file</p>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">{loadError}</p>
          </div>
        ) : (
          <div
            ref={stageRef}
            onClick={handleStageClick}
            onDoubleClick={handleStageDoubleClick}
            style={{ width: `${Math.floor(displayWidth)}px` }}
            className={`relative shrink-0 bg-white shadow-sm border border-slate-200 dark:border-slate-700 select-none ${
              tapToPlace && !cursor.locked ? 'cursor-crosshair' : ''
            }`}
          >
            {sourceType === 'pdf' ? (
              <div
                style={{
                  width: `${Math.floor(displayWidth)}px`,
                  minHeight: `${Math.floor(displayWidth / pdfAspectRatio)}px`,
                }}
                className="relative"
              >
                <canvas ref={canvasRef} className="block w-full h-auto" />
                {isLoadingDoc && (
                  <div className="absolute inset-0 flex items-center justify-center bg-slate-50/90 text-xs font-medium text-slate-600">
                    Rendering PDF pattern...
                  </div>
                )}
              </div>
            ) : imageUrl ? (
              <img
                src={imageUrl}
                alt="Knitting pattern document"
                referrerPolicy="no-referrer"
                draggable={false}
                className="block w-full h-auto pointer-events-none"
              />
            ) : null}

            {/* On-Pattern Coordinate Markers & Right-Edge Margin Pins */}
            {showNoteMarkers &&
              pageNotes.map((note, idx) => {
                const isSelected = note.id === activeNoteId;
                const isHovered = note.id === hoveredNoteId;
                const coordX = Math.max(2, Math.min(98, note.xPercent ?? 50));
                const coordY = Math.max(2, Math.min(98, note.yPercent));

                return (
                  <React.Fragment key={note.id}>
                    {/* Dashed leader connecting exact coordinate marker to right-edge margin pin when focused */}
                    {(isSelected || isHovered) && (
                      <div
                        aria-hidden="true"
                        style={{
                          top: `${coordY}%`,
                          left: `${coordX}%`,
                          width: `${100 - coordX}%`,
                        }}
                        className="absolute h-0 -translate-y-1/2 border-t border-dashed border-[#0F5C6E]/60 dark:border-sky-400/60 z-15 pointer-events-none"
                      />
                    )}

                    {/* Exact Coordinate Marker on the Pattern */}
                    <div
                      style={{ left: `${coordX}%`, top: `${coordY}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-30"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoveredNoteId(null);
                          onSelectNote(note);
                        }}
                        onMouseEnter={() => setHoveredNoteId(note.id)}
                        onMouseLeave={() => setHoveredNoteId((prev) => (prev === note.id ? null : prev))}
                        onFocus={() => setHoveredNoteId(note.id)}
                        onBlur={() => setHoveredNoteId((prev) => (prev === note.id ? null : prev))}
                        aria-label={`Focus note ${idx + 1}${note.rowNumber !== null ? ` at Row ${note.rowNumber}` : ''}: ${note.text}`}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer group focus:outline-none"
                      >
                        <span
                          className={`relative w-7 h-7 rounded-full border-2 border-white dark:border-slate-900 shadow-md flex items-center justify-center transition-transform duration-150 ${
                            isSelected
                              ? 'bg-[#0F5C6E] text-white scale-110 ring-4 ring-[#0F5C6E]/25 dark:bg-sky-400 dark:text-slate-950 dark:ring-sky-400/25'
                              : isHovered
                              ? 'bg-amber-600 text-white scale-110'
                              : 'bg-amber-500 text-white group-hover:scale-105'
                          }`}
                        >
                          <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-mono-tabular text-[9px] font-bold leading-none flex items-center justify-center border border-white dark:border-slate-900">
                            {idx + 1}
                          </span>
                        </span>
                      </button>

                      {/* Hover / Focus Note Preview Popover */}
                      {isHovered && (
                        <div
                          role="tooltip"
                          className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-1 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 shadow-lg z-40 text-left"
                        >
                          <p className="text-[11px] font-mono-tabular font-semibold text-[#0F5C6E] dark:text-sky-400">
                            #{idx + 1}
                            {note.rowNumber !== null ? ` · Row ${note.rowNumber}` : ''}
                            {note.stitchNumber !== null ? ` · St ${note.stitchNumber}` : ''}
                          </p>
                          <p className="mt-1 text-xs text-slate-700 dark:text-slate-200 line-clamp-2 leading-snug">
                            {note.text}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Right-Edge Margin Anchor Pin */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setHoveredNoteId(null);
                        onSelectNote(note);
                      }}
                      onMouseEnter={() => setHoveredNoteId(note.id)}
                      onMouseLeave={() => setHoveredNoteId((prev) => (prev === note.id ? null : prev))}
                      style={{ top: `${coordY}%` }}
                      title={note.text}
                      aria-label={`Jump to margin note ${idx + 1}: ${note.text.slice(0, 40)}`}
                      className={`absolute right-0 translate-x-1/2 -translate-y-1/2 z-30 min-w-[28px] h-7 px-1.5 rounded-md font-mono-tabular text-[11px] font-bold shadow-sm border transition-transform cursor-pointer flex items-center justify-center ${
                        isSelected || isHovered
                          ? 'bg-[#0F5C6E] text-white border-white scale-110 dark:bg-sky-400 dark:text-slate-950'
                          : 'bg-white text-slate-800 border-slate-300 hover:border-[#0F5C6E] dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600'
                      }`}
                    >
                      {note.rowNumber !== null ? `R${note.rowNumber}` : `#${idx + 1}`}
                    </button>
                  </React.Fragment>
                );
              })}

            {/* Horizontal Row Cursor */}
            {cursor.showHorizontal && (
              <div
                style={{
                  top: `${cursor.yPercent}%`,
                  height: `${Math.max(1.2, cursor.bandHeightPercent)}%`,
                }}
                className={`absolute left-0 right-0 -translate-y-1/2 z-10 pointer-events-none ${palette.bandBg}`}
              >
                <div className={`absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[2px] ${palette.lineBg} opacity-90`} />

                {/* Left Drag Handle (44px+ touch target) */}
                {!cursor.locked && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('y')}
                    onPointerMove={handleDragMove('y')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    aria-label="Drag horizontal row cursor"
                    style={{ touchAction: 'none' }}
                    className={`pointer-events-auto absolute left-0 top-1/2 -translate-y-1/2 -translate-x-2 min-w-[44px] min-h-[44px] flex items-center justify-center cursor-ns-resize group focus-visible:outline-2 focus-visible:outline-offset-2`}
                  >
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-r-lg shadow-md font-mono-tabular text-[11px] font-bold ${palette.handleBg} ${palette.handleText}`}
                    >
                      <GripHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>R{rowCount}</span>
                    </span>
                  </button>
                )}

                {/* Right Edge Secondary Drag Grip */}
                {!cursor.locked && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('y')}
                    onPointerMove={handleDragMove('y')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    aria-label="Drag horizontal row cursor from right edge"
                    style={{ touchAction: 'none' }}
                    className="pointer-events-auto absolute right-3 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-end cursor-ns-resize"
                  >
                    <span className={`w-6 h-5 rounded flex items-center justify-center shadow-sm opacity-85 ${palette.handleBg} ${palette.handleText}`}>
                      <GripHorizontal className="w-3.5 h-3.5" />
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Vertical Stitch Cursor */}
            {cursor.showVertical && (
              <div
                style={{ left: `${cursor.xPercent}%` }}
                className="absolute top-0 bottom-0 w-4 -translate-x-1/2 z-10 pointer-events-none"
              >
                <div className={`absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] ${palette.lineBg} opacity-85`} />

                {/* Top Drag Handle (44px+ touch target) */}
                {!cursor.locked && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('x')}
                    onPointerMove={handleDragMove('x')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    aria-label="Drag vertical stitch cursor"
                    style={{ touchAction: 'none' }}
                    className="pointer-events-auto absolute top-0 left-1/2 -translate-x-1/2 -translate-y-2 min-w-[44px] min-h-[44px] flex items-start justify-center cursor-ew-resize"
                  >
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-b-lg shadow-md font-mono-tabular text-[11px] font-bold ${palette.handleBg} ${palette.handleText}`}
                    >
                      <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>S{stitchCount}</span>
                    </span>
                  </button>
                )}

                {/* Bottom Secondary Drag Handle */}
                {!cursor.locked && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('x')}
                    onPointerMove={handleDragMove('x')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    aria-label="Drag vertical stitch cursor from bottom edge"
                    style={{ touchAction: 'none' }}
                    className="pointer-events-auto absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-2 min-w-[44px] min-h-[44px] flex items-end justify-center cursor-ew-resize"
                  >
                    <span
                      className={`w-6 h-5 rounded-t-md flex items-center justify-center shadow-sm opacity-85 ${palette.handleBg} ${palette.handleText}`}
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Crosshair Intersection Reticle (Draggable in X & Y simultaneously) */}
            {cursor.showHorizontal && cursor.showVertical && (
              <button
                type="button"
                disabled={cursor.locked}
                onPointerDown={handleStartDrag('xy')}
                onPointerMove={handleDragMove('xy')}
                onPointerUp={handleEndDrag}
                onPointerCancel={handleEndDrag}
                aria-label="Drag crosshair intersection"
                style={{
                  left: `${cursor.xPercent}%`,
                  top: `${cursor.yPercent}%`,
                  touchAction: 'none',
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 min-w-[44px] min-h-[44px] flex items-center justify-center ${
                  cursor.locked ? 'pointer-events-none' : 'cursor-move'
                }`}
              >
                <span className={`w-5 h-5 rounded-full border-2 bg-white/30 dark:bg-slate-900/30 shadow-sm ${palette.ringBorder}`} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
