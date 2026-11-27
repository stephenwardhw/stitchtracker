import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Crosshair,
  Grid,
  GripHorizontal,
  GripVertical,
  Lock,
  MapPin,
  MessageSquareText,
  Move,
  MoveHorizontal,
  MoveVertical,
  Plus,
  Scaling,
  Trash2,
  Unlock,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import {
  CompositePanelLayout,
  CursorColor,
  CursorState,
  PatternNote,
  PatternProject,
  PatternSourceType,
} from '../types/pattern';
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
  panels?: CompositePanelLayout[];
  panelBinaries?: Record<string, ArrayBuffer>;
  availableSinglePatterns?: PatternProject[];
  isCalibratingBox: boolean;
  onCalibratingBoxChange: (active: boolean) => void;
  onUpdatePanels?: (panels: CompositePanelLayout[]) => void;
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

interface CompositePanelMediaProps {
  panel: CompositePanelLayout;
  fileData: ArrayBuffer | undefined;
  zoom: number;
  onMeasured: (panelId: string, aspectRatio: number, numPages: number) => void;
}

const CompositePanelMedia: React.FC<CompositePanelMediaProps> = ({
  panel,
  fileData,
  zoom,
  onMeasured,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number>(8.5 / 11);
  const [pdfReady, setPdfReady] = useState(false);

  useEffect(() => {
    if (panel.sourceType !== 'image' || !fileData || fileData.byteLength === 0) {
      setImageUrl(null);
      return;
    }
    const blob = new Blob([fileData], { type: panel.mimeType || 'image/png' });
    const url = URL.createObjectURL(blob);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [panel.sourceType, panel.mimeType, fileData]);

  useEffect(() => {
    if (panel.sourceType !== 'pdf' || !fileData || fileData.byteLength === 0) {
      if (pdfDocRef.current) {
        pdfDocRef.current.cleanup().catch(() => {});
        pdfDocRef.current = null;
      }
      setPdfReady(false);
      return;
    }

    let cancelled = false;
    setPdfReady(false);
    const task = pdfjsLib.getDocument({ data: fileData.slice(0) });
    task.promise
      .then((doc) => {
        if (cancelled) {
          doc.cleanup().catch(() => {});
          return;
        }
        pdfDocRef.current = doc;
        setPdfReady(true);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      task.destroy().catch(() => {});
    };
  }, [panel.sourceType, panel.patternId, fileData]);

  useEffect(() => {
    if (panel.sourceType !== 'pdf' || !pdfReady || !pdfDocRef.current || !canvasRef.current) return;
    let cancelled = false;
    const doc = pdfDocRef.current;
    const pageNum = Math.max(1, Math.min(doc.numPages, panel.pageNumber || 1));

    (async () => {
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }
        const page = await doc.getPage(pageNum);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const ar = base.width / base.height;
        setAspectRatio(ar);
        onMeasured(panel.id, ar, doc.numPages);

        const targetW = Math.max(80, panel.width * zoom);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: (targetW / base.width) * dpr });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(targetW)}px`;
        canvas.style.height = `${Math.floor(targetW / ar)}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const rt = page.render({ canvasContext: ctx, viewport, canvas });
        renderTaskRef.current = rt;
        await rt.promise;
      } catch {
        // ignore cancelled render
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [panel.sourceType, panel.id, panel.pageNumber, panel.width, zoom, pdfReady, onMeasured]);

  if (!fileData || fileData.byteLength === 0) {
    return (
      <div className="w-full h-48 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs text-slate-500">
        Loading {panel.patternName}...
      </div>
    );
  }

  if (panel.sourceType === 'pdf') {
    return (
      <div
        style={{
          width: `${Math.floor(panel.width * zoom)}px`,
          minHeight: `${Math.floor((panel.width * zoom) / aspectRatio)}px`,
        }}
        className="relative bg-white"
      >
        <canvas ref={canvasRef} className="block w-full h-auto pointer-events-none" />
      </div>
    );
  }

  if (!imageUrl) return null;
  return (
    <img
      src={imageUrl}
      alt={panel.patternName}
      referrerPolicy="no-referrer"
      draggable={false}
      onLoad={(e) => {
        const img = e.currentTarget;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          onMeasured(panel.id, img.naturalWidth / img.naturalHeight, 1);
        }
      }}
      className="block w-full h-auto pointer-events-none bg-white"
    />
  );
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
  panels = [],
  panelBinaries = {},
  availableSinglePatterns = [],
  isCalibratingBox,
  onCalibratingBoxChange,
  onUpdatePanels,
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

  // Composite Multi-Pattern Alignment State
  const [isAligningPanels, setIsAligningPanels] = useState(false);
  const [showAddPanelMenu, setShowAddPanelMenu] = useState(false);
  const [panelMetrics, setPanelMetrics] = useState<Record<string, { aspectRatio: number; numPages: number }>>({});
  const [pendingRemovePanel, setPendingRemovePanel] = useState<CompositePanelLayout | null>(null);
  const panelInteractionRef = useRef<{
    mode: 'move' | 'resize';
    panelId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origWidth: number;
  } | null>(null);

  // Clear temporary box draft whenever calibration mode closes or project switches
  useEffect(() => {
    if (!isCalibratingBox) {
      setBoxDraft(null);
      setIsDrawingBox(false);
    }
  }, [isCalibratingBox, projectId]);

  useEffect(() => {
    setIsAligningPanels(false);
    setShowAddPanelMenu(false);
  }, [projectId]);

  const handlePanelMeasured = useCallback((panelId: string, aspectRatio: number, numPages: number) => {
    setPanelMetrics((prev) => {
      const existing = prev[panelId];
      if (
        existing &&
        Math.abs(existing.aspectRatio - aspectRatio) < 0.002 &&
        existing.numPages === numPages
      ) {
        return prev;
      }
      return { ...prev, [panelId]: { aspectRatio, numPages } };
    });
  }, []);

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
    if (cursor.locked || !tapToPlace || isCalibratingBox || isAligningPanels) return;
    updateCursorFromClientPoint(e.clientX, e.clientY, 'xy');
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (cursor.locked || isCalibratingBox || isAligningPanels) return;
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

  // Composite Multi-Pattern Drag & Resize Handlers
  const handlePanelPointerDown =
    (panel: CompositePanelLayout, mode: 'move' | 'resize') =>
    (e: React.PointerEvent<HTMLElement>) => {
      if (!isAligningPanels || !onUpdatePanels) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      panelInteractionRef.current = {
        mode,
        panelId: panel.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: panel.x,
        origY: panel.y,
        origWidth: panel.width,
      };
    };

  const handlePanelPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const active = panelInteractionRef.current;
    if (!active || !onUpdatePanels) return;
    e.stopPropagation();
    const dx = (e.clientX - active.startClientX) / zoom;
    const dy = (e.clientY - active.startClientY) / zoom;

    const nextPanels = panels.map((p) => {
      if (p.id !== active.panelId) return p;
      if (active.mode === 'move') {
        return {
          ...p,
          x: Math.max(0, Math.round(active.origX + dx)),
          y: Math.max(0, Math.round(active.origY + dy)),
        };
      }
      return {
        ...p,
        width: Math.max(120, Math.min(2400, Math.round(active.origWidth + dx))),
      };
    });
    onUpdatePanels(nextPanels);
  };

  const handlePanelPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!panelInteractionRef.current) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    panelInteractionRef.current = null;
  };

  const handleAddCompositePanel = (sourceProj: PatternProject) => {
    if (!onUpdatePanels) return;
    const rightMostEdge = panels.reduce((max, p) => Math.max(max, p.x + p.width), 24);
    const nextPanel: CompositePanelLayout = {
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `panel-${Date.now()}`,
      patternId: sourceProj.id,
      patternName: sourceProj.name,
      sourceType: sourceProj.sourceType === 'pdf' ? 'pdf' : 'image',
      mimeType: sourceProj.mimeType,
      pageNumber: sourceProj.currentPage || 1,
      x: panels.length === 0 ? 24 : rightMostEdge + 16,
      y: panels[0]?.y ?? 24,
      width: panels[0]?.width ?? 420,
    };
    onUpdatePanels([...panels, nextPanel]);
    setShowAddPanelMenu(false);
  };

  const handleAutoAlignSideBySide = () => {
    if (!onUpdatePanels || panels.length === 0) return;
    let cursorX = 24;
    const baseY = 24;
    const next = panels.map((p) => {
      const updated = { ...p, x: cursorX, y: baseY };
      cursorX += p.width + 12;
      return updated;
    });
    onUpdatePanels(next);
  };

  const palette = CURSOR_PALETTE[cursor.color] || CURSOR_PALETTE.amber;
  const pageNotes = notes
    .filter((n) => n.pageNumber === currentPage)
    .sort((a, b) => a.yPercent - b.yPercent);

  const boardLogicalWidth = useMemo(() => {
    if (sourceType !== 'composite') return Math.min(1100, containerWidth);
    const maxRight = panels.reduce((acc, p) => Math.max(acc, p.x + p.width + 48), 960);
    return Math.max(960, maxRight);
  }, [sourceType, containerWidth, panels]);

  const boardLogicalHeight = useMemo(() => {
    if (sourceType !== 'composite') return 0;
    const maxBottom = panels.reduce((acc, p) => {
      const ar = panelMetrics[p.id]?.aspectRatio || 0.8;
      const estimatedH = p.width / ar;
      return Math.max(acc, p.y + estimatedH + 64);
    }, 640);
    return Math.max(640, maxBottom);
  }, [sourceType, panels, panelMetrics]);

  const displayWidth =
    sourceType === 'composite'
      ? boardLogicalWidth * zoom
      : Math.min(1100, containerWidth) * zoom;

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

          {sourceType === 'composite' && (
            <div className="relative flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsAligningPanels((v) => !v)}
                aria-pressed={isAligningPanels}
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  isAligningPanels
                    ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0F5C6E]'
                }`}
                title="Move & resize charts side-by-side to align rows across patterns"
              >
                <Move className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isAligningPanels ? 'Done Aligning' : 'Align Panels'}</span>
              </button>

              {isAligningPanels && (
                <>
                  <button
                    type="button"
                    onClick={handleAutoAlignSideBySide}
                    className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                    title="Line panels up horizontally side by side"
                  >
                    <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Line Up</span>
                  </button>

                  {availableSinglePatterns.length > 0 && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowAddPanelMenu((v) => !v)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0F5C6E] cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add Chart</span>
                      </button>

                      {showAddPanelMenu && (
                        <div className="absolute left-0 top-full mt-1 w-60 max-h-60 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-50 divide-y divide-slate-100 dark:divide-slate-800">
                          {availableSinglePatterns.map((sp) => (
                            <button
                              key={sp.id}
                              type="button"
                              onClick={() => handleAddCompositePanel(sp)}
                              className="w-full px-3 py-2 text-left text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 truncate cursor-pointer"
                            >
                              + {sp.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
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
            style={{
              width: `${Math.floor(displayWidth)}px`,
              ...(sourceType === 'composite'
                ? { height: `${Math.floor(boardLogicalHeight * zoom)}px` }
                : {}),
            }}
            className={`relative shrink-0 bg-white shadow-sm border border-slate-200 dark:border-slate-700 select-none ${
              tapToPlace && !cursor.locked && !isCalibratingBox ? 'cursor-crosshair' : ''
            }`}
          >
            {sourceType === 'composite' ? (
              <div
                className="relative w-full h-full overflow-hidden"
                style={{
                  backgroundImage: isAligningPanels
                    ? 'radial-gradient(rgba(15, 92, 110, 0.16) 1px, transparent 1px)'
                    : undefined,
                  backgroundSize: `${Math.max(12, Math.round(20 * zoom))}px ${Math.max(
                    12,
                    Math.round(20 * zoom)
                  )}px`,
                }}
              >
                {panels.map((panel, idx) => {
                  const numPages = panelMetrics[panel.id]?.numPages || 1;
                  return (
                    <div
                      key={panel.id}
                      style={{
                        left: `${panel.x * zoom}px`,
                        top: `${panel.y * zoom}px`,
                        width: `${panel.width * zoom}px`,
                      }}
                      className={`absolute ${
                        isAligningPanels
                          ? 'ring-2 ring-[#0F5C6E]/70 shadow-md z-25 cursor-grab active:cursor-grabbing'
                          : ''
                      }`}
                      onPointerDown={isAligningPanels ? handlePanelPointerDown(panel, 'move') : undefined}
                      onPointerMove={isAligningPanels ? handlePanelPointerMove : undefined}
                      onPointerUp={isAligningPanels ? handlePanelPointerUp : undefined}
                      onPointerCancel={isAligningPanels ? handlePanelPointerUp : undefined}
                    >
                      <CompositePanelMedia
                        panel={panel}
                        fileData={panelBinaries[panel.patternId]}
                        zoom={zoom}
                        onMeasured={handlePanelMeasured}
                      />

                      {isAligningPanels && (
                        <>
                          {/* Top Alignment Control Bar on Panel */}
                          <div
                            onPointerDown={(e) => e.stopPropagation()}
                            className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 rounded-lg bg-slate-900/85 text-white px-2 py-1 text-[11px] shadow-md backdrop-blur-xs"
                          >
                            <span className="font-semibold truncate">
                              {idx + 1}. {panel.patternName}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {panel.sourceType === 'pdf' && numPages > 1 && onUpdatePanels && (
                                <div className="inline-flex items-center gap-0.5 font-mono-tabular">
                                  <button
                                    type="button"
                                    disabled={panel.pageNumber <= 1}
                                    onClick={() =>
                                      onUpdatePanels(
                                        panels.map((item) =>
                                          item.id === panel.id
                                            ? { ...item, pageNumber: Math.max(1, item.pageNumber - 1) }
                                            : item
                                        )
                                      )
                                    }
                                    className="px-1 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
                                  >
                                    ‹
                                  </button>
                                  <span>
                                    P{panel.pageNumber}/{numPages}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={panel.pageNumber >= numPages}
                                    onClick={() =>
                                      onUpdatePanels(
                                        panels.map((item) =>
                                          item.id === panel.id
                                            ? {
                                                ...item,
                                                pageNumber: Math.min(numPages, item.pageNumber + 1),
                                              }
                                            : item
                                        )
                                      )
                                    }
                                    className="px-1 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
                                  >
                                    ›
                                  </button>
                                </div>
                              )}
                              {panels.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setPendingRemovePanel(panel)}
                                  aria-label={`Remove ${panel.patternName} from project`}
                                  className="p-0.5 text-slate-300 hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Corner Resize Handle */}
                          <button
                            type="button"
                            aria-label={`Resize ${panel.patternName}`}
                            style={{ touchAction: 'none' }}
                            onPointerDown={handlePanelPointerDown(panel, 'resize')}
                            onPointerMove={handlePanelPointerMove}
                            onPointerUp={handlePanelPointerUp}
                            onPointerCancel={handlePanelPointerUp}
                            className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-[#0F5C6E] text-white shadow-md flex items-center justify-center cursor-nwse-resize border-2 border-white"
                            title="Drag to resize chart width"
                          >
                            <Scaling className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : sourceType === 'pdf' ? (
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

            {/* Horizontal Row Cursor (with matching borders) */}
            {cursor.showHorizontal && (
              <div
                style={{
                  top: `${cursor.yPercent}%`,
                  height: `${Math.max(0.4, cursor.bandHeightPercent)}%`,
                }}
                className={`absolute left-0 right-0 -translate-y-1/2 z-10 pointer-events-none border-y ${palette.bandBorder} ${palette.bandBg}`}
              >
                <div className={`absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[2px] ${palette.lineBg} opacity-90`} />

                {!cursor.locked && !isCalibratingBox && (
                  <button
                    type="button"
                    onPointerDown={handleStartDrag('y')}
                    onPointerMove={handleDragMove('y')}
                    onPointerUp={handleEndDrag}
                    onPointerCancel={handleEndDrag}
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

            {/* Vertical Stitch Cursor (with matching band background, borders, and adjustable width) */}
            {cursor.showVertical && (
              <div
                style={{
                  left: `${cursor.xPercent}%`,
                  width: `${bandWidthPercent}%`,
                }}
                className={`absolute top-0 bottom-0 -translate-x-1/2 z-10 pointer-events-none border-x ${palette.bandBorder} ${palette.bandBg}`}
              >
                <div className={`absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] ${palette.lineBg} opacity-85`} />

                {!cursor.locked && !isCalibratingBox && (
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

                {!cursor.locked && !isCalibratingBox && (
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

            {/* Crosshair Intersection Reticle */}
            {cursor.showHorizontal && cursor.showVertical && !isCalibratingBox && (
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

      <ConfirmModal
        isOpen={pendingRemovePanel !== null}
        title={pendingRemovePanel ? `Remove "${pendingRemovePanel.patternName}"?` : 'Remove Chart?'}
        description={
          pendingRemovePanel
            ? `Remove "${pendingRemovePanel.patternName}" from this side-by-side project? The original pattern stays in your library.`
            : ''
        }
        confirmLabel="Remove Chart"
        onConfirm={() => {
          if (pendingRemovePanel && onUpdatePanels) {
            onUpdatePanels(panels.filter((item) => item.id !== pendingRemovePanel.id));
          }
          setPendingRemovePanel(null);
        }}
        onCancel={() => setPendingRemovePanel(null)}
      />
    </div>
  );
};
