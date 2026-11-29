import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  Crosshair,
  Grid,
  GripHorizontal,
  GripVertical,
  ImagePlus,
  Lock,
  MapPin,
  MessageSquareText,
  MoveHorizontal,
  MoveVertical,
  Pencil,
  Scissors,
  Unlock,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import {
  CursorColor,
  CursorState,
  PatternNote,
  PatternSourceType,
} from '../types/pattern';
import { cropCanvasToCanvas, cropImageBufferToBlobUrl, isCropActive } from '../utils/thumbnail';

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
  isCalibratingBox: boolean;
  canEditGrid?: boolean;
  canSaveThumbnail?: boolean;
  onEditGrid?: () => void;
  onOpenCropModal?: (mode: 'display' | 'thumbnail' | 'capture') => void;
  onCalibratingBoxChange: (active: boolean) => void;
  onPageCountDetected: (count: number) => void;
  onPageChange: (page: number) => void;
  onCursorChange: (patch: Partial<CursorState>) => void;
  onSelectNote: (note: PatternNote) => void;
}

const CURSOR_PALETTE: Record<
  CursorColor,
  {
    bandBg: string;
    bandBorder: string;
    lineBg: string;
    handleBg: string;
    handleText: string;
    ringBorder: string;
  }
> = {
  amber: {
    bandBg: 'bg-amber-400/20 dark:bg-amber-400/25',
    bandBorder: 'border-amber-600/60 dark:border-amber-400/60',
    lineBg: 'bg-amber-600 dark:bg-amber-400',
    handleBg: 'bg-amber-600 dark:bg-amber-500',
    handleText: 'text-white dark:text-slate-950',
    ringBorder: 'border-amber-600 dark:border-amber-400',
  },
  sky: {
    bandBg: 'bg-sky-400/20 dark:bg-sky-400/25',
    bandBorder: 'border-sky-600/60 dark:border-sky-400/60',
    lineBg: 'bg-sky-600 dark:bg-sky-400',
    handleBg: 'bg-sky-600 dark:bg-sky-500',
    handleText: 'text-white dark:text-slate-950',
    ringBorder: 'border-sky-600 dark:border-sky-400',
  },
  teal: {
    bandBg: 'bg-teal-500/20 dark:bg-teal-400/25',
    bandBorder: 'border-[#0F5C6E]/60 dark:border-teal-400/60',
    lineBg: 'bg-[#0F5C6E] dark:bg-teal-400',
    handleBg: 'bg-[#0F5C6E] dark:bg-teal-500',
    handleText: 'text-white dark:text-slate-950',
    ringBorder: 'border-[#0F5C6E] dark:border-teal-400',
  },
  rose: {
    bandBg: 'bg-rose-400/20 dark:bg-rose-400/25',
    bandBorder: 'border-rose-600/60 dark:border-rose-400/60',
    lineBg: 'bg-rose-600 dark:bg-rose-400',
    handleBg: 'bg-rose-600 dark:bg-rose-500',
    handleText: 'text-white dark:text-slate-950',
    ringBorder: 'border-rose-600 dark:border-rose-400',
  },
};

interface BoxDraft {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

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
  isCalibratingBox,
  canEditGrid = false,
  canSaveThumbnail = false,
  onEditGrid,
  onOpenCropModal,
  onCalibratingBoxChange,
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

  // Box Calibration State
  const [boxDraft, setBoxDraft] = useState<BoxDraft | null>(null);
  const [isDrawingBox, setIsDrawingBox] = useState(false);
  const [calibRows, setCalibRows] = useState<number>(10);
  const [calibCols, setCalibCols] = useState<number>(10);
  const [syncBandToCalib, setSyncBandToCalib] = useState(true);

  // Clear temporary box draft whenever calibration mode closes or project switches
  useEffect(() => {
    if (!isCalibratingBox) {
      setBoxDraft(null);
      setIsDrawingBox(false);
    }
  }, [isCalibratingBox, projectId]);

