import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Crop,
  Crosshair,
  Eraser,
  Grid,
  GripHorizontal,
  GripVertical,
  ImagePlus,
  Lock,
  MapPin,
  Maximize2,
  MessageSquareText,
  Minimize2,
  MoreHorizontal,
  MoveHorizontal,
  MoveVertical,
  PenTool,
  Pencil,
  Pin,
  PinOff,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Unlock,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import {
  CopiedPatternClip,
  CursorColor,
  CursorState,
  DrawingStroke,
  PatternNote,
  PatternSourceType,
} from '../types/pattern';
import { ClipPlacementRect } from '../utils/patternComposite';
import { cropCanvasToCanvas, cropImageBufferToBlobUrl, isCropActive } from '../utils/thumbnail';
import { ConfirmModal } from './ConfirmModal';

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
  canSavePageThumbnail?: boolean;
  showNoteMarkers?: boolean;
  showStitchLine?: boolean;
  isCurrentPagePinned?: boolean;
  patternName?: string;
  focusMode?: boolean;
  copiedClip?: CopiedPatternClip | null;
  canOverwriteTargetFile?: boolean;
  onToggleFocusMode?: () => void;
  onToggleNoteMarkers?: () => void;
  onTogglePinCurrentPage?: () => void;
  onEditGrid?: () => void;
  onOpenCropModal?: (mode: 'display' | 'thumbnail' | 'capture') => void;
  onApplyPastedClip?: (placement: ClipPlacementRect, saveAsCopy: boolean) => Promise<void>;
  onClearCopiedClip?: () => void;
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

const DRAW_COLORS = [
  { hex: '#ef4444', label: 'Red' },
  { hex: '#0f5c6e', label: 'Teal' },
  { hex: '#d97706', label: 'Amber' },
  { hex: '#2563eb', label: 'Blue' },
  { hex: '#111827', label: 'Charcoal' },
];

const DRAW_WIDTHS = [
  { value: 0.28, label: 'Fine' },
  { value: 0.55, label: 'Medium' },
  { value: 1.0, label: 'Bold' },
];

const ERASER_RADII = [
  { value: 1.4, label: 'Fine' },
  { value: 2.6, label: 'Med' },
  { value: 4.5, label: 'Wide' },
];

type ClipDragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

function distancePointToSegmentVisual(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  aspectRatio: number
): number {
  const vx = bx - ax;
  const vy = (by - ay) * aspectRatio;
  const wx = px - ax;
  const wy = (py - ay) * aspectRatio;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-8) {
    return Math.hypot(wx, wy);
  }
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const projX = ax + t * vx;
  const projY = ay + t * (by - ay);
  return Math.hypot(px - projX, (py - projY) * aspectRatio);
}

function eraseFromStrokes(
  strokes: DrawingStroke[],
  segStart: { x: number; y: number },
  segEnd: { x: number; y: number },
  radiusPct: number,
  aspectRatio: number
): { nextStrokes: DrawingStroke[]; changed: boolean } {
  let changed = false;
  const result: DrawingStroke[] = [];

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    if (stroke.points.length === 1) {
      const pt = stroke.points[0];
      const dist = distancePointToSegmentVisual(
        pt.x,
        pt.y,
        segStart.x,
        segStart.y,
        segEnd.x,
        segEnd.y,
        aspectRatio
      );
      if (dist <= radiusPct) {
        changed = true;
        continue;
      }
      result.push(stroke);
      continue;
    }

    const densePts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < stroke.points.length; i++) {
      const curr = stroke.points[i];
      if (i > 0) {
        const prev = stroke.points[i - 1];
        const segLen = Math.hypot(curr.x - prev.x, (curr.y - prev.y) * aspectRatio);
        const stepCount = Math.min(80, Math.floor(segLen / 0.45));
        for (let s = 1; s < stepCount; s++) {
          const t = s / stepCount;
          densePts.push({
            x: Number((prev.x + (curr.x - prev.x) * t).toFixed(2)),
            y: Number((prev.y + (curr.y - prev.y) * t).toFixed(2)),
          });
        }
      }
      densePts.push(curr);
    }

    const segments: Array<Array<{ x: number; y: number }>> = [];
    let currentRun: Array<{ x: number; y: number }> = [];
    let strokeHit = false;

    for (const pt of densePts) {
      const dist = distancePointToSegmentVisual(
        pt.x,
        pt.y,
        segStart.x,
        segStart.y,
        segEnd.x,
        segEnd.y,
        aspectRatio
      );
      if (dist <= radiusPct) {
        strokeHit = true;
        if (currentRun.length > 0) {
          segments.push(currentRun);
          currentRun = [];
        }
      } else {
        currentRun.push(pt);
      }
    }
    if (currentRun.length > 0) {
      segments.push(currentRun);
    }

    if (!strokeHit) {
      result.push(stroke);
    } else {
      changed = true;
      segments.forEach((pts, idx) => {
        if (pts.length >= 1) {
          result.push({
            ...stroke,
            id: idx === 0 ? stroke.id : createStrokeId(),
            points: pts,
          });
        }
      });
    }
  }

  return { nextStrokes: result, changed };
}

function createStrokeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `st-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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
  canSavePageThumbnail = false,
  showNoteMarkers: controlledShowNoteMarkers,
  showStitchLine = true,
  isCurrentPagePinned = false,
  patternName,
  focusMode = false,
  copiedClip = null,
  canOverwriteTargetFile = false,
  onToggleFocusMode,
  onToggleNoteMarkers,
  onTogglePinCurrentPage,
  onEditGrid,
  onOpenCropModal,
  onApplyPastedClip,
  onClearCopiedClip,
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
  const toolbarMenusRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState(() => cursor.zoom ?? 1);
  const [tapToPlace, setTapToPlace] = useState(false);
  const [internalShowNoteMarkers, setInternalShowNoteMarkers] = useState(true);
  const [hoveredNoteId, setHoveredNoteId] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState(720);
  const [pdfAspectRatio, setPdfAspectRatio] = useState<number>(8.5 / 11);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draggingAxis, setDraggingAxis] = useState<'x' | 'y' | 'xy' | 'pin' | null>(null);
  const [openCompactMenu, setOpenCompactMenu] = useState<'cursor' | 'tools' | null>(null);

  // Freehand Scribble Drawing & Eraser State
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [drawTool, setDrawTool] = useState<'pen' | 'eraser'>('pen');
  const [drawColor, setDrawColor] = useState<string>(DRAW_COLORS[0].hex);
  const [drawWidth, setDrawWidth] = useState<number>(DRAW_WIDTHS[1].value);
  const [eraserSize, setEraserSize] = useState<number>(ERASER_RADII[1].value);
  const [activeStroke, setActiveStroke] = useState<DrawingStroke | null>(null);
  const [erasingPreviewDrawings, setErasingPreviewDrawings] = useState<DrawingStroke[] | null>(null);
  const [eraserPointerPt, setEraserPointerPt] = useState<{ x: number; y: number } | null>(null);
  const [isClearDrawingsConfirmOpen, setIsClearDrawingsConfirmOpen] = useState(false);
  const [, setDrawHistoryTick] = useState(0);

  const drawHistoryRef = useRef<Record<string, DrawingStroke[][]>>({});
  const isErasingRef = useRef(false);
  const eraseLastPtRef = useRef<{ x: number; y: number } | null>(null);
  const erasePreSnapshotRef = useRef<DrawingStroke[] | null>(null);
  const eraseWorkingStrokesRef = useRef<DrawingStroke[] | null>(null);
  const eraseChangedRef = useRef(false);

  // Interactive Paste-Clip Placement State
  const [isPastingClip, setIsPastingClip] = useState(false);
  const [clipRect, setClipRect] = useState<ClipPlacementRect>({
    xPercent: 30,
    yPercent: 30,
    widthPercent: 36,
    heightPercent: 24,
  });
  const [lockClipAspect, setLockClipAspect] = useState(true);
  const [isApplyingPaste, setIsApplyingPaste] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const clipDragRef = useRef<{
    mode: ClipDragMode;
    startClientX: number;
    startClientY: number;
    startRect: ClipPlacementRect;
    stageWidth: number;
    stageHeight: number;
  } | null>(null);

  // Box Calibration State
  const [boxDraft, setBoxDraft] = useState<BoxDraft | null>(null);
  const [isDrawingBox, setIsDrawingBox] = useState(false);
  const [calibRows, setCalibRows] = useState<number>(10);
  const [calibCols, setCalibCols] = useState<number>(10);
  const [syncBandToCalib, setSyncBandToCalib] = useState(true);

  const effectiveShowVertical = showStitchLine && cursor.showVertical;

  const showNoteMarkers =
    controlledShowNoteMarkers !== undefined ? controlledShowNoteMarkers : internalShowNoteMarkers;
  const toggleNoteMarkers = () => {
    if (onToggleNoteMarkers) {
      onToggleNoteMarkers();
    } else {
      setInternalShowNoteMarkers((v) => !v);
    }
  };

  useEffect(() => {
    setZoom(cursor.zoom ?? 1);
  }, [projectId, cursor.zoom]);

  const updateZoom = useCallback(
    (nextZoom: number) => {
      const clamped = Math.max(0.4, Math.min(2.5, Number(nextZoom.toFixed(2))));
      setZoom(clamped);
      onCursorChange({ zoom: clamped });
    },
    [onCursorChange]
  );

  // Clear temporary box draft whenever calibration mode closes or project switches
  useEffect(() => {
    if (!isCalibratingBox) {
      setBoxDraft(null);
      setIsDrawingBox(false);
    } else {
      setIsDrawingMode(false);
      setActiveStroke(null);
      setIsPastingClip(false);
    }
  }, [isCalibratingBox, projectId]);

  useEffect(() => {
    setIsDrawingMode(false);
    setActiveStroke(null);
    setErasingPreviewDrawings(null);
    setEraserPointerPt(null);
    setOpenCompactMenu(null);
  }, [projectId]);

  useEffect(() => {
    if (!copiedClip) {
      setIsPastingClip(false);
      setPasteError(null);
    }
  }, [copiedClip]);

  useEffect(() => {
    if (focusMode) {
      setIsDrawingMode(false);
      setActiveStroke(null);
      setErasingPreviewDrawings(null);
      setIsPastingClip(false);
      setOpenCompactMenu(null);
    }
  }, [focusMode]);

  // Close compact dropdown menus on outside click / Escape
  useEffect(() => {
    if (!openCompactMenu) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (toolbarMenusRef.current && target && !toolbarMenusRef.current.contains(target)) {
        setOpenCompactMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenCompactMenu(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openCompactMenu]);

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
  const cropRotate90 = activeDisplayCrop?.rotate90 ?? 0;
  const cropFlipH = Boolean(activeDisplayCrop?.flipHorizontal);
  const cropFlipV = Boolean(activeDisplayCrop?.flipVertical);
  const cropDewarp = activeDisplayCrop?.dewarp ?? null;
  const cropDewarpKey = cropDewarp ? JSON.stringify(cropDewarp) : '';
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
        rotate90: cropRotate90,
        flipHorizontal: cropFlipH,
        flipVertical: cropFlipV,
        dewarp: cropDewarp,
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
  }, [
    projectId,
    sourceType,
    mimeType,
    fileData,
    hasActiveCrop,
    cropX,
    cropY,
    cropW,
    cropH,
    cropRotDeg,
    cropRotate90,
    cropFlipH,
    cropFlipV,
    cropDewarpKey,
  ]);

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
    (clientX: number, clientY: number, axis: 'x' | 'y' | 'xy' | 'pin') => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const nextX = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      const nextY = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));

      if (axis === 'pin') {
        onCursorChange({
          pin: {
            xPercent: Number(nextX.toFixed(2)),
            yPercent: Number(nextY.toFixed(2)),
            visible: true,
          },
        });
      } else if (axis === 'x') {
        onCursorChange({ xPercent: Number(nextX.toFixed(2)) });
      } else if (axis === 'y') {
        onCursorChange({ yPercent: Number(nextY.toFixed(2)) });
      } else {
        const patch: Partial<CursorState> = {};
        if (cursor.showHorizontal) patch.yPercent = Number(nextY.toFixed(2));
        if (effectiveShowVertical) patch.xPercent = Number(nextX.toFixed(2));
        onCursorChange(patch);
      }
    },
    [cursor.showHorizontal, effectiveShowVertical, onCursorChange]
  );

  const handleStartDrag = (axis: 'x' | 'y' | 'xy' | 'pin') => (e: React.PointerEvent<HTMLElement>) => {
    if (isCalibratingBox || isDrawingMode) return;
    if (axis !== 'pin' && cursor.locked) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingAxis(axis);
  };

  const handleDragMove = (axis: 'x' | 'y' | 'xy' | 'pin') => (e: React.PointerEvent<HTMLElement>) => {
    if (draggingAxis !== axis || isCalibratingBox || isDrawingMode) return;
    if (axis !== 'pin' && cursor.locked) return;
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
    if (cursor.locked || !tapToPlace || isCalibratingBox || isDrawingMode) return;
    updateCursorFromClientPoint(e.clientX, e.clientY, 'xy');
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (cursor.locked || isCalibratingBox || isDrawingMode) return;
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

  // Freehand Scribble Drawing & Eraser Handlers
  const pageDrawings = useMemo(
    () => (cursor.drawings || []).filter((s) => s.pageNumber === currentPage),
    [cursor.drawings, currentPage]
  );

  const displayedPageDrawings = erasingPreviewDrawings ?? pageDrawings;
  const drawHistoryKey = `${projectId}:${currentPage}`;
  const hasUndoHistory = (drawHistoryRef.current[drawHistoryKey]?.length ?? 0) > 0;

  const pushDrawUndoSnapshot = useCallback(
    (snapshot: DrawingStroke[]) => {
      const stack = drawHistoryRef.current[drawHistoryKey] ?? [];
      drawHistoryRef.current[drawHistoryKey] = [...stack.slice(-19), snapshot];
      setDrawHistoryTick((t) => t + 1);
    },
    [drawHistoryKey]
  );

  const getStageAspect = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return 1;
    const rect = stage.getBoundingClientRect();
    return rect.height / Math.max(1, rect.width);
  }, []);

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDrawingMode || isCalibratingBox || isPastingClip) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getStagePercentCoords(e.clientX, e.clientY);

    if (drawTool === 'eraser') {
      isErasingRef.current = true;
      eraseLastPtRef.current = pt;
      erasePreSnapshotRef.current = pageDrawings;
      eraseChangedRef.current = false;
      setEraserPointerPt(pt);

      const aspectRatio = getStageAspect();
      const { nextStrokes, changed } = eraseFromStrokes(
        pageDrawings,
        pt,
        pt,
        eraserSize,
        aspectRatio
      );
      if (changed) {
        eraseChangedRef.current = true;
      }
      eraseWorkingStrokesRef.current = nextStrokes;
      setErasingPreviewDrawings(nextStrokes);
      return;
    }

    setActiveStroke({
      id: createStrokeId(),
      pageNumber: currentPage,
      color: drawColor,
      widthPercent: drawWidth,
      points: [{ x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) }],
    });
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDrawingMode) return;
    const pt = getStagePercentCoords(e.clientX, e.clientY);

    if (drawTool === 'eraser') {
      setEraserPointerPt(pt);
      if (!isErasingRef.current) return;
      e.stopPropagation();
      const prevPt = eraseLastPtRef.current ?? pt;
      eraseLastPtRef.current = pt;
      const working = eraseWorkingStrokesRef.current ?? pageDrawings;
      const aspectRatio = getStageAspect();
      const { nextStrokes, changed } = eraseFromStrokes(
        working,
        prevPt,
        pt,
        eraserSize,
        aspectRatio
      );
      if (changed) {
        eraseChangedRef.current = true;
        eraseWorkingStrokesRef.current = nextStrokes;
        setErasingPreviewDrawings(nextStrokes);
      }
      return;
    }

    if (!activeStroke) return;
    e.stopPropagation();
    const rounded = { x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) };
    setActiveStroke((prev) => {
      if (!prev) return null;
      const last = prev.points[prev.points.length - 1];
      if (last && Math.hypot(rounded.x - last.x, rounded.y - last.y) < 0.18) {
        return prev;
      }
      if (prev.points.length >= 600) return prev;
      return {
        ...prev,
        points: [...prev.points, rounded],
      };
    });
  };

  const handleDrawPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isErasingRef.current) {
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const changed = eraseChangedRef.current;
      const preSnapshot = erasePreSnapshotRef.current;
      const finalStrokes = eraseWorkingStrokesRef.current;
      isErasingRef.current = false;
      eraseLastPtRef.current = null;
      erasePreSnapshotRef.current = null;
      eraseWorkingStrokesRef.current = null;
      eraseChangedRef.current = false;
      setErasingPreviewDrawings(null);

      if (changed && finalStrokes) {
        if (preSnapshot) {
          pushDrawUndoSnapshot(preSnapshot);
        }
        const otherPages = (cursor.drawings || []).filter((s) => s.pageNumber !== currentPage);
        onCursorChange({ drawings: [...otherPages, ...finalStrokes].slice(-250) });
      }
      return;
    }

    if (!activeStroke) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const finished = activeStroke;
    setActiveStroke(null);
    if (finished.points.length > 0) {
      pushDrawUndoSnapshot(pageDrawings);
      const existing = cursor.drawings || [];
      onCursorChange({ drawings: [...existing, finished].slice(-250) });
    }
  };

  const handleUndoLastDrawAction = () => {
    const stack = drawHistoryRef.current[drawHistoryKey];
    if (stack && stack.length > 0) {
      const previousPageStrokes = stack[stack.length - 1];
      drawHistoryRef.current[drawHistoryKey] = stack.slice(0, -1);
      setDrawHistoryTick((t) => t + 1);
      const otherPages = (cursor.drawings || []).filter((s) => s.pageNumber !== currentPage);
      onCursorChange({
        drawings: [...otherPages, ...previousPageStrokes].slice(-250),
      });
      return;
    }

    const existing = cursor.drawings || [];
    const lastIdx = [...existing]
      .reverse()
      .findIndex((s) => s.pageNumber === currentPage);
    if (lastIdx === -1) return;
    const removeIdx = existing.length - 1 - lastIdx;
    onCursorChange({
      drawings: existing.filter((_, idx) => idx !== removeIdx),
    });
  };

  const handleClearPageDrawings = () => {
    if (pageDrawings.length > 0) {
      pushDrawUndoSnapshot(pageDrawings);
    }
    const existing = cursor.drawings || [];
    onCursorChange({
      drawings: existing.filter((s) => s.pageNumber !== currentPage),
    });
    setIsClearDrawingsConfirmOpen(false);
  };

  // Interactive Paste-Clip Placement Handlers
  const handleStartPasteClip = useCallback(() => {
    if (!copiedClip) return;
    setIsDrawingMode(false);
    setActiveStroke(null);
    onCalibratingBoxChange(false);
    setOpenCompactMenu(null);
    setPasteError(null);

    const stage = stageRef.current;
    const stageRect = stage?.getBoundingClientRect();
    const stageW = stageRect && stageRect.width > 0 ? stageRect.width : Math.min(1100, containerWidth) * zoom;
    const stageH =
      stageRect && stageRect.height > 0
        ? stageRect.height
        : stageW / Math.max(0.2, sourceType === 'pdf' ? pdfAspectRatio : 1);
    const stageAR = stageW / Math.max(1, stageH);
    const clipAR = copiedClip.width / Math.max(1, copiedClip.height);

    let widthPercent = 36;
    let heightPercent = (widthPercent * stageAR) / Math.max(0.1, clipAR);
    if (heightPercent > 55) {
      heightPercent = 55;
      widthPercent = (heightPercent * clipAR) / Math.max(0.1, stageAR);
    }
    widthPercent = Math.max(8, Math.min(80, Number(widthPercent.toFixed(2))));
    heightPercent = Math.max(8, Math.min(80, Number(heightPercent.toFixed(2))));

    let nextX = (100 - widthPercent) / 2;
    let nextY = (100 - heightPercent) / 2;
    const container = scrollContainerRef.current;
    if (container && stage) {
      const cRect = container.getBoundingClientRect();
      const sRect = stage.getBoundingClientRect();
      if (sRect.width > 0 && sRect.height > 0 && cRect.width > 0 && cRect.height > 0) {
        const viewCenterX = cRect.left + cRect.width / 2;
        const viewCenterY = cRect.top + cRect.height / 2;
        const viewXPct = ((viewCenterX - sRect.left) / sRect.width) * 100 - widthPercent / 2;
        const viewYPct = ((viewCenterY - sRect.top) / sRect.height) * 100 - heightPercent / 2;
        nextX = Math.max(0, Math.min(100 - widthPercent, viewXPct));
        nextY = Math.max(0, Math.min(100 - heightPercent, viewYPct));
      }
    }

    setClipRect({
      xPercent: Number(nextX.toFixed(2)),
      yPercent: Number(nextY.toFixed(2)),
      widthPercent,
      heightPercent,
    });
    setIsPastingClip(true);
  }, [copiedClip, containerWidth, onCalibratingBoxChange, pdfAspectRatio, sourceType, zoom]);

  const handleStartClipDrag =
    (mode: ClipDragMode) => (e: React.PointerEvent<HTMLElement>) => {
      if (!isPastingClip || isApplyingPaste) return;
      e.preventDefault();
      e.stopPropagation();
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      e.currentTarget.setPointerCapture(e.pointerId);
      clipDragRef.current = {
        mode,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startRect: { ...clipRect },
        stageWidth: rect.width,
        stageHeight: rect.height,
      };
    };

  const handleClipDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = clipDragRef.current;
    if (!drag || !copiedClip) return;
    e.stopPropagation();
    const dxPct = ((e.clientX - drag.startClientX) / drag.stageWidth) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / drag.stageHeight) * 100;
    const { mode, startRect } = drag;

    if (mode === 'move') {
      const nextX = Math.max(-100, Math.min(200 - startRect.widthPercent, startRect.xPercent + dxPct));
      const nextY = Math.max(-100, Math.min(200 - startRect.heightPercent, startRect.yPercent + dyPct));
      setClipRect({
        ...startRect,
        xPercent: Number(nextX.toFixed(2)),
        yPercent: Number(nextY.toFixed(2)),
      });
      return;
    }

    const minSize = 4;
    let left = startRect.xPercent;
    let top = startRect.yPercent;
    let width = startRect.widthPercent;
    let height = startRect.heightPercent;

    if (mode.includes('e')) {
      width = Math.max(minSize, Math.min(220, startRect.widthPercent + dxPct));
    }
    if (mode.includes('s')) {
      height = Math.max(minSize, Math.min(220, startRect.heightPercent + dyPct));
    }
    if (mode.includes('w')) {
      const nextLeft = Math.min(startRect.xPercent + startRect.widthPercent - minSize, startRect.xPercent + dxPct);
      width = startRect.xPercent + startRect.widthPercent - Math.max(-100, nextLeft);
      left = startRect.xPercent + startRect.widthPercent - width;
    }
    if (mode.includes('n')) {
      const nextTop = Math.min(startRect.yPercent + startRect.heightPercent - minSize, startRect.yPercent + dyPct);
      height = startRect.yPercent + startRect.heightPercent - Math.max(-100, nextTop);
      top = startRect.yPercent + startRect.heightPercent - height;
    }

    if (lockClipAspect) {
      const stageAR = drag.stageWidth / Math.max(1, drag.stageHeight);
      const clipAR = copiedClip.width / Math.max(1, copiedClip.height);
      const lockedHeight = (width * stageAR) / Math.max(0.1, clipAR);
      if (mode.includes('n')) {
        top = startRect.yPercent + startRect.heightPercent - lockedHeight;
      }
      height = lockedHeight;
    }

    setClipRect({
      xPercent: Number(left.toFixed(2)),
      yPercent: Number(top.toFixed(2)),
      widthPercent: Number(Math.max(minSize, width).toFixed(2)),
      heightPercent: Number(Math.max(minSize, height).toFixed(2)),
    });
  };

  const handleClipDragEnd = (e: React.PointerEvent<HTMLElement>) => {
    if (!clipDragRef.current) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    clipDragRef.current = null;
  };

  const handleConfirmApplyPaste = async (saveAsCopy: boolean) => {
    if (!onApplyPastedClip || isApplyingPaste) return;
    setPasteError(null);
    setIsApplyingPaste(true);
    try {
      await onApplyPastedClip(clipRect, saveAsCopy);
      setIsPastingClip(false);
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : 'Unable to apply pasted clip.');
    } finally {
      setIsApplyingPaste(false);
    }
  };

  const handleTogglePin = () => {
    if (cursor.pin?.visible) {
      onCursorChange({ pin: null });
    } else {
      onCursorChange({
        pin: {
          xPercent: cursor.xPercent,
          yPercent: cursor.yPercent,
          visible: true,
        },
      });
    }
  };

  const palette = CURSOR_PALETTE[cursor.color] || CURSOR_PALETTE.amber;
  const pageNotes = notes
    .filter((n) => n.pageNumber === currentPage)
    .sort((a, b) => a.yPercent - b.yPercent);

  const displayWidth = Math.min(1100, containerWidth) * zoom;
  const isCompactToolbar = containerWidth < 760;

  const bandWidthPercent = Math.max(0.4, cursor.bandWidthPercent ?? 2.4);
  const showCenterLine = cursor.showCenterLine !== false;
  const lineOpacityFraction = Math.max(0, Math.min(100, cursor.lineOpacity ?? 90)) / 100;

  const pasteExpandMinX = Math.min(0, clipRect.xPercent);
  const pasteExpandMinY = Math.min(0, clipRect.yPercent);
  const pasteExpandMaxX = Math.max(100, clipRect.xPercent + clipRect.widthPercent);
  const pasteExpandMaxY = Math.max(100, clipRect.yPercent + clipRect.heightPercent);
  const pasteWillExpand =
    pasteExpandMinX < -0.05 ||
    pasteExpandMinY < -0.05 ||
    pasteExpandMaxX > 100.05 ||
    pasteExpandMaxY > 100.05;

  return (
    <div className="flex flex-col h-full min-h-0 bg-slate-100/80 dark:bg-slate-950">
      {/* Pattern Canvas Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {/* Left: Pattern label (in Focus Mode), Zoom & Page Navigation */}
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          {focusMode && patternName && (
            <span
              className="hidden sm:inline-block max-w-[180px] truncate pr-1 text-xs font-semibold text-slate-700 dark:text-slate-200"
              title={patternName}
            >
              {patternName}
            </span>
          )}

          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-0.5">
            <button
              type="button"
              onClick={() => updateZoom(zoom - 0.15)}
              aria-label="Zoom out"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => updateZoom(1)}
              className="px-2 min-h-[34px] text-xs font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 rounded-md cursor-pointer whitespace-nowrap"
              title="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => updateZoom(zoom + 0.15)}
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

          {!focusMode && sourceType === 'pdf' && onTogglePinCurrentPage && (
            <button
              type="button"
              onClick={onTogglePinCurrentPage}
              aria-pressed={isCurrentPagePinned}
              title={
                isCurrentPagePinned
                  ? `Unpin Page ${currentPage} from Quick-Switch toolbar`
                  : `Pin Page ${currentPage} thumbnail to Quick-Switch toolbar`
              }
              className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isCurrentPagePinned
                  ? 'border-[#0F5C6E]/35 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/35 dark:bg-sky-400/15 dark:text-sky-300 font-semibold'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isCurrentPagePinned ? `Pinned P${currentPage}` : `Pin P${currentPage}`}</span>
            </button>
          )}
        </div>

        {/* Right: Cursor Visibility, Pin, Draw, Grid Calibration, Paste, Crop & Focus Mode (Condensed into Menus on Smaller Screens) */}
        <div ref={toolbarMenusRef} className="flex items-center gap-1.5 flex-wrap relative">
          {!focusMode && !isCompactToolbar && (
            <>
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

              {showStitchLine && (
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
              )}

              <button
                type="button"
                onClick={handleTogglePin}
                aria-pressed={Boolean(cursor.pin?.visible)}
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  cursor.pin?.visible
                    ? 'border-rose-500/40 bg-rose-50 text-rose-700 dark:border-rose-400/40 dark:bg-rose-950/50 dark:text-rose-300 font-semibold'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
                title={
                  cursor.pin?.visible
                    ? 'Remove movable place pin (or drag the pin on the pattern)'
                    : 'Drop a movable place-marker pin onto the pattern'
                }
              >
                {cursor.pin?.visible ? (
                  <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{cursor.pin?.visible ? 'Clear Pin' : 'Drop Pin'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !isDrawingMode;
                  setIsDrawingMode(next);
                  if (next) {
                    setIsPastingClip(false);
                    if (isCalibratingBox) onCalibratingBoxChange(false);
                  }
                }}
                aria-pressed={isDrawingMode}
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isDrawingMode
                    ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white'
                    : pageDrawings.length > 0
                    ? 'border-amber-500/40 bg-amber-50/70 text-amber-800 dark:border-amber-400/40 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
                title="Draw or erase freehand marks on the pattern"
              >
                <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Draw</span>
                {pageDrawings.length > 0 && (
                  <span className="font-mono-tabular text-[10px] opacity-80">({pageDrawings.length})</span>
                )}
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
                onClick={toggleNoteMarkers}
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
                disabled={cursor.locked || isCalibratingBox || isDrawingMode || isPastingClip}
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
                  tapToPlace && !cursor.locked && !isCalibratingBox && !isDrawingMode && !isPastingClip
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
                        ? `Capture or copy a portion of PDF page ${currentPage}`
                        : 'Capture or copy a portion of this image'
                    }
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Capture / Copy</span>
                  </button>

                  {(canSaveThumbnail || (sourceType === 'pdf' && canSavePageThumbnail)) && (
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

              {copiedClip && onApplyPastedClip && (
                <button
                  type="button"
                  onClick={() => (isPastingClip ? setIsPastingClip(false) : handleStartPasteClip())}
                  aria-pressed={isPastingClip}
                  title={`Paste copied clip from ${copiedClip.sourcePatternName} onto this pattern`}
                  className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isPastingClip
                      ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white'
                      : 'border-[#0F5C6E]/45 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/45 dark:bg-sky-400/15 dark:text-sky-300 hover:bg-[#0F5C6E]/15'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Paste Clip</span>
                </button>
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
            </>
          )}

          {/* Condensed Dropdown Menus on Smaller Screens / Narrow Containers */}
          {!focusMode && isCompactToolbar && (
            <>
              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setOpenCompactMenu((curr) => (curr === 'cursor' ? null : 'cursor'))
                  }
                  aria-expanded={openCompactMenu === 'cursor'}
                  aria-haspopup="menu"
                  className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    openCompactMenu === 'cursor' || isDrawingMode || isCalibratingBox || cursor.locked
                      ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:bg-sky-400/15 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Cursor</span>
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                </button>

                {openCompactMenu === 'cursor' && (
                  <div
                    role="menu"
                    aria-label="Cursor and drawing controls"
                    className="absolute right-0 top-full mt-1.5 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-50"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => onCursorChange({ showHorizontal: !cursor.showHorizontal })}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <MoveHorizontal className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                        <span>Row Line</span>
                      </span>
                      <span className="text-[11px] font-semibold">{cursor.showHorizontal ? 'On' : 'Off'}</span>
                    </button>

                    {showStitchLine && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => onCursorChange({ showVertical: !cursor.showVertical })}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <MoveVertical className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                          <span>Stitch Line</span>
                        </span>
                        <span className="text-[11px] font-semibold">{cursor.showVertical ? 'On' : 'Off'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        handleTogglePin();
                        setOpenCompactMenu(null);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        {cursor.pin?.visible ? (
                          <PinOff className="w-3.5 h-3.5 text-rose-500" />
                        ) : (
                          <Pin className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                        )}
                        <span>{cursor.pin?.visible ? 'Clear Place Pin' : 'Drop Place Pin'}</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const next = !isDrawingMode;
                        setIsDrawingMode(next);
                        if (next) {
                          setIsPastingClip(false);
                          if (isCalibratingBox) onCalibratingBoxChange(false);
                        }
                        setOpenCompactMenu(null);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <PenTool className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                        <span>Draw / Erase</span>
                      </span>
                      <span className="text-[11px] font-semibold">
                        {isDrawingMode ? 'Active' : pageDrawings.length > 0 ? `${pageDrawings.length}` : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      disabled={Boolean(cursor.tuningLocked)}
                      onClick={() => {
                        onCalibratingBoxChange(!isCalibratingBox);
                        setOpenCompactMenu(null);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer disabled:opacity-40"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Grid className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                        <span>Calibrate Grid</span>
                      </span>
                      <span className="text-[11px] font-semibold">{isCalibratingBox ? 'Active' : 'Start'}</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={toggleNoteMarkers}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                        <span>Note Markers</span>
                      </span>
                      <span className="text-[11px] font-semibold">{showNoteMarkers ? 'On' : 'Off'}</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      disabled={cursor.locked || isCalibratingBox || isDrawingMode || isPastingClip}
                      onClick={() => setTapToPlace((v) => !v)}
                      className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer disabled:opacity-40"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Crosshair className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                        <span>Tap to Place</span>
                      </span>
                      <span className="text-[11px] font-semibold">{tapToPlace ? 'On' : 'Off'}</span>
                    </button>

                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => onCursorChange({ locked: !cursor.locked })}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        {cursor.locked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-500" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                        )}
                        <span>{cursor.locked ? 'Unlock Cursors' : 'Lock Cursors'}</span>
                      </span>
                    </button>
                  </div>
                )}
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setOpenCompactMenu((curr) => (curr === 'tools' ? null : 'tools'))
                  }
                  aria-expanded={openCompactMenu === 'tools'}
                  aria-haspopup="menu"
                  className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    openCompactMenu === 'tools' || isPastingClip || copiedClip
                      ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:bg-sky-400/15 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tools</span>
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                </button>

                {openCompactMenu === 'tools' && (
                  <div
                    role="menu"
                    aria-label="Pattern editing tools"
                    className="absolute right-0 top-full mt-1.5 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-50"
                  >
                    {onOpenCropModal && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenCompactMenu(null);
                            onOpenCropModal('display');
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <Crop className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                          <span>{hasActiveCrop ? 'Edit Crop / Angle' : 'Crop / Straighten'}</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenCompactMenu(null);
                            onOpenCropModal('capture');
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                        >
                          <Scissors className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                          <span>Capture / Copy Clip</span>
                        </button>

                        {(canSaveThumbnail || (sourceType === 'pdf' && canSavePageThumbnail)) && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenCompactMenu(null);
                              onOpenCropModal('thumbnail');
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <ImagePlus className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                            <span>Set Thumbnail</span>
                          </button>
                        )}
                      </>
                    )}

                    {copiedClip && onApplyPastedClip && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleStartPasteClip}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#0F5C6E] dark:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        <span>Paste Copied Clip</span>
                      </button>
                    )}

                    {canEditGrid && onEditGrid && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenCompactMenu(null);
                          onEditGrid();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#0F5C6E] dark:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit Custom Grid</span>
                      </button>
                    )}

                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <div className="px-3.5 py-1 text-[10px] font-mono-tabular text-slate-400">
                      Build {__APP_BUILD__}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {onToggleFocusMode && (
            <button
              type="button"
              onClick={onToggleFocusMode}
              aria-pressed={focusMode}
              title={
                focusMode
                  ? 'Restore side panels and full workspace controls'
                  : 'Enter Focus Mode — collapse side panels and secondary controls'
              }
              className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                focusMode
                  ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white hover:bg-[#0D4B59] shadow-xs'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0F5C6E] hover:text-[#0F5C6E] dark:hover:text-sky-300'
              }`}
            >
              {focusMode ? (
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className={isCompactToolbar ? 'hidden sm:inline' : ''}>
                {focusMode ? 'Restore UI' : 'Focus Mode'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Copied Clip Quick Action Banner */}
      {copiedClip && !isPastingClip && !focusMode && onApplyPastedClip && (
        <div className="px-3 sm:px-4 py-1.5 border-b border-[#0F5C6E]/25 bg-[#0F5C6E]/8 dark:bg-sky-950/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-100 min-w-0">
            <ClipboardPaste className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400 shrink-0" />
            <span className="truncate">
              Clip ready from <span className="font-semibold">{copiedClip.sourcePatternName}</span> (
              {copiedClip.width}×{copiedClip.height}px)
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleStartPasteClip}
              className="h-7 px-2.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer"
            >
              Place &amp; Paste Here
            </button>
            {onClearCopiedClip && (
              <button
                type="button"
                onClick={onClearCopiedClip}
                aria-label="Discard copied clip"
                className="h-7 px-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
              >
                Discard
              </button>
            )}
          </div>
        </div>
      )}

      {/* Paste-Clip Placement Bar */}
      {isPastingClip && copiedClip && !focusMode && (
        <div className="px-3 sm:px-4 py-2 border-b border-[#0F5C6E]/35 bg-[#0F5C6E]/10 dark:bg-sky-950/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-800 dark:text-slate-100">
            <span className="font-semibold">
              Drag or resize the clip anywhere (even beyond edges to grow page size)
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={lockClipAspect}
                onChange={(e) => setLockClipAspect(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#0F5C6E]"
              />
              <span>Lock aspect</span>
            </label>
            {pasteWillExpand && (
              <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 font-semibold text-[11px]">
                Page canvas will auto-expand
              </span>
            )}
            {pasteError && (
              <span className="text-red-600 dark:text-red-400 font-medium">{pasteError}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {canOverwriteTargetFile && (
              <button
                type="button"
                disabled={isApplyingPaste}
                onClick={() => void handleConfirmApplyPaste(false)}
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isApplyingPaste ? 'Applying...' : 'Apply to Pattern'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={isApplyingPaste}
              onClick={() => void handleConfirmApplyPaste(true)}
              className={`inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                canOverwriteTargetFile
                  ? 'border border-[#0F5C6E]/40 bg-white dark:bg-slate-800 text-[#0F5C6E] dark:text-sky-300 hover:bg-[#0F5C6E]/10'
                  : 'bg-[#0F5C6E] hover:bg-[#0D4B59] text-white'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isApplyingPaste ? 'Saving...' : 'Save as New Copy'}</span>
            </button>
            <button
              type="button"
              disabled={isApplyingPaste}
              onClick={() => setIsPastingClip(false)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Freehand Scribble Drawing & Eraser Toolbar */}
      {isDrawingMode && !isCalibratingBox && !isPastingClip && !focusMode && (
        <div className="px-3 sm:px-4 py-2 border-b border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-slate-900/95 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setDrawTool('pen');
                  setEraserPointerPt(null);
                }}
                aria-pressed={drawTool === 'pen'}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  drawTool === 'pen'
                    ? 'bg-[#0F5C6E] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Pen</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawTool('eraser')}
                aria-pressed={drawTool === 'eraser'}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  drawTool === 'eraser'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Eraser</span>
              </button>
            </div>

            {drawTool === 'pen' ? (
              <>
                <div className="flex items-center gap-1.5" role="group" aria-label="Ink color">
                  {DRAW_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setDrawColor(c.hex)}
                      aria-label={`Ink color ${c.label}`}
                      aria-pressed={drawColor === c.hex}
                      className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer border-2 ${
                        drawColor === c.hex
                          ? 'border-slate-900 dark:border-white scale-110'
                          : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full"
                        style={{ backgroundColor: c.hex }}
                      />
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-[11px]">
                  {DRAW_WIDTHS.map((w) => (
                    <button
                      key={w.label}
                      type="button"
                      onClick={() => setDrawWidth(w.value)}
                      aria-pressed={drawWidth === w.value}
                      className={`px-2 py-0.5 rounded-md font-medium cursor-pointer ${
                        drawWidth === w.value
                          ? 'bg-[#0F5C6E] text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-[11px]">
                <span className="px-1.5 text-slate-500 dark:text-slate-400 font-medium">Size:</span>
                {ERASER_RADII.map((er) => (
                  <button
                    key={er.label}
                    type="button"
                    onClick={() => setEraserSize(er.value)}
                    aria-pressed={eraserSize === er.value}
                    className={`px-2 py-0.5 rounded-md font-medium cursor-pointer ${
                      eraserSize === er.value
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {er.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pageDrawings.length === 0 && !hasUndoHistory}
              onClick={handleUndoLastDrawAction}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Undo</span>
            </button>

            <button
              type="button"
              disabled={pageDrawings.length === 0}
              onClick={() => setIsClearDrawingsConfirmOpen(true)}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-white dark:bg-slate-800 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Clear All</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsDrawingMode(false);
                setEraserPointerPt(null);
              }}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Done</span>
            </button>
          </div>
        </div>
      )}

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
        className={`flex-1 overflow-auto flex justify-center items-start ${
          isPastingClip ? 'p-16 sm:p-24' : 'p-3 sm:p-6'
        }`}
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
              tapToPlace && !cursor.locked && !isCalibratingBox && !isPastingClip ? 'cursor-crosshair' : ''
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

            {/* Live Expanded Canvas Frame Preview when pasting outside existing pattern bounds */}
            {isPastingClip && pasteWillExpand && (
              <div
                aria-hidden="true"
                style={{
                  left: `${pasteExpandMinX}%`,
                  top: `${pasteExpandMinY}%`,
                  width: `${pasteExpandMaxX - pasteExpandMinX}%`,
                  height: `${pasteExpandMaxY - pasteExpandMinY}%`,
                }}
                className="absolute border-2 border-dashed border-[#0F5C6E] bg-white/60 dark:bg-white/25 pointer-events-none z-5"
              />
            )}

            {/* Freehand Scribbles SVG Layer (Saved + Live In-Progress / Eraser Preview) */}
            {(displayedPageDrawings.length > 0 || activeStroke) && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="absolute inset-0 w-full h-full pointer-events-none z-18"
              >
                {[...displayedPageDrawings, ...(activeStroke ? [activeStroke] : [])].map((stroke) => {
                  if (stroke.points.length === 0) return null;
                  if (stroke.points.length === 1) {
                    const p = stroke.points[0];
                    return (
                      <circle
                        key={stroke.id}
                        cx={p.x}
                        cy={p.y}
                        r={Math.max(0.2, stroke.widthPercent / 2)}
                        fill={stroke.color}
                        fillOpacity={0.9}
                      />
                    );
                  }
                  const ptsAttr = stroke.points.map((p) => `${p.x},${p.y}`).join(' ');
                  return (
                    <polyline
                      key={stroke.id}
                      points={ptsAttr}
                      fill="none"
                      stroke={stroke.color}
                      strokeWidth={stroke.widthPercent}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeOpacity={0.9}
                    />
                  );
                })}
              </svg>
            )}

            {/* Freehand Drawing / Eraser Surface */}
            {isDrawingMode && !isCalibratingBox && !isPastingClip && (
              <div
                onPointerDown={handleDrawPointerDown}
                onPointerMove={handleDrawPointerMove}
                onPointerUp={handleDrawPointerUp}
                onPointerCancel={handleDrawPointerUp}
                onPointerLeave={() => {
                  if (!isErasingRef.current) setEraserPointerPt(null);
                }}
                onClick={(e) => e.stopPropagation()}
                style={{ touchAction: 'none' }}
                className={`absolute inset-0 z-34 bg-transparent ${
                  drawTool === 'eraser' ? 'cursor-none' : 'cursor-crosshair'
                }`}
              >
                {drawTool === 'eraser' && eraserPointerPt && (
                  <div
                    aria-hidden="true"
                    style={{
                      left: `${eraserPointerPt.x}%`,
                      top: `${eraserPointerPt.y}%`,
                      width: `${eraserSize * 2}%`,
                      aspectRatio: '1 / 1',
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-rose-600 bg-rose-500/15 pointer-events-none"
                  />
                )}
              </div>
            )}

            {/* Interactive Paste-Clip Placement Overlay */}
            {isPastingClip && copiedClip && (
              <div
                style={{
                  left: `${clipRect.xPercent}%`,
                  top: `${clipRect.yPercent}%`,
                  width: `${clipRect.widthPercent}%`,
                  height: `${clipRect.heightPercent}%`,
                  touchAction: 'none',
                }}
                onPointerDown={handleStartClipDrag('move')}
                onPointerMove={handleClipDragMove}
                onPointerUp={handleClipDragEnd}
                onPointerCancel={handleClipDragEnd}
                onClick={(e) => e.stopPropagation()}
                className="absolute z-38 border-2 border-[#0F5C6E] bg-white/90 shadow-xl cursor-move group"
              >
                <img
                  src={copiedClip.previewUrl}
                  alt="Copied clip preview"
                  draggable={false}
                  className="w-full h-full object-fill pointer-events-none select-none"
                />
                <span className="pointer-events-none absolute left-1 top-1 px-1.5 py-0.5 rounded bg-[#0F5C6E]/90 text-white text-[10px] font-semibold shadow-xs">
                  Drag / Resize
                </span>

                {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                  const posClass =
                    corner === 'nw'
                      ? '-top-2 -left-2 cursor-nwse-resize'
                      : corner === 'ne'
                      ? '-top-2 -right-2 cursor-nesw-resize'
                      : corner === 'sw'
                      ? '-bottom-2 -left-2 cursor-nesw-resize'
                      : '-bottom-2 -right-2 cursor-nwse-resize';
                  return (
                    <button
                      key={corner}
                      type="button"
                      aria-label={`Resize pasted clip ${corner}`}
                      onPointerDown={handleStartClipDrag(corner)}
                      onPointerMove={handleClipDragMove}
                      onPointerUp={handleClipDragEnd}
                      onPointerCancel={handleClipDragEnd}
                      onClick={(e) => e.stopPropagation()}
                      style={{ touchAction: 'none' }}
                      className={`absolute ${posClass} w-4 h-4 rounded-full bg-white border-2 border-[#0F5C6E] shadow-md`}
                    />
                  );
                })}
              </div>
            )}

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
                {!cursor.locked && !isCalibratingBox && !isDrawingMode && (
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

                {showCenterLine && (
                  <div
                    style={{ opacity: lineOpacityFraction }}
                    className={`pointer-events-none absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[2px] ${palette.lineBg}`}
                  />
                )}

                {!cursor.locked && !isCalibratingBox && !isDrawingMode && (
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

                {!cursor.locked && !isCalibratingBox && !isDrawingMode && (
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
            {effectiveShowVertical && (
              <div
                style={{
                  left: `${cursor.xPercent}%`,
                  width: `${bandWidthPercent}%`,
                }}
                className={`absolute top-0 bottom-0 -translate-x-1/2 z-10 pointer-events-none border-x ${palette.bandBorder} ${palette.bandBg}`}
              >
                {!cursor.locked && !isCalibratingBox && !isDrawingMode && (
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

                {showCenterLine && (
                  <div
                    style={{ opacity: lineOpacityFraction }}
                    className={`pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] ${palette.lineBg}`}
                  />
                )}

                {!cursor.locked && !isCalibratingBox && !isDrawingMode && (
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

                {!cursor.locked && !isCalibratingBox && !isDrawingMode && (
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

            {/* Movable Place-Marker Pin */}
            {cursor.pin?.visible && !isCalibratingBox && (
              <div
                style={{
                  left: `${cursor.pin.xPercent}%`,
                  top: `${cursor.pin.yPercent}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-full z-25 group"
              >
                <button
                  type="button"
                  onPointerDown={handleStartDrag('pin')}
                  onPointerMove={handleDragMove('pin')}
                  onPointerUp={handleEndDrag}
                  onPointerCancel={handleEndDrag}
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Drag movable place pin"
                  title="Drag anywhere on the pattern to mark your spot"
                  style={{ touchAction: 'none' }}
                  className="min-w-[36px] min-h-[36px] flex flex-col items-center justify-end cursor-grab active:cursor-grabbing focus:outline-none"
                >
                  <span className="w-7 h-7 rounded-full bg-rose-600 text-white border-2 border-white shadow-lg flex items-center justify-center group-hover:scale-110 transition-transform">
                    <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <span className="w-0.5 h-2 bg-rose-700 shadow-xs" aria-hidden="true" />
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-700 border border-white" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCursorChange({ pin: null });
                  }}
                  aria-label="Remove place pin"
                  title="Remove place pin"
                  className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-slate-900 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shadow cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={isClearDrawingsConfirmOpen}
        title={sourceType === 'pdf' ? `Clear Scribbles on Page ${currentPage}?` : 'Clear All Scribbles?'}
        description={
          sourceType === 'pdf'
            ? `This will remove all ${pageDrawings.length} freehand drawing strokes from Page ${currentPage}.`
            : `This will remove all ${pageDrawings.length} freehand drawing strokes from this pattern.`
        }
        confirmLabel="Clear Scribbles"
        onConfirm={handleClearPageDrawings}
        onCancel={() => setIsClearDrawingsConfirmOpen(false)}
      />
    </div>
  );
};
