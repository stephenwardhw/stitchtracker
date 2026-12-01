import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Globe,
  Image as ImageIcon,
  Lock,
  Maximize2,
  MoveHorizontal,
  RotateCcw,
  RotateCw,
  Ruler,
  Scissors,
  Square,
  Undo2,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  BookDewarpConfig,
  ImageCropRect,
  PatternSourceType,
  QuarterTurnRotation,
} from '../types/pattern';
import {
  cloneBookDewarp,
  evaluateDewarpGridPoint,
  isDewarpActive,
} from '../utils/dewarp';
import { renderPdfPageToPngBuffer } from '../utils/pdfRender';
import {
  cropImageBufferToBlobUrl,
  cropImageBufferToPngBytes,
  cropImageBufferToThumbnailDataUrl,
  normalizeRotate90,
} from '../utils/thumbnail';

export type ImageCropMode = 'display' | 'thumbnail' | 'capture';
type DisplayTool = 'crop' | 'straighten' | 'dewarp';
type DewarpHandle =
  | 'tl'
  | 'tr'
  | 'br'
  | 'bl'
  | 'topCurve'
  | 'bottomCurve'
  | 'leftCurve'
  | 'rightCurve';

interface DewarpDragSession {
  handle: DewarpHandle;
  startPct: { x: number; y: number };
  startDewarp: BookDewarpConfig;
  startRect: ImageCropRect;
  latestDewarp?: BookDewarpConfig | null;
}

export interface CapturePatternPayload {
  name: string;
  fileData: ArrayBuffer;
  thumbnailDataUrl: string | null;
  isPublic: boolean;
  openAfterCreate: boolean;
}

interface ImageCropModalProps {
  isOpen: boolean;
  patternName: string;
  sourceType: PatternSourceType;
  fileData: ArrayBuffer;
  mimeType: string;
  pageCount?: number;
  initialPage?: number;
  initialMode: ImageCropMode;
  initialDisplayCrop: ImageCropRect | null | undefined;
  initialPageCrops?: Record<string, ImageCropRect> | null;
  canSaveThumbnail: boolean;
  onClose: () => void;
  onApplyDisplayCrop: (crop: ImageCropRect | null) => Promise<void> | void;
  onApplyPdfPageCrops?: (
    pageCrops: Record<string, ImageCropRect> | null,
    viewedPage: number
  ) => Promise<void> | void;
  onSaveThumbnail: (thumbnailDataUrl: string) => Promise<void>;
  onSavePdfPageThumbnail?: (
    pageNumber: number,
    thumbnailDataUrl: string,
    pinPageToToolbar: boolean
  ) => Promise<void>;
  onCreatePatternFromCapture?: (payload: CapturePatternPayload) => Promise<void>;
  onCopyClipFromCapture?: (payload: {
    sourcePageNumber: number;
    fileData: ArrayBuffer;
    width: number;
    height: number;
  }) => void;
}

type DragHandle =
  | 'move'
  | 'draw'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w';

interface DragSession {
  handle: DragHandle;
  startX: number;
  startY: number;
  startRect: ImageCropRect;
  drawOriginPct: { x: number; y: number };
  latestRect?: ImageCropRect;
}

interface HorizonLineDraft {
  startPct: { x: number; y: number };
  endPct: { x: number; y: number };
  angleDeg: number;
  lengthPx: number;
}

interface LoupeState {
  pctX: number;
  pctY: number;
  clientX: number;
  clientY: number;
  pointerType: string;
  tool: 'crop' | 'straighten' | 'dewarp';
  label?: string;
}

const LOUPE_SIZE = 132;
const LOUPE_ZOOM = 3;