  // Measure available width so PDF/image fits cleanly on narrow desktop and wide desktop
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const update = () => {
      const padding = window.innerWidth < 640 ? 24 : 48;
      setContainerWidth(Math.max(180, el.clientWidth - padding));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Active crop/rotation for either uploaded image OR current PDF page
  const activeDisplayCrop = useMemo(() => {
    if (sourceType === 'pdf') {
      return cursor.pageCrops?.[String(currentPage)] ?? null;
    }
    return cursor.imageCrop ?? null;
  }, [sourceType, cursor.pageCrops, cursor.imageCrop, currentPage]);

  const cropX = activeDisplayCrop?.xPercent ?? 0;
  const cropY = activeDisplayCrop?.yPercent ?? 0;
  const cropW = activeDisplayCrop?.widthPercent ?? 100;
  const cropH = activeDisplayCrop?.heightPercent ?? 100;
  const cropRotDeg = activeDisplayCrop?.rotationDeg ?? 0;
  const hasActiveCrop = isCropActive(activeDisplayCrop);

  useEffect(() => {
    if (sourceType !== 'image') {
      setImageUrl(null);
      return;
    }
    setLoadError(null);
    let cancelled = false;
    let activeObjectUrl: string | null = null;

    if (hasActiveCrop) {
      cropImageBufferToBlobUrl(fileData, mimeType, {
        xPercent: cropX,
        yPercent: cropY,
        widthPercent: cropW,
        heightPercent: cropH,
        rotationDeg: cropRotDeg,
      })
        .then(({ url }) => {
          if (cancelled) {
            URL.revokeObjectURL(url);
            return;
          }
          activeObjectUrl = url;
          setImageUrl(url);
        })
        .catch(() => {
          if (cancelled) return;
          const fallbackBlob = new Blob([fileData], { type: mimeType || 'image/png' });
          activeObjectUrl = URL.createObjectURL(fallbackBlob);
          setImageUrl(activeObjectUrl);
        });
    } else {
      const blob = new Blob([fileData], { type: mimeType || 'image/png' });
      activeObjectUrl = URL.createObjectURL(blob);
      setImageUrl(activeObjectUrl);
    }

    return () => {
      cancelled = true;
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [projectId, sourceType, mimeType, fileData, hasActiveCrop, cropX, cropY, cropW, cropH, cropRotDeg]);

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

  // Render active PDF page at sharp HiDPI resolution (applying per-page crop & straighten if configured)
  const renderPdfPage = useCallback(async () => {
    if (sourceType !== 'pdf' || !pdfDocRef.current || !canvasRef.current) return;
    const doc = pdfDocRef.current;
    const clampedPage = Math.max(1, Math.min(doc.numPages, currentPage));
    const pageCrop = cursor.pageCrops?.[String(clampedPage)] ?? null;
    const pageCropped = isCropActive(pageCrop) && pageCrop !== null;

    try {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
      const page = await doc.getPage(clampedPage);
      const baseViewport = page.getViewport({ scale: 1 });
      const displayWidth = Math.min(1100, containerWidth) * zoom;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

      const canvas = canvasRef.current;
      if (!canvas) return;

      if (!pageCropped) {
        setPdfAspectRatio(baseViewport.width / baseViewport.height);
        const scale = (displayWidth / baseViewport.width) * dpr;
        const viewport = page.getViewport({ scale });

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(displayWidth)}px`;
        canvas.style.height = `${Math.floor(displayWidth / (baseViewport.width / baseViewport.height))}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const task = page.render({ canvasContext: ctx, viewport, canvas });
        renderTaskRef.current = task;
        await task.promise;
      } else {
        // Render offscreen with extra resolution so cropped PDF regions remain crisp
        const minFrac = Math.max(0.18, Math.min(pageCrop.widthPercent, pageCrop.heightPercent) / 100);
        const cropBoost = Math.min(2.5, 1 / minFrac);
        const desiredScale = (displayWidth / baseViewport.width) * dpr * cropBoost;
        const maxScale = 3200 / Math.max(1, baseViewport.width, baseViewport.height);
        const scale = Math.max(0.5, Math.min(desiredScale, maxScale));
        const viewport = page.getViewport({ scale });

        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = Math.max(1, Math.floor(viewport.width));
        tempCanvas.height = Math.max(1, Math.floor(viewport.height));

        const task = page.render({ canvas: tempCanvas, viewport, background: '#FFFFFF' });
        renderTaskRef.current = task;
        await task.promise;
        if (!canvasRef.current) return;

        const { width: outW, height: outH } = cropCanvasToCanvas(tempCanvas, pageCrop, canvasRef.current, 3200);
        const aspect = outW / Math.max(1, outH);
        setPdfAspectRatio(aspect);
        canvasRef.current.style.width = `${Math.floor(displayWidth)}px`;
        canvasRef.current.style.height = `${Math.floor(displayWidth / aspect)}px`;
      }
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'RenderingCancelledException') {
        return;
      }
    }
  }, [sourceType, currentPage, containerWidth, zoom, isLoadingDoc, cursor.pageCrops]);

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
    if (cursor.locked || isCalibratingBox) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingAxis(axis);
  };

  const handleDragMove = (axis: 'x' | 'y' | 'xy') => (e: React.PointerEvent<HTMLElement>) => {
    if (draggingAxis !== axis || cursor.locked || isCalibratingBox) return;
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
    if (cursor.locked || !tapToPlace || isCalibratingBox) return;
    updateCursorFromClientPoint(e.clientX, e.clientY, 'xy');
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (cursor.locked || isCalibratingBox) return;
    updateCursorFromClientPoint(e.clientX, e.clientY, 'xy');
  };

  // Grid Box Calibration Handlers
  const getStagePercentCoords = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100)),
    };
  };

  const handleBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isCalibratingBox) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getStagePercentCoords(e.clientX, e.clientY);
    setBoxDraft({ startX: pt.x, startY: pt.y, endX: pt.x, endY: pt.y });
    setIsDrawingBox(true);
  };

  const handleBoxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isCalibratingBox || !isDrawingBox) return;
    e.stopPropagation();
    const pt = getStagePercentCoords(e.clientX, e.clientY);
    setBoxDraft((prev) => (prev ? { ...prev, endX: pt.x, endY: pt.y } : null));
  };

  const handleBoxPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDrawingBox) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setIsDrawingBox(false);
    setBoxDraft((prev) => {
      if (!prev) return null;
      const w = Math.abs(prev.endX - prev.startX);
      const h = Math.abs(prev.endY - prev.startY);
      return w >= 1 && h >= 1 ? prev : null;
    });
  };

  const normalizedBox = useMemo(() => {
    if (!boxDraft) return null;
    const left = Math.min(boxDraft.startX, boxDraft.endX);
    const top = Math.min(boxDraft.startY, boxDraft.endY);
    const width = Math.abs(boxDraft.endX - boxDraft.startX);
    const height = Math.abs(boxDraft.endY - boxDraft.startY);
    if (width < 1 || height < 1) return null;
    return { left, top, width, height };
  }, [boxDraft]);

  const calculatedStepY =
    normalizedBox && calibRows > 0
      ? Math.max(0.1, Math.min(50, Number((normalizedBox.height / calibRows).toFixed(2))))
      : null;
  const calculatedStepX =
    normalizedBox && calibCols > 0
      ? Math.max(0.1, Math.min(50, Number((normalizedBox.width / calibCols).toFixed(2))))
      : null;

  const handleApplyCalibration = () => {
    if (!normalizedBox || calculatedStepY === null || calculatedStepX === null) return;
    const patch: Partial<CursorState> = {
      stepYPercent: calculatedStepY,
      stepXPercent: calculatedStepX,
    };
    if (syncBandToCalib) {
      patch.bandHeightPercent = Math.max(0.2, Math.min(25, calculatedStepY));
      patch.bandWidthPercent = Math.max(0.2, Math.min(25, calculatedStepX));
    }
    onCursorChange(patch);
    onCalibratingBoxChange(false);
  };

  const palette = CURSOR_PALETTE[cursor.color] || CURSOR_PALETTE.amber;
  const pageNotes = notes
    .filter((n) => n.pageNumber === currentPage)
    .sort((a, b) => a.yPercent - b.yPercent);

  const displayWidth = Math.min(1100, containerWidth) * zoom;

  const bandWidthPercent = Math.max(0.4, cursor.bandWidthPercent ?? 2.4);

  return (
    <div className="flex flex-col h-full min-h-0 bg-slate-100/80 dark:bg-slate-950">
      {/* Pattern Canvas Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {/* Left: Zoom & Page Navigation */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-2 min-h-[34px] text-xs font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 rounded-md cursor-pointer whitespace-nowrap"
              title="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          {sourceType === 'pdf' && pageCount > 1 && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-0.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => onPageChange(Math.max(1, currentPage - 1))}
                aria-label="Previous page"
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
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
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

        </div>

        {/* Right: Cursor Visibility, Grid Calibration, Tap-to-Place & Lock */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => onCursorChange({ showHorizontal: !cursor.showHorizontal })}
            aria-pressed={cursor.showHorizontal}
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
            disabled={Boolean(cursor.tuningLocked)}
            onClick={() => onCalibratingBoxChange(!isCalibratingBox)}
            aria-pressed={isCalibratingBox}
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
              isCalibratingBox
                ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
            title={
              cursor.tuningLocked
                ? 'Unlock calibration in Tune panel first'
                : 'Draw a box on the pattern grid to calibrate row & stitch spacing'
            }
          >
            <Grid className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Calibrate Grid</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNoteMarkers((v) => !v)}
            aria-pressed={showNoteMarkers}
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
            disabled={cursor.locked || isCalibratingBox}
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
              tapToPlace && !cursor.locked && !isCalibratingBox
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
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              cursor.locked
                ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
            title={cursor.locked ? 'Unlock cursors to drag' : 'Lock cursors to prevent accidental bumps'}
          >
            {cursor.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            <span>{cursor.locked ? 'Locked' : 'Lock'}</span>
          </button>

          {onOpenCropModal && (
            <>
              <button
                type="button"
                onClick={() => onOpenCropModal('display')}
                aria-pressed={hasActiveCrop}
                title={
                  sourceType === 'pdf'
                    ? hasActiveCrop
                      ? `Adjust or reset crop & angle for PDF page ${currentPage}`
                      : `Crop borders or straighten PDF page ${currentPage}`
                    : hasActiveCrop
                    ? 'Adjust or reset cropped image borders'
                    : 'Crop out image borders or straighten image'
                }
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  hasActiveCrop
                    ? 'border-[#0F5C6E]/35 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/35 dark:bg-sky-400/15 dark:text-sky-300 font-semibold'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{hasActiveCrop ? 'Cropped' : 'Crop'}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenCropModal('capture')}
                title={
                  sourceType === 'pdf'
                    ? `Capture a portion of PDF page ${currentPage} as a new pattern entry`
                    : 'Capture a portion of this image as a new pattern entry'
                }
                className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Capture</span>
              </button>

              {canSaveThumbnail && (
                <button
                  type="button"
                  onClick={() => onOpenCropModal('thumbnail')}
                  title={
                    sourceType === 'pdf'
                      ? 'Select a square thumbnail from any page of this PDF'
                      : 'Select a square portion of this image as the pattern thumbnail'
                  }
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Thumb</span>
                </button>
              )}
            </>
          )}

          {canEditGrid && onEditGrid && (
            <button
              type="button"
              onClick={onEditGrid}
              title="Reopen and edit this custom grid pattern"
              className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border border-[#0F5C6E]/35 bg-white dark:bg-slate-800 text-[#0F5C6E] dark:text-sky-300 hover:bg-[#0F5C6E]/8 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit Grid</span>
            </button>
          )}

          <span
            className="pl-1 text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500 whitespace-nowrap select-none"
            title={__APP_BUILD_TIME__ ? `Built ${__APP_BUILD_TIME__}` : undefined}
          >
            b{__APP_BUILD__}
          </span>
        </div>
      </div>

      {/* Grid Box Calibration Bar */}
      {isCalibratingBox && (
        <div className="px-3 sm:px-4 py-2.5 border-b border-[#0F5C6E]/30 bg-[#0F5C6E]/8 dark:bg-sky-950/40 flex flex-wrap items-center justify-between gap-3">
          {!normalizedBox ? (
            <p className="text-xs font-medium text-slate-800 dark:text-slate-100">
              Drag a box over the stitch chart table defining known rows and columns.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="calib-rows-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Rows
                </label>
                <input
                  id="calib-rows-input"
                  type="number"
                  min={1}
                  max={500}
                  value={calibRows}
                  onChange={(e) => setCalibRows(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-16 h-8 px-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="calib-cols-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Columns
                </label>
                <input
                  id="calib-cols-input"
                  type="number"
                  min={1}
                  max={500}
                  value={calibCols}
                  onChange={(e) => setCalibCols(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-16 h-8 px-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <span className="text-xs font-mono-tabular font-semibold text-[#0F5C6E] dark:text-sky-300">
                Row: {calculatedStepY?.toFixed(2)}% · Stitch: {calculatedStepX?.toFixed(2)}%
              </span>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncBandToCalib}
                  onChange={(e) => setSyncBandToCalib(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#0F5C6E]"
                />
                <span>Match band size</span>
              </label>
            </div>
          )}

          <div className="flex items-center gap-2">
            {normalizedBox && (
              <>
                <button
                  type="button"
                  onClick={() => setBoxDraft(null)}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Redraw
                </button>
                <button
                  type="button"
                  onClick={handleApplyCalibration}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Apply Spacing</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onCalibratingBoxChange(false)}
              aria-label="Cancel grid box calibration"
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}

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
              tapToPlace && !cursor.locked && !isCalibratingBox ? 'cursor-crosshair' : ''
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

            {/* Grid Box Calibration Drawing Layer */}
            {isCalibratingBox && (
              <div
                onPointerDown={handleBoxPointerDown}
                onPointerMove={handleBoxPointerMove}
                onPointerUp={handleBoxPointerUp}
                onPointerCancel={handleBoxPointerUp}
                style={{ touchAction: 'none' }}
                className="absolute inset-0 z-35 cursor-crosshair bg-slate-950/10"
              >
                {normalizedBox && (
                  <div
                    style={{
                      left: `${normalizedBox.left}%`,
                      top: `${normalizedBox.top}%`,
                      width: `${normalizedBox.width}%`,
                      height: `${normalizedBox.height}%`,
                    }}
                    className="absolute border-2 border-[#0F5C6E] bg-[#0F5C6E]/10 pointer-events-none"
                  >
                    {/* Live grid subdivision preview lines */}
                    {Array.from({ length: Math.min(80, Math.max(0, calibRows - 1)) }).map((_, i) => (
                      <div
                        key={`h-${i}`}
                        style={{ top: `${((i + 1) / calibRows) * 100}%` }}
                        className="absolute left-0 right-0 border-t border-dashed border-[#0F5C6E]/55"
                      />
                    ))}
                    {Array.from({ length: Math.min(80, Math.max(0, calibCols - 1)) }).map((_, i) => (
                      <div
                        key={`v-${i}`}
                        style={{ left: `${((i + 1) / calibCols) * 100}%` }}
                        className="absolute top-0 bottom-0 border-l border-dashed border-[#0F5C6E]/55"
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* On-Pattern Coordinate Markers & Right-Edge Margin Pins */}
            {showNoteMarkers &&
              pageNotes.map((note, idx) => {
                const isSelected = note.id === activeNoteId;
                const isHovered = note.id === hoveredNoteId;
                const coordX = Math.max(2, Math.min(98, note.xPercent ?? 50));
                const coordY = Math.max(2, Math.min(98, note.yPercent));

                return (
                  <React.Fragment key={note.id}>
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

            {/* Horizontal Row Cursor (with matching borders — draggable anywhere along the line) */}
            {cursor.showHorizontal && (
              <div
                style={{
                  top: `${cursor.yPercent}%`,
                  height: `${Math.max(0.4, cursor.bandHeightPercent)}%`,
                }}
                className={`absolute left-0 right-0 -translate-y-1/2 z-10 pointer-events-none border-y ${palette.bandBorder} ${palette.bandBg}`}
              >
                {!cursor.locked && !isCalibratingBox && (
                  <div
                    role="slider"
                    aria-label="Drag anywhere along horizontal row line"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(cursor.yPercent)}
                    title="Drag anywhere along the row line to move it"
                    onPointerDown={handleStartDrag('y')}
                    onPointerMove={handleDragMove('y')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    onClick={(e) => e.stopPropagation()}
                    style={{ touchAction: 'none' }}
                    className="pointer-events-auto absolute left-0 right-0 top-1/2 -translate-y-1/2 h-full min-h-[20px] cursor-ns-resize"
                  />
                )}

                <div className={`pointer-events-none absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[2px] ${palette.lineBg} opacity-90`} />

                {!cursor.locked && !isCalibratingBox && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('y')}
                    onPointerMove={handleDragMove('y')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    onClick={(e) => e.stopPropagation()}
                    aria-label="Drag horizontal row cursor"
                    style={{ touchAction: 'none' }}
                    className="pointer-events-auto absolute left-0 top-1/2 -translate-y-1/2 -translate-x-2 min-w-[44px] min-h-[44px] flex items-center justify-center cursor-ns-resize group focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-r-lg shadow-md font-mono-tabular text-[11px] font-bold ${palette.handleBg} ${palette.handleText}`}
                    >
                      <GripHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>R{rowCount}</span>
                    </span>
                  </button>
                )}

                {!cursor.locked && !isCalibratingBox && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('y')}
                    onPointerMove={handleDragMove('y')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    onClick={(e) => e.stopPropagation()}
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

            {/* Vertical Stitch Cursor (with matching band, borders — draggable anywhere along the line) */}
            {cursor.showVertical && (
              <div
                style={{
                  left: `${cursor.xPercent}%`,
                  width: `${bandWidthPercent}%`,
                }}
                className={`absolute top-0 bottom-0 -translate-x-1/2 z-10 pointer-events-none border-x ${palette.bandBorder} ${palette.bandBg}`}
              >
                {!cursor.locked && !isCalibratingBox && (
                  <div
                    role="slider"
                    aria-label="Drag anywhere along vertical stitch line"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(cursor.xPercent)}
                    title="Drag anywhere along the stitch line to move it"
                    onPointerDown={handleStartDrag('x')}
                    onPointerMove={handleDragMove('x')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    onClick={(e) => e.stopPropagation()}
                    style={{ touchAction: 'none' }}
                    className="pointer-events-auto absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-full min-w-[20px] cursor-ew-resize"
                  />
                )}

                <div className={`pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] ${palette.lineBg} opacity-85`} />

                {!cursor.locked && !isCalibratingBox && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('x')}
                    onPointerMove={handleDragMove('x')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    onClick={(e) => e.stopPropagation()}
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

                {!cursor.locked && !isCalibratingBox && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('x')}
                    onPointerMove={handleDragMove('x')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
                    onClick={(e) => e.stopPropagation()}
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

            {/* Crosshair Intersection Reticle */}
            {cursor.showHorizontal && cursor.showVertical && !isCalibratingBox && (
              <button
                type="button"
                disabled={cursor.locked}
                onPointerDown={handleStartDrag('xy')}
                onPointerMove={handleDragMove('xy')}
                onPointerUp={handleEndDrag}
                onPointerCancel={handleEndDrag}
                onClick={(e) => e.stopPropagation()}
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