const FULL_RECT: ImageCropRect = {
  xPercent: 0,
  yPercent: 0,
  widthPercent: 100,
  heightPercent: 100,
  rotationDeg: 0,
  rotate90: 0,
  flipHorizontal: false,
  flipVertical: false,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function isEssentiallyFullRect(rect: ImageCropRect): boolean {
  return (
    Math.abs(rect.rotationDeg ?? 0) < 0.05 &&
    normalizeRotate90(rect.rotate90) === 0 &&
    !rect.flipHorizontal &&
    !rect.flipVertical &&
    !isDewarpActive(rect.dewarp) &&
    rect.xPercent <= 0.15 &&
    rect.yPercent <= 0.15 &&
    rect.widthPercent >= 99.7 &&
    rect.heightPercent >= 99.7
  );
}

function cloneCropRect(rect: ImageCropRect): ImageCropRect {
  return {
    ...rect,
    rotationDeg: rect.rotationDeg ?? 0,
    rotate90: normalizeRotate90(rect.rotate90),
    flipHorizontal: Boolean(rect.flipHorizontal),
    flipVertical: Boolean(rect.flipVertical),
    dewarp: rect.dewarp ? cloneBookDewarp(rect.dewarp) : null,
  };
}

function applyOrientationTransformToRect(
  rect: ImageCropRect,
  action: 'flipH' | 'flipV' | 'rotate90'
): ImageCropRect {
  const next = cloneCropRect(rect);
  const dewarp = next.dewarp && isDewarpActive(next.dewarp) ? cloneBookDewarp(next.dewarp) : null;

  if (action === 'flipH') {
    next.flipHorizontal = !next.flipHorizontal;
    next.xPercent = round2(
      clamp(100 - (next.xPercent + next.widthPercent), 0, 100 - next.widthPercent)
    );
    if (dewarp) {
      next.dewarp = {
        tl: { x: round2(100 - dewarp.tr.x), y: round2(dewarp.tr.y) },
        tr: { x: round2(100 - dewarp.tl.x), y: round2(dewarp.tl.y) },
        br: { x: round2(100 - dewarp.bl.x), y: round2(dewarp.bl.y) },
        bl: { x: round2(100 - dewarp.br.x), y: round2(dewarp.br.y) },
        topCurve: round2(dewarp.topCurve),
        bottomCurve: round2(dewarp.bottomCurve),
        leftCurve: round2(-dewarp.rightCurve),
        rightCurve: round2(-dewarp.leftCurve),
      };
    }
    return next;
  }

  if (action === 'flipV') {
    next.flipVertical = !next.flipVertical;
    next.yPercent = round2(
      clamp(100 - (next.yPercent + next.heightPercent), 0, 100 - next.heightPercent)
    );
    if (dewarp) {
      next.dewarp = {
        tl: { x: round2(dewarp.bl.x), y: round2(100 - dewarp.bl.y) },
        tr: { x: round2(dewarp.br.x), y: round2(100 - dewarp.br.y) },
        br: { x: round2(dewarp.tr.x), y: round2(100 - dewarp.tr.y) },
        bl: { x: round2(dewarp.tl.x), y: round2(100 - dewarp.tl.y) },
        topCurve: round2(-dewarp.bottomCurve),
        bottomCurve: round2(-dewarp.topCurve),
        leftCurve: round2(dewarp.leftCurve),
        rightCurve: round2(dewarp.rightCurve),
      };
    }
    return next;
  }

  // Rotate 90 degrees clockwise in visual screen space
  next.rotate90 = ((normalizeRotate90(next.rotate90) + 90) % 360) as QuarterTurnRotation;
  if (Boolean(next.flipHorizontal) !== Boolean(next.flipVertical)) {
    const prevFlipH = Boolean(next.flipHorizontal);
    next.flipHorizontal = Boolean(next.flipVertical);
    next.flipVertical = prevFlipH;
  }
  const nextX = clamp(100 - (next.yPercent + next.heightPercent), 0, 95);
  const nextY = clamp(next.xPercent, 0, 95);
  const nextW = clamp(next.heightPercent, 5, 100 - nextX);
  const nextH = clamp(next.widthPercent, 5, 100 - nextY);
  next.xPercent = round2(nextX);
  next.yPercent = round2(nextY);
  next.widthPercent = round2(nextW);
  next.heightPercent = round2(nextH);
  if (dewarp) {
    const rotPt = (pt: { x: number; y: number }) => ({
      x: round2(clamp(100 - pt.y, 0, 100)),
      y: round2(clamp(pt.x, 0, 100)),
    });
    next.dewarp = {
      tl: rotPt(dewarp.bl),
      tr: rotPt(dewarp.tl),
      br: rotPt(dewarp.tr),
      bl: rotPt(dewarp.br),
      topCurve: round2(-dewarp.leftCurve),
      rightCurve: round2(dewarp.topCurve),
      bottomCurve: round2(-dewarp.rightCurve),
      leftCurve: round2(dewarp.bottomCurve),
    };
  }
  return next;
}

function areDewarpsEqual(a?: BookDewarpConfig | null, b?: BookDewarpConfig | null): boolean {
  const da = a && isDewarpActive(a) ? a : null;
  const db = b && isDewarpActive(b) ? b : null;
  if (!da && !db) return true;
  if (!da || !db) return false;
  const eps = 0.05;
  return (
    Math.abs(da.tl.x - db.tl.x) < eps &&
    Math.abs(da.tl.y - db.tl.y) < eps &&
    Math.abs(da.tr.x - db.tr.x) < eps &&
    Math.abs(da.tr.y - db.tr.y) < eps &&
    Math.abs(da.br.x - db.br.x) < eps &&
    Math.abs(da.br.y - db.br.y) < eps &&
    Math.abs(da.bl.x - db.bl.x) < eps &&
    Math.abs(da.bl.y - db.bl.y) < eps &&
    Math.abs(da.topCurve - db.topCurve) < eps &&
    Math.abs(da.bottomCurve - db.bottomCurve) < eps &&
    Math.abs(da.leftCurve - db.leftCurve) < eps &&
    Math.abs(da.rightCurve - db.rightCurve) < eps
  );
}

function buildDewarpMeshSvgData(dewarp: BookDewarpConfig) {
  const steps = 16;
  const sampleLine = (points: Array<{ x: number; y: number }>) =>
    points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(' ');

  const topPts: Array<{ x: number; y: number }> = [];
  const rightPts: Array<{ x: number; y: number }> = [];
  const bottomPts: Array<{ x: number; y: number }> = [];
  const leftPts: Array<{ x: number; y: number }> = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    topPts.push(evaluateDewarpGridPoint(dewarp, t, 0));
    rightPts.push(evaluateDewarpGridPoint(dewarp, 1, t));
    bottomPts.push(evaluateDewarpGridPoint(dewarp, 1 - t, 1));
    leftPts.push(evaluateDewarpGridPoint(dewarp, 0, 1 - t));
  }

  const quadPath = [
    sampleLine(topPts),
    rightPts.slice(1).map((p) => `L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' '),
    bottomPts.slice(1).map((p) => `L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' '),
    leftPts.slice(1).map((p) => `L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' '),
    'Z',
  ].join(' ');

  const gridPaths: string[] = [];
  for (const frac of [0.2, 0.4, 0.6, 0.8]) {
    const hLine: Array<{ x: number; y: number }> = [];
    const vLine: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      hLine.push(evaluateDewarpGridPoint(dewarp, t, frac));
      vLine.push(evaluateDewarpGridPoint(dewarp, frac, t));
    }
    gridPaths.push(sampleLine(hLine), sampleLine(vLine));
  }

  return {
    quadPath,
    gridPaths,
    topMid: evaluateDewarpGridPoint(dewarp, 0.5, 0),
    bottomMid: evaluateDewarpGridPoint(dewarp, 0.5, 1),
    leftMid: evaluateDewarpGridPoint(dewarp, 0, 0.5),
    rightMid: evaluateDewarpGridPoint(dewarp, 1, 0.5),
  };
}

function computeCenteredSquareRect(natW: number, natH: number, ratio = 0.65): ImageCropRect {
  const safeW = Math.max(1, natW);
  const safeH = Math.max(1, natH);
  const sidePx = Math.max(16, Math.round(Math.min(safeW, safeH) * ratio));
  const widthPercent = clamp((sidePx / safeW) * 100, 5, 100);
  const heightPercent = clamp((sidePx / safeH) * 100, 5, 100);
  return {
    xPercent: round2((100 - widthPercent) / 2),
    yPercent: round2((100 - heightPercent) / 2),
    widthPercent: round2(widthPercent),
    heightPercent: round2(heightPercent),
  };
}

const DEFAULT_CAPTURE_RECT: ImageCropRect = {
  xPercent: 15,
  yPercent: 15,
  widthPercent: 70,
  heightPercent: 70,
  rotationDeg: 0,
  rotate90: 0,
  flipHorizontal: false,
  flipVertical: false,
};

function buildDefaultCaptureName(patternName: string, sourceType: PatternSourceType, page: number): string {
  const base = (patternName || 'Pattern').trim();
  return sourceType === 'pdf' ? `${base} (Page ${page} Clip)` : `${base} (Clip)`;
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  isOpen,
  patternName,
  sourceType,
  fileData,
  mimeType,
  pageCount = 1,
  initialPage = 1,
  initialMode,
  initialDisplayCrop,
  initialPageCrops,
  canSaveThumbnail,
  onClose,
  onApplyDisplayCrop,
  onApplyPdfPageCrops,
  onSaveThumbnail,
  onSavePdfPageThumbnail,
  onCreatePatternFromCapture,
  onCopyClipFromCapture,
}) => {
  const [mode, setMode] = useState<ImageCropMode>(initialMode);
  const [displayTool, setDisplayTool] = useState<DisplayTool>('crop');
  const [selectedPage, setSelectedPage] = useState<number>(Math.max(1, initialPage || 1));
  const [detectedPageCount, setDetectedPageCount] = useState<number>(Math.max(1, pageCount || 1));
  const [draftPageCrops, setDraftPageCrops] = useState<Record<string, ImageCropRect>>({});
  const [activeBuffer, setActiveBuffer] = useState<ArrayBuffer | null>(null);
  const [activeMime, setActiveMime] = useState<string>('image/png');
  const [isRenderingPage, setIsRenderingPage] = useState(false);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [natSize, setNatSize] = useState<{ width: number; height: number } | null>(null);
  const [displayRect, setDisplayRect] = useState<ImageCropRect>(FULL_RECT);
  const [captureRect, setCaptureRect] = useState<ImageCropRect>(DEFAULT_CAPTURE_RECT);
  const [captureName, setCaptureName] = useState('');
  const [captureIsPublic, setCaptureIsPublic] = useState(false);
  const [captureUseThumbnail, setCaptureUseThumbnail] = useState(true);
  const [captureOpenImmediately, setCaptureOpenImmediately] = useState(true);
  const [thumbRect, setThumbRect] = useState<ImageCropRect>({
    xPercent: 20,
    yPercent: 20,
    widthPercent: 60,
    heightPercent: 60,
  });
  const [horizonDraft, setHorizonDraft] = useState<HorizonLineDraft | null>(null);
  const [alsoUpdateThumbnail, setAlsoUpdateThumbnail] = useState(false);
  const [pinPdfPageToBar, setPinPdfPageToBar] = useState(true);
  const [alsoSetPdfCoverThumb, setAlsoSetPdfCoverThumb] = useState(false);
  const [undoVersion, setUndoVersion] = useState(0);
  const [isMagnifierEnabled, setIsMagnifierEnabled] = useState(true);
  const [loupeState, setLoupeState] = useState<LoupeState | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragSessionRef = useRef<DragSession | null>(null);
  const dewarpDragRef = useRef<DewarpDragSession | null>(null);
  const horizonOriginRef = useRef<{ xPct: number; yPct: number } | null>(null);
  const undoStacksRef = useRef<Record<string, ImageCropRect[]>>({});
  const sliderStartRectRef = useRef<ImageCropRect | null>(null);
  const sliderLatestRectRef = useRef<ImageCropRect | null>(null);
  const thumbInitializedRef = useRef(false);
  const captureNameEditedRef = useRef(false);
  const pdfPageCacheRef = useRef<Map<number, { buffer: ArrayBuffer; pageCount: number }>>(new Map());
  const activeSourceUrlRef = useRef<string | null>(null);
  const wasOpenRef = useRef(false);

  const canOpenThumbnailTab =
    canSaveThumbnail || (sourceType === 'pdf' && Boolean(onSavePdfPageThumbnail));
  const supportsStraighten = mode === 'display' || mode === 'capture';
  const rotationDeg =
    mode === 'capture' ? captureRect.rotationDeg ?? 0 : displayRect.rotationDeg ?? 0;
  const activeRotate90 = normalizeRotate90(
    mode === 'capture' ? captureRect.rotate90 : displayRect.rotate90
  );
  const activeFlipHorizontal = Boolean(
    mode === 'capture' ? captureRect.flipHorizontal : displayRect.flipHorizontal
  );
  const activeFlipVertical = Boolean(
    mode === 'capture' ? captureRect.flipVertical : displayRect.flipVertical
  );
  const activeDewarpRaw =
    mode === 'capture' ? captureRect.dewarp ?? null : displayRect.dewarp ?? null;
  const hasActiveDewarp = isDewarpActive(activeDewarpRaw);

  const undoKey = `${mode}:${sourceType === 'pdf' ? selectedPage : 1}`;

  const pushUndoSnapshot = useCallback((key: string, rectSnapshot: ImageCropRect) => {
    const stack = undoStacksRef.current[key] ? [...undoStacksRef.current[key]] : [];
    const last = stack[stack.length - 1];
    if (
      last &&
      Math.abs(last.xPercent - rectSnapshot.xPercent) < 0.05 &&
      Math.abs(last.yPercent - rectSnapshot.yPercent) < 0.05 &&
      Math.abs(last.widthPercent - rectSnapshot.widthPercent) < 0.05 &&
      Math.abs(last.heightPercent - rectSnapshot.heightPercent) < 0.05 &&
      Math.abs((last.rotationDeg ?? 0) - (rectSnapshot.rotationDeg ?? 0)) < 0.05 &&
      normalizeRotate90(last.rotate90) === normalizeRotate90(rectSnapshot.rotate90) &&
      Boolean(last.flipHorizontal) === Boolean(rectSnapshot.flipHorizontal) &&
      Boolean(last.flipVertical) === Boolean(rectSnapshot.flipVertical) &&
      areDewarpsEqual(last.dewarp, rectSnapshot.dewarp)
    ) {
      return;
    }
    stack.push(cloneCropRect(rectSnapshot));
    if (stack.length > 40) {
      stack.shift();
    }
    undoStacksRef.current[key] = stack;
    setUndoVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      pdfPageCacheRef.current.clear();
      undoStacksRef.current = {};
      return;
    }
    if (wasOpenRef.current) {
      return;
    }
    wasOpenRef.current = true;
    pdfPageCacheRef.current.clear();
    undoStacksRef.current = {};
    setUndoVersion(0);
    const startPage = sourceType === 'pdf' ? Math.max(1, Math.min(Math.max(1, pageCount || 1), initialPage || 1)) : 1;
    const initialMap: Record<string, ImageCropRect> = {};
    if (sourceType === 'pdf' && initialPageCrops) {
      for (const [k, v] of Object.entries(initialPageCrops)) {
        if (v && !isEssentiallyFullRect(v)) {
          initialMap[k] = cloneCropRect(v);
        }
      }
    }

    const resolvedInitialMode: ImageCropMode =
      initialMode === 'thumbnail' && !canOpenThumbnailTab
        ? 'display'
        : initialMode === 'capture' && !onCreatePatternFromCapture && !onCopyClipFromCapture
        ? 'display'
        : initialMode;

    setMode(resolvedInitialMode);
    setDisplayTool('crop');
    setSelectedPage(startPage);
    setDetectedPageCount(Math.max(1, pageCount || 1));
    setDraftPageCrops(initialMap);

    const activeExistingCrop =
      sourceType === 'pdf' ? initialMap[String(startPage)] : initialDisplayCrop;

    setDisplayRect(
      activeExistingCrop ? cloneCropRect(activeExistingCrop) : { ...FULL_RECT }
    );
    setCaptureRect(
      activeExistingCrop && !isEssentiallyFullRect(activeExistingCrop)
        ? cloneCropRect(activeExistingCrop)
        : { ...DEFAULT_CAPTURE_RECT }
    );
    setCaptureName(buildDefaultCaptureName(patternName, sourceType, startPage));
    captureNameEditedRef.current = false;
    setCaptureIsPublic(false);
    setCaptureUseThumbnail(true);
    setCaptureOpenImmediately(true);

    setHorizonDraft(null);
    setLoupeState(null);
    setAlsoUpdateThumbnail(false);
    setPinPdfPageToBar(true);
    setAlsoSetPdfCoverThumb(false);
    setError(null);
    setNatSize(null);
    thumbInitializedRef.current = false;
  }, [
    isOpen,
    patternName,
    sourceType,
    initialMode,
    initialDisplayCrop,
    initialPageCrops,
    initialPage,
    pageCount,
    canOpenThumbnailTab,
    onCreatePatternFromCapture,
  ]);

  // Resolve the active PNG/image buffer for either the uploaded image or the selected PDF page
  useEffect(() => {
    if (!isOpen || fileData.byteLength === 0) {
      setActiveBuffer(null);
      return;
    }

    if (sourceType === 'image') {
      setActiveBuffer(fileData);
      setActiveMime(mimeType || 'image/png');
      setIsRenderingPage(false);
      return;
    }

    const cached = pdfPageCacheRef.current.get(selectedPage);
    if (cached) {
      setActiveBuffer(cached.buffer);
      setActiveMime('image/png');
      setDetectedPageCount(cached.pageCount);
      setIsRenderingPage(false);
      return;
    }

    let cancelled = false;
    setIsRenderingPage(true);
    setError(null);

    renderPdfPageToPngBuffer(fileData, selectedPage, 1600, 2800)
      .then((res) => {
        if (cancelled) return;
        pdfPageCacheRef.current.set(selectedPage, { buffer: res.buffer, pageCount: res.pageCount });
        setDetectedPageCount(res.pageCount);
        setActiveBuffer(res.buffer);
        setActiveMime(res.mimeType);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : `Unable to render PDF page ${selectedPage}.`);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsRenderingPage(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, sourceType, fileData, mimeType, selectedPage]);

  const replaceSourceUrl = useCallback((nextUrl: string | null) => {
    const prev = activeSourceUrlRef.current;
    if (prev && prev !== nextUrl) {
      URL.revokeObjectURL(prev);
    }
    activeSourceUrlRef.current = nextUrl;
    setSourceUrl(nextUrl);
  }, []);

  useEffect(() => {
    if (!isOpen || !activeBuffer || activeBuffer.byteLength === 0) {
      replaceSourceUrl(null);
      return;
    }

    const activeRot = supportsStraighten ? rotationDeg : 0;
    const previewRot90 = supportsStraighten ? activeRotate90 : 0;
    const previewFlipH = supportsStraighten ? activeFlipHorizontal : false;
    const previewFlipV = supportsStraighten ? activeFlipVertical : false;
    // While actively editing the Book Dewarp grid, display the un-dewarped source so handles align directly to the scan;
    // when back in Crop Box / Straighten / Thumbnail mode, show the flattened result if dewarp is active.
    const shouldPreviewDewarp =
      (!supportsStraighten || displayTool !== 'dewarp') &&
      mode !== 'thumbnail' &&
      isDewarpActive(activeDewarpRaw);
    const activeDewarpForPreview = shouldPreviewDewarp ? activeDewarpRaw : null;
    let cancelled = false;

    if (
      Math.abs(activeRot) < 0.05 &&
      previewRot90 === 0 &&
      !previewFlipH &&
      !previewFlipV &&
      !activeDewarpForPreview
    ) {
      const blob = new Blob([activeBuffer], { type: activeMime || 'image/png' });
      const currentUrl = URL.createObjectURL(blob);
      replaceSourceUrl(currentUrl);
    } else {
      const timer = window.setTimeout(() => {
        cropImageBufferToBlobUrl(
          activeBuffer,
          activeMime,
          {
            xPercent: 0,
            yPercent: 0,
            widthPercent: 100,
            heightPercent: 100,
            rotationDeg: activeRot,
            rotate90: previewRot90,
            flipHorizontal: previewFlipH,
            flipVertical: previewFlipV,
            dewarp: activeDewarpForPreview,
          },
          activeDewarpForPreview ? 1500 : 2000
        )
          .then(({ url }) => {
            if (cancelled) {
              URL.revokeObjectURL(url);
              return;
            }
            replaceSourceUrl(url);
          })
          .catch(() => {});
      }, activeDewarpForPreview ? 50 : 40);

      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    activeBuffer,
    activeMime,
    supportsStraighten,
    displayTool,
    mode,
    rotationDeg,
    activeRotate90,
    activeFlipHorizontal,
    activeFlipVertical,
    activeDewarpRaw,
    replaceSourceUrl,
  ]);

  useEffect(() => {
    return () => {
      if (activeSourceUrlRef.current) {
        URL.revokeObjectURL(activeSourceUrlRef.current);
        activeSourceUrlRef.current = null;
      }
    };
  }, []);

  // Draw live square thumbnail preview synchronously when in thumbnail mode
  const renderLiveThumbPreview = useCallback(() => {
    const img = imgRef.current;
    const canvas = previewCanvasRef.current;
    if (!img || !canvas || !natSize) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sx = Math.max(0, Math.min(natSize.width - 1, (thumbRect.xPercent / 100) * natSize.width));
    const sy = Math.max(0, Math.min(natSize.height - 1, (thumbRect.yPercent / 100) * natSize.height));
    const sw = Math.max(1, Math.min(natSize.width - sx, (thumbRect.widthPercent / 100) * natSize.width));
    const sh = Math.max(1, Math.min(natSize.height - sy, (thumbRect.heightPercent / 100) * natSize.height));

    const out = canvas.width;
    const scale = Math.max(out / sw, out / sh);
    const drawW = sw * scale;
    const drawH = sh * scale;
    const dx = (out - drawW) / 2;
    const dy = (out - drawH) / 2;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, out, out);
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, drawW, drawH);
  }, [natSize, thumbRect]);

  useEffect(() => {
    if (isOpen && mode === 'thumbnail') {
      renderLiveThumbPreview();
    }
  }, [isOpen, mode, renderLiveThumbPreview]);

  const handleUndo = useCallback(() => {
    const stack = undoStacksRef.current[undoKey];
    if (!stack || stack.length === 0) return;
    const nextStack = [...stack];
    const previousRect = nextStack.pop();
    undoStacksRef.current[undoKey] = nextStack;
    setUndoVersion((v) => v + 1);
    if (!previousRect) return;

    const restored = cloneCropRect(previousRect);
    if (mode === 'thumbnail') {
      setThumbRect(restored);
    } else if (mode === 'capture') {
      setCaptureRect(restored);
    } else {
      setDisplayRect(restored);
      if (sourceType === 'pdf') {
        setDraftPageCrops((prev) => {
          const copy = { ...prev };
          if (isEssentiallyFullRect(restored)) {
            delete copy[String(selectedPage)];
          } else {
            copy[String(selectedPage)] = restored;
          }
          return copy;
        });
      }
    }
    setHorizonDraft(null);
  }, [mode, selectedPage, sourceType, undoKey]);

  const canUndo = useMemo(() => {
    void undoVersion;
    return (undoStacksRef.current[undoKey]?.length ?? 0) > 0;
  }, [undoKey, undoVersion]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
          return;
        }
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, onClose, handleUndo]);

  const activeRect =
    mode === 'thumbnail' ? thumbRect : mode === 'capture' ? captureRect : displayRect;
  const setActiveRect =
    mode === 'thumbnail' ? setThumbRect : mode === 'capture' ? setCaptureRect : setDisplayRect;

  useEffect(() => {
    setLoupeState(null);
  }, [mode, displayTool, selectedPage, isOpen, isMagnifierEnabled]);

  useEffect(() => {
    if (!isOpen || !isMagnifierEnabled || !loupeState) return;
    const canvas = loupeCanvasRef.current;
    const img = imgRef.current;
    const wrap = stageWrapRef.current;
    if (!canvas || !img || !wrap || !natSize) return;

    const bounds = wrap.getBoundingClientRect();
    const dispW = Math.max(1, bounds.width);
    const dispH = Math.max(1, bounds.height);
    const natW = Math.max(1, img.naturalWidth || natSize.width);
    const natH = Math.max(1, img.naturalHeight || natSize.height);

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cw = Math.round(LOUPE_SIZE * dpr);
    const ch = Math.round(LOUPE_SIZE * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, cw, ch);

    const { pctX, pctY, tool } = loupeState;
    const natCenterX = (pctX / 100) * natW;
    const natCenterY = (pctY / 100) * natH;
    const halfSpanNatX = (LOUPE_SIZE / 2 / LOUPE_ZOOM) * (natW / dispW);
    const halfSpanNatY = (LOUPE_SIZE / 2 / LOUPE_ZOOM) * (natH / dispH);

    const wantedLeft = natCenterX - halfSpanNatX;
    const wantedTop = natCenterY - halfSpanNatY;
    const wantedW = halfSpanNatX * 2;
    const wantedH = halfSpanNatY * 2;

    const clampedLeft = Math.max(0, wantedLeft);
    const clampedTop = Math.max(0, wantedTop);
    const clampedRight = Math.min(natW, wantedLeft + wantedW);
    const clampedBottom = Math.min(natH, wantedTop + wantedH);

    if (clampedRight > clampedLeft && clampedBottom > clampedTop) {
      const dstX = ((clampedLeft - wantedLeft) / wantedW) * cw;
      const dstY = ((clampedTop - wantedTop) / wantedH) * ch;
      const dstW = ((clampedRight - clampedLeft) / wantedW) * cw;
      const dstH = ((clampedBottom - clampedTop) / wantedH) * ch;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        img,
        clampedLeft,
        clampedTop,
        clampedRight - clampedLeft,
        clampedBottom - clampedTop,
        dstX,
        dstY,
        dstW,
        dstH
      );
    }

    const pctToLoupePx = (px: number, py: number) => ({
      x: (((px - pctX) / 100) * dispW * LOUPE_ZOOM + LOUPE_SIZE / 2) * dpr,
      y: (((py - pctY) / 100) * dispH * LOUPE_ZOOM + LOUPE_SIZE / 2) * dpr,
    });

    if (tool === 'crop') {
      const tl = pctToLoupePx(activeRect.xPercent, activeRect.yPercent);
      const br = pctToLoupePx(
        activeRect.xPercent + activeRect.widthPercent,
        activeRect.yPercent + activeRect.heightPercent
      );
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, cw, ch);
      ctx.rect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
      ctx.fill('evenodd');

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.2 * dpr;
      ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.strokeStyle = '#0F5C6E';
      ctx.lineWidth = 1 * dpr;
      ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.restore();
    } else if (tool === 'straighten' && horizonDraft) {
      const refY = pctToLoupePx(pctX, horizonDraft.startPct.y).y;
      const p1 = pctToLoupePx(horizonDraft.startPct.x, horizonDraft.startPct.y);
      const p2 = pctToLoupePx(horizonDraft.endPct.x, horizonDraft.endPct.y);

      ctx.save();
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.moveTo(0, refY);
      ctx.lineTo(cw, refY);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3 * dpr;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.restore();
    } else if (tool === 'dewarp') {
      const meshDewarp = cloneBookDewarp(activeDewarpRaw);
      const steps = 16;
      const boundaryPts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= steps; i++) {
        const pt = evaluateDewarpGridPoint(meshDewarp, i / steps, 0);
        boundaryPts.push(pctToLoupePx(pt.x, pt.y));
      }
      for (let i = 1; i <= steps; i++) {
        const pt = evaluateDewarpGridPoint(meshDewarp, 1, i / steps);
        boundaryPts.push(pctToLoupePx(pt.x, pt.y));
      }
      for (let i = 1; i <= steps; i++) {
        const pt = evaluateDewarpGridPoint(meshDewarp, 1 - i / steps, 1);
        boundaryPts.push(pctToLoupePx(pt.x, pt.y));
      }
      for (let i = 1; i <= steps; i++) {
        const pt = evaluateDewarpGridPoint(meshDewarp, 0, 1 - i / steps);
        boundaryPts.push(pctToLoupePx(pt.x, pt.y));
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, cw, ch);
      if (boundaryPts.length > 0) {
        ctx.moveTo(boundaryPts[0].x, boundaryPts[0].y);
        for (let i = 1; i < boundaryPts.length; i++) {
          ctx.lineTo(boundaryPts[i].x, boundaryPts[i].y);
        }
        ctx.closePath();
      }
      ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
      ctx.fill('evenodd');

      ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
      ctx.lineWidth = 1 * dpr;
      for (const frac of [0.2, 0.4, 0.6, 0.8]) {
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const gp = evaluateDewarpGridPoint(meshDewarp, i / steps, frac);
          const lp = pctToLoupePx(gp.x, gp.y);
          if (i === 0) ctx.moveTo(lp.x, lp.y);
          else ctx.lineTo(lp.x, lp.y);
        }
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const gp = evaluateDewarpGridPoint(meshDewarp, frac, i / steps);
          const lp = pctToLoupePx(gp.x, gp.y);
          if (i === 0) ctx.moveTo(lp.x, lp.y);
          else ctx.lineTo(lp.x, lp.y);
        }
        ctx.stroke();
      }

      ctx.setLineDash([]);
      ctx.beginPath();
      if (boundaryPts.length > 0) {
        ctx.moveTo(boundaryPts[0].x, boundaryPts[0].y);
        for (let i = 1; i < boundaryPts.length; i++) {
          ctx.lineTo(boundaryPts[i].x, boundaryPts[i].y);
        }
        ctx.closePath();
      }
      ctx.strokeStyle = '#8B5CF6';
      ctx.lineWidth = 2.4 * dpr;
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1 * dpr;
      ctx.stroke();
      ctx.restore();
    }

    // Precision crosshair centered in the 3x zoom box
    const midX = cw / 2;
    const midY = ch / 2;
    const gap = 5.5 * dpr;
    const arm = 22 * dpr;
    const accent =
      tool === 'straighten' ? '#FBBF24' : tool === 'dewarp' ? '#A78BFA' : '#38BDF8';

    ctx.save();
    // Subtle full-span alignment guide hairlines
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(cw, midY);
    ctx.moveTo(midX, 0);
    ctx.lineTo(midX, ch);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(cw, midY);
    ctx.moveTo(midX, 0);
    ctx.lineTo(midX, ch);
    ctx.stroke();

    // Crisp crosshair arms leaving the exact center pixel clear
    const drawArm = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 3 * dpr;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    drawArm(midX - arm, midY, midX - gap, midY);
    drawArm(midX + gap, midY, midX + arm, midY);
    drawArm(midX, midY - arm, midX, midY - gap);
    drawArm(midX, midY + gap, midX, midY + arm);
    ctx.restore();
  }, [isOpen, isMagnifierEnabled, loupeState, sourceUrl, activeRect, horizonDraft, activeDewarpRaw, natSize]);

  const pixelSummary = useMemo(() => {
    if (!natSize) return null;
    const wPx = Math.max(1, Math.round((activeRect.widthPercent / 100) * natSize.width));
    const hPx = Math.max(1, Math.round((activeRect.heightPercent / 100) * natSize.height));
    return {
      wPx,
      hPx,
      natW: natSize.width,
      natH: natSize.height,
    };
  }, [activeRect.heightPercent, activeRect.widthPercent, natSize]);

  const editedPdfPageCount = useMemo(() => {
    if (sourceType !== 'pdf') return 0;
    const keys = new Set(Object.keys(draftPageCrops));
    if (isEssentiallyFullRect(displayRect)) {
      keys.delete(String(selectedPage));
    } else {
      keys.add(String(selectedPage));
    }
    return keys.size;
  }, [sourceType, draftPageCrops, displayRect, selectedPage]);

  if (!isOpen) return null;

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const el = e.currentTarget;
    const width = Math.max(1, el.naturalWidth || el.width || 1000);
    const height = Math.max(1, el.naturalHeight || el.height || 1000);
    setNatSize({ width, height });
    if (!thumbInitializedRef.current) {
      thumbInitializedRef.current = true;
      setThumbRect(computeCenteredSquareRect(width, height, 0.6));
    }
  };

  const applySquareDrag = (
    handle: DragHandle,
    dxPct: number,
    dyPct: number,
    start: ImageCropRect,
    originPct: { x: number; y: number },
    curPct: { x: number; y: number }
  ): ImageCropRect => {
    const natW = natSize?.width ?? 1000;
    const natH = natSize?.height ?? 1000;
    const minSidePx = Math.max(16, Math.round(Math.min(natW, natH) * 0.06));

    const startXPx = (start.xPercent / 100) * natW;
    const startYPx = (start.yPercent / 100) * natH;
    const startSidePx = Math.min((start.widthPercent / 100) * natW, (start.heightPercent / 100) * natH);

    if (handle === 'move') {
      const nextX = clamp(start.xPercent + dxPct, 0, 100 - start.widthPercent);
      const nextY = clamp(start.yPercent + dyPct, 0, 100 - start.heightPercent);
      return {
        ...start,
        xPercent: round2(nextX),
        yPercent: round2(nextY),
      };
    }

    if (handle === 'draw') {
      const ox = (originPct.x / 100) * natW;
      const oy = (originPct.y / 100) * natH;
      const cx = (curPct.x / 100) * natW;
      const cy = (curPct.y / 100) * natH;
      const signX = cx >= ox ? 1 : -1;
      const signY = cy >= oy ? 1 : -1;
      const maxX = signX > 0 ? natW - ox : ox;
      const maxY = signY > 0 ? natH - oy : oy;
      const rawSide = Math.max(Math.abs(cx - ox), Math.abs(cy - oy));
      const side = clamp(rawSide, minSidePx, Math.min(maxX, maxY));
      const xPx = signX > 0 ? ox : ox - side;
      const yPx = signY > 0 ? oy : oy - side;
      return {
        xPercent: round2((clamp(xPx, 0, natW - side) / natW) * 100),
        yPercent: round2((clamp(yPx, 0, natH - side) / natH) * 100),
        widthPercent: round2((side / natW) * 100),
        heightPercent: round2((side / natH) * 100),
      };
    }

    const dxPx = (dxPct / 100) * natW;
    const dyPx = (dyPct / 100) * natH;
    const rightPx = startXPx + startSidePx;
    const bottomPx = startYPx + startSidePx;

    let anchorX = startXPx;
    let anchorY = startYPx;
    let signX = 1;
    let signY = 1;
    let candidate = startSidePx;

    if (handle === 'nw') {
      anchorX = rightPx;
      anchorY = bottomPx;
      signX = -1;
      signY = -1;
      candidate = startSidePx + Math.max(-dxPx, -dyPx);
    } else if (handle === 'ne') {
      anchorX = startXPx;
      anchorY = bottomPx;
      signX = 1;
      signY = -1;
      candidate = startSidePx + Math.max(dxPx, -dyPx);
    } else if (handle === 'sw') {
      anchorX = rightPx;
      anchorY = startYPx;
      signX = -1;
      signY = 1;
      candidate = startSidePx + Math.max(-dxPx, dyPx);
    } else if (handle === 'se') {
      anchorX = startXPx;
      anchorY = startYPx;
      signX = 1;
      signY = 1;
      candidate = startSidePx + Math.max(dxPx, dyPx);
    } else if (handle === 'n') {
      anchorX = startXPx;
      anchorY = bottomPx;
      signX = 1;
      signY = -1;
      candidate = startSidePx - dyPx;
    } else if (handle === 's') {
      anchorX = startXPx;
      anchorY = startYPx;
      signX = 1;
      signY = 1;
      candidate = startSidePx + dyPx;
    } else if (handle === 'w') {
      anchorX = rightPx;
      anchorY = startYPx;
      signX = -1;
      signY = 1;
      candidate = startSidePx - dxPx;
    } else if (handle === 'e') {
      anchorX = startXPx;
      anchorY = startYPx;
      signX = 1;
      signY = 1;
      candidate = startSidePx + dxPx;
    }

    const maxAvailableX = signX > 0 ? natW - anchorX : anchorX;
    const maxAvailableY = signY > 0 ? natH - anchorY : anchorY;
    const side = clamp(candidate, minSidePx, Math.min(maxAvailableX, maxAvailableY));
    const nextXPx = signX > 0 ? anchorX : anchorX - side;
    const nextYPx = signY > 0 ? anchorY : anchorY - side;

    return {
      xPercent: round2((nextXPx / natW) * 100),
      yPercent: round2((nextYPx / natH) * 100),
      widthPercent: round2((side / natW) * 100),
      heightPercent: round2((side / natH) * 100),
    };
  };

  const applyFreeDrag = (
    handle: DragHandle,
    dxPct: number,
    dyPct: number,
    start: ImageCropRect,
    originPct: { x: number; y: number },
    curPct: { x: number; y: number }
  ): ImageCropRect => {
    const minPct = 5;

    if (handle === 'move') {
      return {
        ...start,
        xPercent: round2(clamp(start.xPercent + dxPct, 0, 100 - start.widthPercent)),
        yPercent: round2(clamp(start.yPercent + dyPct, 0, 100 - start.heightPercent)),
      };
    }

    if (handle === 'draw') {
      const left = clamp(Math.min(originPct.x, curPct.x), 0, 100 - minPct);
      const top = clamp(Math.min(originPct.y, curPct.y), 0, 100 - minPct);
      const right = clamp(Math.max(originPct.x, curPct.x), left + minPct, 100);
      const bottom = clamp(Math.max(originPct.y, curPct.y), top + minPct, 100);
      return {
        xPercent: round2(left),
        yPercent: round2(top),
        widthPercent: round2(right - left),
        heightPercent: round2(bottom - top),
      };
    }

    let left = start.xPercent;
    let top = start.yPercent;
    let right = start.xPercent + start.widthPercent;
    let bottom = start.yPercent + start.heightPercent;

    if (handle.includes('w')) {
      left = clamp(start.xPercent + dxPct, 0, right - minPct);
    }
    if (handle.includes('e')) {
      right = clamp(start.xPercent + start.widthPercent + dxPct, left + minPct, 100);
    }
    if (handle.includes('n')) {
      top = clamp(start.yPercent + dyPct, 0, bottom - minPct);
    }
    if (handle.includes('s')) {
      bottom = clamp(start.yPercent + start.heightPercent + dyPct, top + minPct, 100);
    }

    return {
      xPercent: round2(left),
      yPercent: round2(top),
      widthPercent: round2(right - left),
      heightPercent: round2(bottom - top),
    };
  };

  const getPointerPct = (clientX: number, clientY: number) => {
    const el = stageWrapRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    return {
      x: clamp(((clientX - rect.left) / w) * 100, 0, 100),
      y: clamp(((clientY - rect.top) / h) * 100, 0, 100),
    };
  };

  const computeHorizonMeasure = (
    startPct: { x: number; y: number },
    endPct: { x: number; y: number }
  ): { angleDeg: number; lengthPx: number } => {
    const wrap = stageWrapRef.current;
    const w = Math.max(1, wrap?.getBoundingClientRect().width ?? 100);
    const h = Math.max(1, wrap?.getBoundingClientRect().height ?? 100);
    const dxPx = ((endPct.x - startPct.x) / 100) * w;
    const dyPx = ((endPct.y - startPct.y) / 100) * h;
    const lengthPx = Math.hypot(dxPx, dyPx);
    let angleDeg = Math.atan2(dyPx, dxPx) * (180 / Math.PI);
    if (angleDeg > 90) angleDeg -= 180;
    if (angleDeg < -90) angleDeg += 180;
    return { angleDeg: round2(angleDeg), lengthPx };
  };

  const getCropHandlePoint = (
    handle: DragHandle,
    rect: ImageCropRect,
    curPct: { x: number; y: number }
  ): { x: number; y: number; label: string } => {
    switch (handle) {
      case 'nw':
        return { x: rect.xPercent, y: rect.yPercent, label: 'Top-Left' };
      case 'ne':
        return { x: rect.xPercent + rect.widthPercent, y: rect.yPercent, label: 'Top-Right' };
      case 'sw':
        return { x: rect.xPercent, y: rect.yPercent + rect.heightPercent, label: 'Bottom-Left' };
      case 'se':
        return {
          x: rect.xPercent + rect.widthPercent,
          y: rect.yPercent + rect.heightPercent,
          label: 'Bottom-Right',
        };
      case 'n':
        return {
          x: clamp(curPct.x, rect.xPercent, rect.xPercent + rect.widthPercent),
          y: rect.yPercent,
          label: 'Top Edge',
        };
      case 's':
        return {
          x: clamp(curPct.x, rect.xPercent, rect.xPercent + rect.widthPercent),
          y: rect.yPercent + rect.heightPercent,
          label: 'Bottom Edge',
        };
      case 'w':
        return {
          x: rect.xPercent,
          y: clamp(curPct.y, rect.yPercent, rect.yPercent + rect.heightPercent),
          label: 'Left Edge',
        };
      case 'e':
        return {
          x: rect.xPercent + rect.widthPercent,
          y: clamp(curPct.y, rect.yPercent, rect.yPercent + rect.heightPercent),
          label: 'Right Edge',
        };
      default:
        return { x: curPct.x, y: curPct.y, label: 'Crop' };
    }
  };

  const getDewarpHandlePoint = (
    handle: DewarpHandle,
    dewarp: BookDewarpConfig
  ): { x: number; y: number; label: string } => {
    switch (handle) {
      case 'tl':
        return { x: dewarp.tl.x, y: dewarp.tl.y, label: 'TL Corner' };
      case 'tr':
        return { x: dewarp.tr.x, y: dewarp.tr.y, label: 'TR Corner' };
      case 'br':
        return { x: dewarp.br.x, y: dewarp.br.y, label: 'BR Corner' };
      case 'bl':
        return { x: dewarp.bl.x, y: dewarp.bl.y, label: 'BL Corner' };
      case 'topCurve':
        return { ...evaluateDewarpGridPoint(dewarp, 0.5, 0), label: 'Top Curve' };
      case 'bottomCurve':
        return { ...evaluateDewarpGridPoint(dewarp, 0.5, 1), label: 'Bottom Curve' };
      case 'leftCurve':
        return { ...evaluateDewarpGridPoint(dewarp, 0, 0.5), label: 'Left Curve' };
      case 'rightCurve':
        return { ...evaluateDewarpGridPoint(dewarp, 1, 0.5), label: 'Right Curve' };
    }
  };

  const startDewarpDrag = (handle: DewarpHandle, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const wrap = stageWrapRef.current;
    if (!wrap) return;
    wrap.setPointerCapture(e.pointerId);
    const startPct = getPointerPct(e.clientX, e.clientY);
    const currentDewarp = cloneBookDewarp(activeDewarpRaw);
    const pt = getDewarpHandlePoint(handle, currentDewarp);
    dewarpDragRef.current = {
      handle,
      startPct,
      startDewarp: currentDewarp,
      startRect: cloneCropRect(activeRect),
    };
    if (isMagnifierEnabled) {
      setLoupeState({
        pctX: clamp(pt.x, 0, 100),
        pctY: clamp(pt.y, 0, 100),
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
        tool: 'dewarp',
        label: pt.label,
      });
    } else {
      setLoupeState(null);
    }
  };

  const applyDewarpUpdate = (nextDewarp: BookDewarpConfig | null) => {
    const cleaned = nextDewarp && isDewarpActive(nextDewarp) ? nextDewarp : null;
    const updater = (prev: ImageCropRect): ImageCropRect => ({
      ...prev,
      dewarp: cleaned,
    });
    if (mode === 'capture') {
      setCaptureRect(updater);
    } else {
      setDisplayRect(updater);
    }
  };

  const startDrag = (handle: DragHandle, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const wrap = stageWrapRef.current;
    if (!wrap) return;
    wrap.setPointerCapture(e.pointerId);
    const originPct = getPointerPct(e.clientX, e.clientY);

    if (supportsStraighten && displayTool === 'dewarp') {
      return;
    }

    if (supportsStraighten && displayTool === 'straighten') {
      horizonOriginRef.current = { xPct: originPct.x, yPct: originPct.y };
      setHorizonDraft({
        startPct: originPct,
        endPct: originPct,
        angleDeg: 0,
        lengthPx: 0,
      });
      if (isMagnifierEnabled) {
        setLoupeState({
          pctX: originPct.x,
          pctY: originPct.y,
          clientX: e.clientX,
          clientY: e.clientY,
          pointerType: e.pointerType,
          tool: 'straighten',
          label: '0.0°',
        });
      } else {
        setLoupeState(null);
      }
      return;
    }

    dragSessionRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: activeRect,
      drawOriginPct: originPct,
    };

    if (handle === 'move' || !isMagnifierEnabled) {
      setLoupeState(null);
    } else {
      const pt = getCropHandlePoint(handle, activeRect, originPct);
      setLoupeState({
        pctX: pt.x,
        pctY: pt.y,
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
        tool: 'crop',
        label: pt.label,
      });
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const curPct = getPointerPct(e.clientX, e.clientY);

    if (supportsStraighten && displayTool === 'dewarp' && dewarpDragRef.current) {
      const drag = dewarpDragRef.current;
      const dxPct = curPct.x - drag.startPct.x;
      const dyPct = curPct.y - drag.startPct.y;
      const next = cloneBookDewarp(drag.startDewarp);

      if (drag.handle === 'tl' || drag.handle === 'tr' || drag.handle === 'br' || drag.handle === 'bl') {
        next[drag.handle] = {
          x: round2(clamp(curPct.x, 0, 100)),
          y: round2(clamp(curPct.y, 0, 100)),
        };
      } else if (drag.handle === 'topCurve' || drag.handle === 'bottomCurve') {
        const leftSpan = Math.hypot(next.bl.x - next.tl.x, next.bl.y - next.tl.y);
        const rightSpan = Math.hypot(next.br.x - next.tr.x, next.br.y - next.tr.y);
        const avgH = Math.max(15, (leftSpan + rightSpan) / 2);
        const deltaCurve = (dyPct / avgH) * 100;
        next[drag.handle] = round2(clamp(drag.startDewarp[drag.handle] + deltaCurve, -30, 30));
      } else {
        const topSpan = Math.hypot(next.tr.x - next.tl.x, next.tr.y - next.tl.y);
        const bottomSpan = Math.hypot(next.br.x - next.bl.x, next.br.y - next.bl.y);
        const avgW = Math.max(15, (topSpan + bottomSpan) / 2);
        const deltaCurve = (dxPct / avgW) * 100;
        next[drag.handle] = round2(clamp(drag.startDewarp[drag.handle] + deltaCurve, -30, 30));
      }

      const cleanedNext = isDewarpActive(next) ? next : null;
      drag.latestDewarp = cleanedNext;
      applyDewarpUpdate(cleanedNext);
      if (isMagnifierEnabled) {
        const pt = getDewarpHandlePoint(drag.handle, next);
        setLoupeState({
          pctX: clamp(pt.x, 0, 100),
          pctY: clamp(pt.y, 0, 100),
          clientX: e.clientX,
          clientY: e.clientY,
          pointerType: e.pointerType,
          tool: 'dewarp',
          label: pt.label,
        });
      }
      return;
    }

    if (supportsStraighten && displayTool === 'straighten' && horizonOriginRef.current) {
      const origin = { x: horizonOriginRef.current.xPct, y: horizonOriginRef.current.yPct };
      const { angleDeg, lengthPx } = computeHorizonMeasure(origin, curPct);
      setHorizonDraft({
        startPct: origin,
        endPct: curPct,
        angleDeg,
        lengthPx,
      });
      if (isMagnifierEnabled) {
        setLoupeState({
          pctX: curPct.x,
          pctY: curPct.y,
          clientX: e.clientX,
          clientY: e.clientY,
          pointerType: e.pointerType,
          tool: 'straighten',
          label: `${angleDeg > 0 ? '+' : ''}${angleDeg.toFixed(1)}°`,
        });
      }
      return;
    }

    const session = dragSessionRef.current;
    const wrap = stageWrapRef.current;
    if (session && wrap) {
      const bounds = wrap.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;

      const dxPct = ((e.clientX - session.startX) / bounds.width) * 100;
      const dyPct = ((e.clientY - session.startY) / bounds.height) * 100;

      const nextRect =
        mode === 'thumbnail'
          ? applySquareDrag(
              session.handle,
              dxPct,
              dyPct,
              session.startRect,
              session.drawOriginPct,
              curPct
            )
          : {
              ...applyFreeDrag(
                session.handle,
                dxPct,
                dyPct,
                session.startRect,
                session.drawOriginPct,
                curPct
              ),
              rotationDeg: rotationDeg,
              rotate90: activeRotate90,
              flipHorizontal: activeFlipHorizontal,
              flipVertical: activeFlipVertical,
              dewarp: activeDewarpRaw,
            };

      session.latestRect = nextRect;
      setActiveRect(nextRect);

      if (session.handle === 'move' || !isMagnifierEnabled) {
        setLoupeState(null);
      } else {
        const pt = getCropHandlePoint(session.handle, nextRect, curPct);
        setLoupeState({
          pctX: pt.x,
          pctY: pt.y,
          clientX: e.clientX,
          clientY: e.clientY,
          pointerType: e.pointerType,
          tool: 'crop',
          label: pt.label,
        });
      }
      return;
    }

    // Hover precision loupe for mouse/pen before pressing down
    if (e.pointerType === 'touch' || !isMagnifierEnabled) {
      return;
    }

    if (supportsStraighten && displayTool === 'straighten') {
      setLoupeState({
        pctX: curPct.x,
        pctY: curPct.y,
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
        tool: 'straighten',
        label: 'Level',
      });
      return;
    }

    if (supportsStraighten && displayTool === 'dewarp') {
      const targetEl = e.target as HTMLElement | null;
      const dewarpBtn = targetEl?.closest('[data-dewarp-handle]') as HTMLElement | null;
      const handleKey = dewarpBtn?.getAttribute('data-dewarp-handle') as DewarpHandle | null;
      if (handleKey) {
        const pt = getDewarpHandlePoint(handleKey, cloneBookDewarp(activeDewarpRaw));
        setLoupeState({
          pctX: clamp(pt.x, 0, 100),
          pctY: clamp(pt.y, 0, 100),
          clientX: e.clientX,
          clientY: e.clientY,
          pointerType: e.pointerType,
          tool: 'dewarp',
          label: pt.label,
        });
      } else {
        setLoupeState({
          pctX: curPct.x,
          pctY: curPct.y,
          clientX: e.clientX,
          clientY: e.clientY,
          pointerType: e.pointerType,
          tool: 'dewarp',
          label: 'Dewarp',
        });
      }
      return;
    }

    const targetEl = e.target as HTMLElement | null;
    const cropHandleEl = targetEl?.closest('[data-crop-handle]') as HTMLElement | null;
    const cropHandleKey = cropHandleEl?.getAttribute('data-crop-handle') as DragHandle | null;
    if (cropHandleKey) {
      const pt = getCropHandlePoint(cropHandleKey, activeRect, curPct);
      setLoupeState({
        pctX: pt.x,
        pctY: pt.y,
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
        tool: 'crop',
        label: pt.label,
      });
      return;
    }

    const insideMoveFrame = Boolean(targetEl?.closest('[data-crop-frame]'));
    if (insideMoveFrame) {
      setLoupeState(null);
      return;
    }

    setLoupeState({
      pctX: curPct.x,
      pctY: curPct.y,
      clientX: e.clientX,
      clientY: e.clientY,
      pointerType: e.pointerType,
      tool: 'crop',
      label: 'Crop',
    });
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      setLoupeState(null);
    }

    if (dewarpDragRef.current) {
      const finishedDewarp = dewarpDragRef.current;
      dewarpDragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const finalDewarp =
        finishedDewarp.latestDewarp !== undefined ? finishedDewarp.latestDewarp : activeDewarpRaw;
      if (!areDewarpsEqual(finishedDewarp.startRect.dewarp, finalDewarp)) {
        pushUndoSnapshot(undoKey, finishedDewarp.startRect);
      }
      return;
    }

    if (supportsStraighten && displayTool === 'straighten' && horizonOriginRef.current) {
      const origin = { x: horizonOriginRef.current.xPct, y: horizonOriginRef.current.yPct };
      horizonOriginRef.current = null;
      const curPct = getPointerPct(e.clientX, e.clientY);
      const { angleDeg, lengthPx } = computeHorizonMeasure(origin, curPct);
      setHorizonDraft(null);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (lengthPx >= 12) {
        const currentForMode = mode === 'capture' ? captureRect : displayRect;
        pushUndoSnapshot(undoKey, currentForMode);
        const applyAngle = (prev: ImageCropRect): ImageCropRect => {
          const nextRot = clamp(round2((prev.rotationDeg ?? 0) - angleDeg), -45, 45);
          return {
            ...prev,
            rotationDeg: Math.abs(nextRot) < 0.05 ? 0 : nextRot,
          };
        };
        if (mode === 'capture') {
          setCaptureRect(applyAngle);
        } else {
          setDisplayRect(applyAngle);
        }
        setDisplayTool('crop');
      }
      return;
    }

    const finishedSession = dragSessionRef.current;
    if (!finishedSession) return;
    dragSessionRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const endRect = finishedSession.latestRect ?? activeRect;
    const s = finishedSession.startRect;
    const changed =
      Math.abs(endRect.xPercent - s.xPercent) >= 0.05 ||
      Math.abs(endRect.yPercent - s.yPercent) >= 0.05 ||
      Math.abs(endRect.widthPercent - s.widthPercent) >= 0.05 ||
      Math.abs(endRect.heightPercent - s.heightPercent) >= 0.05;
    if (changed) {
      pushUndoSnapshot(undoKey, s);
    }
  };

  const buildMergedPageCrops = (): Record<string, ImageCropRect> => {
    const merged: Record<string, ImageCropRect> = { ...draftPageCrops };
    if (isEssentiallyFullRect(displayRect)) {
      delete merged[String(selectedPage)];
    } else {
      merged[String(selectedPage)] = cloneCropRect(displayRect);
    }
    return merged;
  };

  const handleSelectPdfPage = (nextPage: number) => {
    if (sourceType !== 'pdf' || isSaving) return;
    const clamped = Math.max(1, Math.min(detectedPageCount, nextPage));
    if (clamped === selectedPage) return;

    const merged = buildMergedPageCrops();
    setDraftPageCrops(merged);
    const nextRect = merged[String(clamped)];
    setDisplayRect(nextRect ? cloneCropRect(nextRect) : { ...FULL_RECT });
    if (!captureNameEditedRef.current) {
      setCaptureName(buildDefaultCaptureName(patternName, sourceType, clamped));
    }
    setHorizonDraft(null);
    setNatSize(null);
    thumbInitializedRef.current = false;
    setSelectedPage(clamped);
  };

  const handleConfirm = async () => {
    if (isSaving || !activeBuffer) return;
    if (mode === 'capture') {
      const cleanedName = captureName.trim();
      if (!cleanedName) {
        setError('Please enter a name for the new pattern.');
        return;
      }
      if (!onCreatePatternFromCapture) return;
      setIsSaving(true);
      setError(null);
      try {
        const { bytes } = await cropImageBufferToPngBytes(activeBuffer, activeMime, captureRect);
        const pngBuffer = bytes.slice().buffer;
        const thumbnailDataUrl = captureUseThumbnail
          ? await cropImageBufferToThumbnailDataUrl(activeBuffer, activeMime, captureRect, 160)
          : null;
        await onCreatePatternFromCapture({
          name: cleanedName,
          fileData: pngBuffer,
          thumbnailDataUrl,
          isPublic: captureIsPublic,
          openAfterCreate: captureOpenImmediately,
        });
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to create pattern from selection.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      if (mode === 'display') {
        const nextCrop = isEssentiallyFullRect(displayRect) ? null : displayRect;
        if (sourceType === 'pdf' && onApplyPdfPageCrops) {
          const merged = buildMergedPageCrops();
          await onApplyPdfPageCrops(Object.keys(merged).length > 0 ? merged : null, selectedPage);
        } else {
          await onApplyDisplayCrop(nextCrop);
        }
        if (canSaveThumbnail && alsoUpdateThumbnail) {
          const thumbDataUrl = await cropImageBufferToThumbnailDataUrl(
            activeBuffer,
            activeMime,
            nextCrop || FULL_RECT,
            160
          );
          await onSaveThumbnail(thumbDataUrl);
        }
      } else {
        const thumbDataUrl = await cropImageBufferToThumbnailDataUrl(
          activeBuffer,
          activeMime,
          thumbRect,
          160
        );
        if (sourceType === 'pdf' && onSavePdfPageThumbnail) {
          await onSavePdfPageThumbnail(selectedPage, thumbDataUrl, pinPdfPageToBar);
          if (canSaveThumbnail && alsoSetPdfCoverThumb) {
            await onSaveThumbnail(thumbDataUrl);
          }
        } else {
          await onSaveThumbnail(thumbDataUrl);
        }
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save selection.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyClip = async () => {
    if (isSaving || !activeBuffer || !onCopyClipFromCapture) return;
    setIsSaving(true);
    setError(null);
    try {
      const { bytes, width, height } = await cropImageBufferToPngBytes(
        activeBuffer,
        activeMime,
        captureRect
      );
      onCopyClipFromCapture({
        sourcePageNumber: sourceType === 'pdf' ? selectedPage : 1,
        fileData: bytes.slice().buffer,
        width,
        height,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to copy selected region.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    pushUndoSnapshot(undoKey, activeRect);
    if (mode === 'display') {
      setDisplayRect({ ...FULL_RECT });
      if (sourceType === 'pdf') {
        setDraftPageCrops((prev) => {
          const copy = { ...prev };
          delete copy[String(selectedPage)];
          return copy;
        });
      }
    } else if (mode === 'capture') {
      setCaptureRect({ ...DEFAULT_CAPTURE_RECT });
    } else if (natSize) {
      setThumbRect(computeCenteredSquareRect(natSize.width, natSize.height, 0.6));
    }
  };

  const handleResetAllPdfPages = () => {
    for (const [pageKey, pageRect] of Object.entries(draftPageCrops)) {
      if (Number(pageKey) !== selectedPage && pageRect && !isEssentiallyFullRect(pageRect)) {
        pushUndoSnapshot(`display:${pageKey}`, pageRect);
      }
    }
    if (!isEssentiallyFullRect(displayRect)) {
      pushUndoSnapshot(undoKey, displayRect);
    }
    setDraftPageCrops({});
    setDisplayRect({ ...FULL_RECT });
  };

  const handleOrientationAction = (action: 'flipH' | 'flipV' | 'rotate90') => {
    if (!supportsStraighten || isSaving || isRenderingPage || !activeBuffer) return;
    pushUndoSnapshot(undoKey, activeRect);
    setHorizonDraft(null);
    setLoupeState(null);
    if (mode === 'capture') {
      setCaptureRect((prev) => applyOrientationTransformToRect(prev, action));
    } else {
      setDisplayRect((prev) => applyOrientationTransformToRect(prev, action));
    }
  };

  const handleSwitchMode = (nextMode: ImageCropMode) => {
    setMode(nextMode);
    setError(null);
    if (nextMode === 'thumbnail') {
      setDisplayTool('crop');
      setHorizonDraft(null);
      if (natSize && !thumbInitializedRef.current) {
        thumbInitializedRef.current = true;
        setThumbRect(computeCenteredSquareRect(natSize.width, natSize.height, 0.6));
      }
    }
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-50 h-full w-full flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-2 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-crop-modal-title"
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        className="w-full max-w-[min(56rem,100%)] max-h-[min(88dvh,100%)] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-2.5 sm:py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Crop className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="image-crop-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                {mode === 'display'
                  ? sourceType === 'pdf'
                    ? `Crop & Straighten PDF Page ${selectedPage}`
                    : 'Crop Pattern Image Borders'
                  : mode === 'capture'
                  ? sourceType === 'pdf'
                    ? `Capture New Pattern from PDF Page ${selectedPage}`
                    : 'Capture New Pattern from Selection'
                  : sourceType === 'pdf'
                  ? `Select Thumbnail from PDF Page ${selectedPage}`
                  : 'Select Pattern Thumbnail'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {patternName}
                {sourceType === 'pdf' ? ` · Page ${selectedPage} of ${detectedPageCount}` : ''}
                {pixelSummary
                  ? ` · Selection: ${pixelSummary.wPx} × ${pixelSummary.hPx} px (of ${pixelSummary.natW} × ${pixelSummary.natH} px)`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Close image crop dialog"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher, PDF Page Selector & Instructions */}
        <div className="px-4 sm:px-5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="inline-flex flex-wrap max-w-full rounded-lg bg-slate-200/75 dark:bg-slate-800 p-0.5 text-xs gap-0.5">
              <button
                type="button"
                onClick={() => handleSwitchMode('display')}
                className={`px-3 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  mode === 'display'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{sourceType === 'pdf' ? 'Crop & Level Page' : 'Crop Pattern Display'}</span>
              </button>

              {(onCreatePatternFromCapture || onCopyClipFromCapture) && (
                <button
                  type="button"
                  onClick={() => handleSwitchMode('capture')}
                  className={`px-3 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    mode === 'capture'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Capture / Copy</span>
                </button>
              )}

              {canOpenThumbnailTab && (
                <button
                  type="button"
                  onClick={() => handleSwitchMode('thumbnail')}
                  className={`px-3 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    mode === 'thumbnail'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{sourceType === 'pdf' ? 'Thumbnail from Page' : 'Thumbnail from Image'}</span>
                </button>
              )}
            </div>

            {sourceType === 'pdf' && (
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-xs">
                <button
                  type="button"
                  disabled={selectedPage <= 1 || isRenderingPage}
                  onClick={() => handleSelectPdfPage(selectedPage - 1)}
                  aria-label="Previous PDF page"
                  className="w-7 h-7 flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  Page {selectedPage} / {detectedPageCount}
                </span>
                <button
                  type="button"
                  disabled={selectedPage >= detectedPageCount || isRenderingPage}
                  onClick={() => handleSelectPdfPage(selectedPage + 1)}
                  aria-label="Next PDF page"
                  className="w-7 h-7 flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {supportsStraighten && (
              <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-xs gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setDisplayTool('crop');
                    setHorizonDraft(null);
                  }}
                  aria-pressed={displayTool === 'crop'}
                  className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    displayTool === 'crop'
                      ? 'bg-[#0F5C6E] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{mode === 'capture' ? 'Capture Box' : 'Crop Box'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayTool('straighten')}
                  aria-pressed={displayTool === 'straighten'}
                  title="Draw a line along a row or edge that should be horizontal"
                  className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    displayTool === 'straighten'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Ruler className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Straighten Line</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDisplayTool('dewarp');
                    setHorizonDraft(null);
                  }}
                  aria-pressed={displayTool === 'dewarp'}
                  title="Fix perspective tilt and curved book-spine distortion using 4 corners and edge curves"
                  className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    displayTool === 'dewarp'
                      ? 'bg-violet-600 text-white'
                      : hasActiveDewarp
                      ? 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Book Dewarp</span>
                </button>
              </div>
            )}

            {supportsStraighten && (
              <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-xs gap-0.5">
                <button
                  type="button"
                  disabled={isSaving || isRenderingPage || !activeBuffer}
                  onClick={() => handleOrientationAction('flipH')}
                  aria-pressed={activeFlipHorizontal}
                  title="Flip page horizontally before cropping"
                  className={`px-2 py-1 rounded-md font-medium inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    activeFlipHorizontal
                      ? 'bg-[#0F5C6E]/12 text-[#0F5C6E] dark:bg-sky-500/20 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Flip Horizontal</span>
                </button>
                <button
                  type="button"
                  disabled={isSaving || isRenderingPage || !activeBuffer}
                  onClick={() => handleOrientationAction('flipV')}
                  aria-pressed={activeFlipVertical}
                  title="Flip page vertically before cropping"
                  className={`px-2 py-1 rounded-md font-medium inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    activeFlipVertical
                      ? 'bg-[#0F5C6E]/12 text-[#0F5C6E] dark:bg-sky-500/20 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <FlipVertical2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Flip Vertical</span>
                </button>
                <button
                  type="button"
                  disabled={isSaving || isRenderingPage || !activeBuffer}
                  onClick={() => handleOrientationAction('rotate90')}
                  title="Rotate page 90 degrees clockwise before cropping"
                  className={`px-2 py-1 rounded-md font-medium inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    activeRotate90 !== 0
                      ? 'bg-[#0F5C6E]/12 text-[#0F5C6E] dark:bg-sky-500/20 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{activeRotate90 !== 0 ? `Rotate 90° (${activeRotate90}°)` : 'Rotate 90°'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <label
              title="Show a 3x magnified precision view around your cursor while picking crop, straighten, or dewarp points"
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={isMagnifierEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setIsMagnifierEnabled(next);
                  if (!next) {
                    setLoupeState(null);
                  }
                }}
                className="w-3.5 h-3.5 accent-[#0F5C6E] cursor-pointer"
              />
              <ZoomIn className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span>3× Magnifier</span>
            </label>

            <button
              type="button"
              disabled={!canUndo || isSaving}
              onClick={handleUndo}
              title={
                sourceType === 'pdf'
                  ? `Undo last adjustment on PDF page ${selectedPage} (Ctrl+Z)`
                  : 'Undo last crop or straighten adjustment (Ctrl+Z)'
              }
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{sourceType === 'pdf' ? `Undo Page ${selectedPage}` : 'Undo'}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {mode === 'display'
                  ? sourceType === 'pdf'
                    ? 'Reset Page'
                    : 'Reset Full Image'
                  : mode === 'capture'
                  ? 'Reset Box'
                  : 'Center Square'}
              </span>
            </button>
          </div>
        </div>

        {/* Interactive Image Selection Stage */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden bg-slate-100 dark:bg-slate-950">
          <div className="shrink-0 md:shrink md:flex-1 md:min-w-0 md:min-h-0 p-3 sm:p-5 flex overflow-auto">
            {sourceUrl && !isRenderingPage ? (
              <div
                ref={stageWrapRef}
                onPointerDown={(e) => startDrag('draw', e)}
                onPointerMove={handleStagePointerMove}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
                onPointerLeave={() => {
                  if (!dragSessionRef.current && !dewarpDragRef.current && !horizonOriginRef.current) {
                    setLoupeState(null);
                  }
                }}
                style={{ touchAction: 'none' }}
                className={`relative inline-block m-auto max-w-full overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700 bg-white shadow-sm select-none ${
                  supportsStraighten && displayTool === 'dewarp' ? 'cursor-default' : 'cursor-crosshair'
                }`}
              >
                <img
                  ref={imgRef}
                  src={sourceUrl}
                  alt={`Source image for ${patternName}`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onLoad={handleImageLoad}
                  className="block max-w-full max-h-[34dvh] md:max-h-[max(140px,min(48dvh,calc(88dvh-15rem)))] w-auto h-auto pointer-events-none"
                />

                {/* Selected Crop Frame with Dimmed Outside Scrim (hidden while editing Book Dewarp mesh) */}
                {!(supportsStraighten && displayTool === 'dewarp') && (
                <div
                  data-crop-frame="true"
                  onPointerDown={
                    supportsStraighten && displayTool === 'straighten'
                      ? undefined
                      : (e) => startDrag('move', e)
                  }
                  style={{
                    left: `${activeRect.xPercent}%`,
                    top: `${activeRect.yPercent}%`,
                    width: `${activeRect.widthPercent}%`,
                    height: `${activeRect.heightPercent}%`,
                    boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.56)',
                  }}
                  className={`absolute border-2 border-white shadow-sm ${
                    supportsStraighten && displayTool === 'straighten'
                      ? 'pointer-events-none opacity-65'
                      : 'cursor-move'
                  }`}
                >
                  {/* Alignment Rule-of-Thirds Gridlines */}
                  <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute left-1/3 top-0 bottom-0 border-l border-white/35" />
                    <div className="absolute left-2/3 top-0 bottom-0 border-l border-white/35" />
                    <div className="absolute top-1/3 left-0 right-0 border-t border-white/35" />
                    <div className="absolute top-2/3 left-0 right-0 border-t border-white/35" />
                  </div>

                  {!(supportsStraighten && displayTool === 'straighten') && (
                    <>
                      {/* Corner Resize Handles */}
                      <button
                        type="button"
                        data-crop-handle="nw"
                        aria-label="Resize top-left corner"
                        onPointerDown={(e) => startDrag('nw', e)}
                        className="absolute -top-2 -left-2 w-4 h-4 rounded-full bg-[#0F5C6E] border-2 border-white shadow cursor-nwse-resize"
                      />
                      <button
                        type="button"
                        data-crop-handle="ne"
                        aria-label="Resize top-right corner"
                        onPointerDown={(e) => startDrag('ne', e)}
                        className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-[#0F5C6E] border-2 border-white shadow cursor-nesw-resize"
                      />
                      <button
                        type="button"
                        data-crop-handle="sw"
                        aria-label="Resize bottom-left corner"
                        onPointerDown={(e) => startDrag('sw', e)}
                        className="absolute -bottom-2 -left-2 w-4 h-4 rounded-full bg-[#0F5C6E] border-2 border-white shadow cursor-nesw-resize"
                      />
                      <button
                        type="button"
                        data-crop-handle="se"
                        aria-label="Resize bottom-right corner"
                        onPointerDown={(e) => startDrag('se', e)}
                        className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-[#0F5C6E] border-2 border-white shadow cursor-nwse-resize"
                      />

                      {/* Edge Resize Handles */}
                      <button
                        type="button"
                        data-crop-handle="n"
                        aria-label="Resize top edge"
                        onPointerDown={(e) => startDrag('n', e)}
                        className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-6 h-3 rounded-full bg-white border border-slate-500 shadow cursor-ns-resize"
                      />
                      <button
                        type="button"
                        data-crop-handle="s"
                        aria-label="Resize bottom edge"
                        onPointerDown={(e) => startDrag('s', e)}
                        className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-6 h-3 rounded-full bg-white border border-slate-500 shadow cursor-ns-resize"
                      />
                      <button
                        type="button"
                        data-crop-handle="w"
                        aria-label="Resize left edge"
                        onPointerDown={(e) => startDrag('w', e)}
                        className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-3 h-6 rounded-full bg-white border border-slate-500 shadow cursor-ew-resize"
                      />
                      <button
                        type="button"
                        data-crop-handle="e"
                        aria-label="Resize right edge"
                        onPointerDown={(e) => startDrag('e', e)}
                        className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-3 h-6 rounded-full bg-white border border-slate-500 shadow cursor-ew-resize"
                      />
                    </>
                  )}
                </div>
                )}

                {/* Book-Scan Perspective & Spine Curve Dewarp Mesh Overlay */}
                {supportsStraighten && displayTool === 'dewarp' && (() => {
                  const meshDewarp = cloneBookDewarp(activeDewarpRaw);
                  const mesh = buildDewarpMeshSvgData(meshDewarp);
                  return (
                    <>
                      <svg
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full pointer-events-none z-20"
                      >
                        <path
                          d={`M 0 0 H 100 V 100 H 0 Z ${mesh.quadPath}`}
                          fill="rgba(15, 23, 42, 0.52)"
                          fillRule="evenodd"
                        />
                        {mesh.gridPaths.map((d, idx) => (
                          <path
                            key={idx}
                            d={d}
                            fill="none"
                            stroke="rgba(255,255,255,0.6)"
                            strokeWidth="0.4"
                            strokeDasharray="1.4 1.2"
                          />
                        ))}
                        <path
                          d={mesh.quadPath}
                          fill="none"
                          stroke="#8B5CF6"
                          strokeWidth="0.9"
                        />
                        <path
                          d={mesh.quadPath}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="0.35"
                        />
                      </svg>

                      {/* 4 Draggable Corner Pins */}
                      {(
                        [
                          { key: 'tl', label: 'Top-left corner', pt: meshDewarp.tl },
                          { key: 'tr', label: 'Top-right corner', pt: meshDewarp.tr },
                          { key: 'br', label: 'Bottom-right corner', pt: meshDewarp.br },
                          { key: 'bl', label: 'Bottom-left corner', pt: meshDewarp.bl },
                        ] as const
                      ).map((corner) => (
                        <button
                          key={corner.key}
                          type="button"
                          data-dewarp-handle={corner.key}
                          aria-label={`Drag ${corner.label}`}
                          onPointerDown={(e) => startDewarpDrag(corner.key, e)}
                          style={{
                            left: `${clamp(corner.pt.x, 1, 99)}%`,
                            top: `${clamp(corner.pt.y, 1, 99)}%`,
                          }}
                          className="absolute z-30 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-violet-600 border-2 border-white shadow-md cursor-grab active:cursor-grabbing flex items-center justify-center"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        </button>
                      ))}

                      {/* 4 Draggable Edge Curve Midpoint Handles */}
                      {(
                        [
                          { key: 'topCurve', label: 'Top edge bow', pt: mesh.topMid, cursor: 'ns-resize' },
                          { key: 'bottomCurve', label: 'Bottom edge bow', pt: mesh.bottomMid, cursor: 'ns-resize' },
                          { key: 'leftCurve', label: 'Left edge spine curve', pt: mesh.leftMid, cursor: 'ew-resize' },
                          { key: 'rightCurve', label: 'Right edge spine curve', pt: mesh.rightMid, cursor: 'ew-resize' },
                        ] as const
                      ).map((edge) => (
                        <button
                          key={edge.key}
                          type="button"
                          data-dewarp-handle={edge.key}
                          aria-label={`Adjust ${edge.label}`}
                          onPointerDown={(e) => startDewarpDrag(edge.key, e)}
                          style={{
                            left: `${clamp(edge.pt.x, 2, 98)}%`,
                            top: `${clamp(edge.pt.y, 2, 98)}%`,
                            cursor: edge.cursor,
                          }}
                          className="absolute z-30 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rotate-45 rounded-xs bg-amber-500 border-2 border-white shadow-md"
                        />
                      ))}
                    </>
                  );
                })()}

                {/* Drawn Straighten Horizon Line Overlay */}
                {supportsStraighten && horizonDraft && (
                  <>
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none z-20"
                    >
                      <line
                        x1={0}
                        y1={horizonDraft.startPct.y}
                        x2={100}
                        y2={horizonDraft.startPct.y}
                        stroke="rgba(255,255,255,0.65)"
                        strokeWidth="0.4"
                        strokeDasharray="1.5 1.5"
                      />
                      <line
                        x1={horizonDraft.startPct.x}
                        y1={horizonDraft.startPct.y}
                        x2={horizonDraft.endPct.x}
                        y2={horizonDraft.endPct.y}
                        stroke="#FFFFFF"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                      <line
                        x1={horizonDraft.startPct.x}
                        y1={horizonDraft.startPct.y}
                        x2={horizonDraft.endPct.x}
                        y2={horizonDraft.endPct.y}
                        stroke="#D97706"
                        strokeWidth="0.7"
                        strokeLinecap="round"
                      />
                    </svg>
                    <div
                      style={{
                        left: `${Math.min(78, Math.max(22, (horizonDraft.startPct.x + horizonDraft.endPct.x) / 2))}%`,
                        top: `${Math.max(8, Math.min(90, (horizonDraft.startPct.y + horizonDraft.endPct.y) / 2 - 6))}%`,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-full pointer-events-none z-30 rounded-lg bg-slate-900/90 text-white px-2.5 py-1 text-[11px] font-mono-tabular font-semibold shadow-lg whitespace-nowrap"
                    >
                      Tilt {horizonDraft.angleDeg > 0 ? '+' : ''}
                      {horizonDraft.angleDeg.toFixed(1)}° → Level {(-horizonDraft.angleDeg) > 0 ? '+' : ''}
                      {(-horizonDraft.angleDeg).toFixed(1)}°
                    </div>
                  </>
                )}
              </div>
            ) : error && !isRenderingPage ? (
              <p className="m-auto text-xs text-red-600 dark:text-red-400 text-center max-w-sm">
                {error}
              </p>
            ) : (
              <p className="m-auto text-xs text-slate-500 dark:text-slate-400">
                {sourceType === 'pdf'
                  ? `Rendering PDF page ${selectedPage}...`
                  : 'Loading image...'}
              </p>
            )}
          </div>

          {/* Right Info / Capture / Live Thumbnail Preview Sidebar */}
          <aside className="w-full md:w-64 md:shrink-0 border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 space-y-3.5 md:overflow-y-auto">
            {supportsStraighten ? (
              <>
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {displayTool === 'dewarp'
                      ? 'Book-Scan Distortion Fix'
                      : mode === 'capture'
                      ? 'Capture New Pattern'
                      : 'Straighten & Crop'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {displayTool === 'dewarp'
                      ? 'Drag the 4 violet corners to the chart corners, then drag the amber edge diamonds to match curved book lines or spine bend.'
                      : displayTool === 'straighten'
                      ? 'Click and drag across any row or border line that should be horizontal. Release to level the chart.'
                      : mode === 'capture'
                      ? 'Select a chart or motif section on this page to save it as its own independent pattern entry.'
                      : sourceType === 'pdf'
                      ? 'Drag the frame to trim borders, level tilt, or use Book Dewarp to flatten curved book scans.'
                      : 'Drag the white frame edges to hide margins, level tilt, or use Book Dewarp to flatten curved book photos.'}
                  </p>
                </div>

                {mode === 'capture' && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2.5">
                    <div>
                      <label
                        htmlFor="capture-pattern-name"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1"
                      >
                        New Pattern Name
                      </label>
                      <input
                        id="capture-pattern-name"
                        type="text"
                        maxLength={120}
                        value={captureName}
                        onChange={(e) => {
                          captureNameEditedRef.current = true;
                          setCaptureName(e.target.value);
                        }}
                        placeholder="e.g. Cable Motif Chart"
                        className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Visibility
                      </span>
                      <button
                        type="button"
                        onClick={() => setCaptureIsPublic((v) => !v)}
                        aria-pressed={captureIsPublic}
                        className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          captureIsPublic
                            ? 'border-emerald-600/35 bg-emerald-50 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {captureIsPublic ? (
                          <Globe className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <Lock className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>{captureIsPublic ? 'Public' : 'Private'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'display' && sourceType === 'pdf' && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                      {editedPdfPageCount === 0
                        ? 'No PDF pages cropped yet'
                        : `${editedPdfPageCount} ${editedPdfPageCount === 1 ? 'page' : 'pages'} adjusted`}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={!canUndo || isSaving}
                        onClick={handleUndo}
                        title={`Undo last crop or distortion adjustment on page ${selectedPage} (Ctrl+Z)`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Undo2 className="w-3 h-3" aria-hidden="true" />
                        <span>Undo</span>
                      </button>
                      {editedPdfPageCount > 0 && (
                        <button
                          type="button"
                          onClick={handleResetAllPdfPages}
                          className="font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer shrink-0"
                        >
                          Reset All
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Book-Scan Curve & Perspective Controls */}
                {displayTool === 'dewarp' ? (
                  <div className="rounded-xl border border-violet-200 dark:border-violet-800/70 bg-violet-50/60 dark:bg-violet-950/30 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-violet-900 dark:text-violet-200 inline-flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Page Curve &amp; Spine</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={!canUndo || isSaving}
                          onClick={handleUndo}
                          title="Undo last distortion adjustment (Ctrl+Z)"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 dark:text-violet-300 hover:underline disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Undo2 className="w-3 h-3" aria-hidden="true" />
                          <span>Undo</span>
                        </button>
                        {hasActiveDewarp && (
                          <button
                            type="button"
                            onClick={() => {
                              pushUndoSnapshot(undoKey, activeRect);
                              applyDewarpUpdate(null);
                            }}
                            className="text-[11px] font-semibold text-violet-700 dark:text-violet-300 hover:underline cursor-pointer"
                          >
                            Reset Grid
                          </button>
                        )}
                      </div>
                    </div>

                    {(
                      [
                        { key: 'topCurve', label: 'Top Bow' },
                        { key: 'bottomCurve', label: 'Bottom Bow' },
                        { key: 'leftCurve', label: 'Left Spine' },
                        { key: 'rightCurve', label: 'Right Edge' },
                      ] as const
                    ).map((item) => {
                      const val = activeDewarpRaw?.[item.key] ?? 0;
                      return (
                        <div key={item.key} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {item.label}
                            </span>
                            <span className="font-mono-tabular text-slate-600 dark:text-slate-400">
                              {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-25}
                            max={25}
                            step={0.5}
                            value={clamp(val, -25, 25)}
                            onPointerDown={() => {
                              sliderStartRectRef.current = {
                                ...activeRect,
                                dewarp: activeDewarpRaw ? cloneBookDewarp(activeDewarpRaw) : null,
                              };
                              sliderLatestRectRef.current = null;
                            }}
                            onPointerUp={() => {
                              if (
                                sliderStartRectRef.current &&
                                sliderLatestRectRef.current &&
                                !areDewarpsEqual(
                                  sliderStartRectRef.current.dewarp,
                                  sliderLatestRectRef.current.dewarp
                                )
                              ) {
                                pushUndoSnapshot(undoKey, sliderStartRectRef.current);
                              }
                              sliderStartRectRef.current = null;
                              sliderLatestRectRef.current = null;
                            }}
                            onPointerCancel={() => {
                              sliderStartRectRef.current = null;
                              sliderLatestRectRef.current = null;
                            }}
                            onChange={(e) => {
                              const nextVal = round2(parseFloat(e.target.value));
                              const base = cloneBookDewarp(activeDewarpRaw);
                              base[item.key] = Math.abs(nextVal) < 0.15 ? 0 : nextVal;
                              const cleaned = isDewarpActive(base) ? base : null;
                              if (!sliderStartRectRef.current) {
                                pushUndoSnapshot(undoKey, activeRect);
                              } else {
                                sliderLatestRectRef.current = {
                                  ...activeRect,
                                  dewarp: cleaned,
                                };
                              }
                              applyDewarpUpdate(base);
                            }}
                            aria-label={`Adjust ${item.label}`}
                            className="w-full accent-violet-600"
                          />
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setDisplayTool('crop')}
                      className="w-full h-8 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      Preview Flattened Result
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label
                        htmlFor="crop-rotation-input"
                        className="font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                      >
                        <MoveHorizontal className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                        <span>Level Angle</span>
                      </label>
                      <div className="inline-flex items-center gap-1">
                        <input
                          id="crop-rotation-input"
                          type="number"
                          min={-45}
                          max={45}
                          step={0.1}
                          value={rotationDeg}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isNaN(v)) {
                              pushUndoSnapshot(undoKey, activeRect);
                              const next = clamp(round2(v), -45, 45);
                              const updateAngle = (prev: ImageCropRect): ImageCropRect => ({
                                ...prev,
                                rotationDeg: Math.abs(next) < 0.05 ? 0 : next,
                              });
                              if (mode === 'capture') {
                                setCaptureRect(updateAngle);
                              } else {
                                setDisplayRect(updateAngle);
                              }
                            }
                          }}
                          className="w-16 h-7 px-1.5 text-right text-xs font-mono-tabular rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                        />
                        <span className="font-mono-tabular text-[11px] text-slate-500">°</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={-25}
                      max={25}
                      step={0.1}
                      value={clamp(rotationDeg, -25, 25)}
                      onPointerDown={() => {
                        sliderStartRectRef.current = {
                          ...activeRect,
                          dewarp: activeDewarpRaw ? cloneBookDewarp(activeDewarpRaw) : null,
                        };
                        sliderLatestRectRef.current = null;
                      }}
                      onPointerUp={() => {
                        if (
                          sliderStartRectRef.current &&
                          sliderLatestRectRef.current &&
                          Math.abs(
                            (sliderStartRectRef.current.rotationDeg ?? 0) -
                              (sliderLatestRectRef.current.rotationDeg ?? 0)
                          ) >= 0.05
                        ) {
                          pushUndoSnapshot(undoKey, sliderStartRectRef.current);
                        }
                        sliderStartRectRef.current = null;
                        sliderLatestRectRef.current = null;
                      }}
                      onPointerCancel={() => {
                        sliderStartRectRef.current = null;
                        sliderLatestRectRef.current = null;
                      }}
                      onChange={(e) => {
                        const next = round2(parseFloat(e.target.value));
                        const nextRot = Math.abs(next) < 0.05 ? 0 : next;
                        if (!sliderStartRectRef.current) {
                          pushUndoSnapshot(undoKey, activeRect);
                        } else {
                          sliderLatestRectRef.current = {
                            ...activeRect,
                            rotationDeg: nextRot,
                          };
                        }
                        const updateAngle = (prev: ImageCropRect): ImageCropRect => ({
                          ...prev,
                          rotationDeg: nextRot,
                        });
                        if (mode === 'capture') {
                          setCaptureRect(updateAngle);
                        } else {
                          setDisplayRect(updateAngle);
                        }
                      }}
                      aria-label="Fine tune straighten angle"
                      className="w-full accent-[#0F5C6E]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setDisplayTool((t) => (t === 'straighten' ? 'crop' : 'straighten'))
                        }
                        className={`text-[11px] font-semibold cursor-pointer hover:underline ${
                          displayTool === 'straighten'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-[#0F5C6E] dark:text-sky-400'
                        }`}
                      >
                        {displayTool === 'straighten'
                          ? mode === 'capture'
                            ? 'Back to Capture Box'
                            : 'Back to Crop Box'
                          : 'Draw Horizon Line'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDisplayTool('dewarp');
                          setHorizonDraft(null);
                        }}
                        className="text-[11px] font-semibold text-violet-700 dark:text-violet-300 hover:underline cursor-pointer"
                      >
                        {hasActiveDewarp ? 'Edit Book Dewarp' : 'Fix Book Curve'}
                      </button>
                      {Math.abs(rotationDeg) >= 0.05 && (
                        <button
                          type="button"
                          onClick={() => {
                            pushUndoSnapshot(undoKey, activeRect);
                            const resetAngle = (prev: ImageCropRect): ImageCropRect => ({
                              ...prev,
                              rotationDeg: 0,
                            });
                            if (mode === 'capture') {
                              setCaptureRect(resetAngle);
                            } else {
                              setDisplayRect(resetAngle);
                            }
                          }}
                          className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                        >
                          Reset 0°
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-1.5 text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300">
                  <div className="flex justify-between">
                    <span>Left / Top</span>
                    <span>
                      {Math.round(activeRect.xPercent)}% / {Math.round(activeRect.yPercent)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Width / Height</span>
                    <span>
                      {Math.round(activeRect.widthPercent)}% × {Math.round(activeRect.heightPercent)}%
                    </span>
                  </div>
                </div>

                {mode === 'capture' ? (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={captureUseThumbnail}
                        onChange={(e) => setCaptureUseThumbnail(e.target.checked)}
                        className="mt-0.5 w-3.5 h-3.5 accent-[#0F5C6E]"
                      />
                      <span>Save captured region as the new pattern's thumbnail</span>
                    </label>
                    <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={captureOpenImmediately}
                        onChange={(e) => setCaptureOpenImmediately(e.target.checked)}
                        className="mt-0.5 w-3.5 h-3.5 accent-[#0F5C6E]"
                      />
                      <span>Open new pattern right away</span>
                    </label>
                  </div>
                ) : (
                  <>
                    {canSaveThumbnail && (
                      <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={alsoUpdateThumbnail}
                          onChange={(e) => setAlsoUpdateThumbnail(e.target.checked)}
                          className="mt-0.5 w-3.5 h-3.5 accent-[#0F5C6E]"
                        />
                        <span>Also save a square thumbnail from this cropped area</span>
                      </label>
                    )}

                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Original borders and tilt are preserved safely so you can readjust or reset anytime.
                    </p>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" aria-hidden="true" />
                    <span>Live Thumbnail Preview</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {sourceType === 'pdf'
                      ? 'Switch between PDF pages above, then move or resize the square selection over any motif or chart to use as its thumbnail icon.'
                      : 'Move or resize the square selection over any motif or section of the image to use as its thumbnail icon.'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 flex items-center gap-3">
                  <canvas
                    ref={previewCanvasRef}
                    width={128}
                    height={128}
                    className="w-16 h-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                  />
                  <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                    <p className="font-semibold text-slate-800 dark:text-white">
                      {sourceType === 'pdf'
                        ? `Page ${selectedPage} Thumbnail`
                        : 'Library & Toolbar Icon'}
                    </p>
                    <p className="font-mono-tabular text-slate-500 dark:text-slate-400">
                      {pixelSummary ? `${pixelSummary.wPx} × ${pixelSummary.hPx} px` : '1:1 Square'}
                    </p>
                  </div>
                </div>

                {sourceType === 'pdf' && onSavePdfPageThumbnail && (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pinPdfPageToBar}
                        onChange={(e) => setPinPdfPageToBar(e.target.checked)}
                        className="mt-0.5 w-3.5 h-3.5 accent-[#0F5C6E]"
                      />
                      <span>Pin Page {selectedPage} thumbnail to the Quick-Switch bar</span>
                    </label>
                    {canSaveThumbnail && (
                      <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={alsoSetPdfCoverThumb}
                          onChange={(e) => setAlsoSetPdfCoverThumb(e.target.checked)}
                          className="mt-0.5 w-3.5 h-3.5 accent-[#0F5C6E]"
                        />
                        <span>Also set as main pattern thumbnail in Library</span>
                      </label>
                    )}
                  </div>
                )}
              </>
            )}

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          </aside>
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-5 py-2.5 sm:py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
            {supportsStraighten && displayTool === 'straighten'
              ? 'Click and drag along a horizontal row or chart edge to level the image.'
              : 'Drag inside to reposition, drag handles to resize, or drag outside to draw a new box.'}
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="min-h-[36px] sm:min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>

            {mode === 'capture' && onCopyClipFromCapture && (
              <button
                type="button"
                disabled={isSaving || !natSize || isRenderingPage || !activeBuffer}
                onClick={handleCopyClip}
                title="Copy this region to paste onto another pattern"
                className="min-h-[36px] sm:min-h-[40px] px-3.5 inline-flex items-center gap-1.5 rounded-xl border border-[#0F5C6E]/35 dark:border-sky-400/35 bg-[#0F5C6E]/8 dark:bg-sky-500/15 hover:bg-[#0F5C6E]/15 dark:hover:bg-sky-500/25 text-[#0F5C6E] dark:text-sky-200 text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <ClipboardCopy className="w-4 h-4" aria-hidden="true" />
                <span>Copy Clip</span>
              </button>
            )}

            {!(mode === 'capture' && !onCreatePatternFromCapture) && (
              <button
                type="button"
                disabled={
                  isSaving ||
                  !natSize ||
                  isRenderingPage ||
                  !activeBuffer ||
                  (mode === 'capture' && !captureName.trim())
                }
                onClick={handleConfirm}
                className="min-h-[36px] sm:min-h-[40px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>
                  {isSaving
                    ? mode === 'capture'
                      ? 'Creating...'
                      : 'Saving...'
                    : mode === 'capture'
                    ? 'Create Pattern'
                    : mode === 'display'
                    ? sourceType === 'pdf'
                      ? editedPdfPageCount === 0
                        ? 'Use Full Pages'
                        : 'Apply PDF Crop'
                      : isEssentiallyFullRect(displayRect)
                      ? 'Use Full Image'
                      : 'Apply Crop'
                    : 'Save Thumbnail'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3x Precision Zoom Loupe around cursor during straighten, crop, or dewarp point picking */}
      {isMagnifierEnabled && loupeState && sourceUrl && !isRenderingPage && natSize && (() => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
        const half = LOUPE_SIZE / 2;
        const left = clamp(loupeState.clientX, half + 8, vw - half - 8);
        let top = loupeState.clientY;
        if (loupeState.pointerType === 'touch') {
          top =
            loupeState.clientY - half - 56 >= 10
              ? loupeState.clientY - half - 56
              : Math.min(vh - half - 8, loupeState.clientY + half + 56);
        } else {
          top = clamp(loupeState.clientY, half + 8, vh - half - 8);
        }

        return (
          <div
            aria-hidden="true"
            style={{
              left: `${left}px`,
              top: `${top}px`,
              width: `${LOUPE_SIZE}px`,
              height: `${LOUPE_SIZE}px`,
            }}
            className="fixed z-[70] -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none rounded-xl border-2 border-white shadow-2xl ring-1 ring-slate-900/45 dark:ring-white/25 overflow-hidden bg-slate-900"
          >
            <canvas
              ref={loupeCanvasRef}
              style={{ width: LOUPE_SIZE, height: LOUPE_SIZE }}
              className="block w-full h-full"
            />
            <div className="absolute bottom-1 left-1 right-1 flex items-center justify-between gap-1 pointer-events-none">
              <span className="px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[10px] font-mono-tabular font-bold leading-none">
                {LOUPE_ZOOM}×
              </span>
              {loupeState.label && (
                <span className="px-1.5 py-0.5 rounded bg-slate-900/80 text-slate-100 text-[10px] font-mono-tabular font-medium leading-none truncate">
                  {loupeState.label}
                </span>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
