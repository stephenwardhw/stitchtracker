import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, Loader2, X } from 'lucide-react';
import type { PatternProject } from '../types/pattern';
import { renderPdfPageToPngBuffer } from '../utils/pdfRender';
import { cropImageBufferToBlobUrl, isCropActive } from '../utils/thumbnail';
import {
  computeFirstPagePreviewLayout,
  DEFAULT_PDF_EXPORT_OPTIONS,
  PdfExportOptions,
  PdfMarginWidthOption,
  PdfPageSizeOption,
} from '../utils/pdfExport';

interface ExportPdfModalProps {
  isOpen: boolean;
  defaultFileName: string;
  noteCount: number;
  pageCount: number;
  isExporting: boolean;
  previewProject?: PatternProject | null;
  defaultPageSize?: PdfPageSizeOption;
  defaultMarginWidth?: PdfMarginWidthOption;
  onClose: () => void;
  onConfirm: (fileName: string, options: PdfExportOptions) => Promise<void>;
}

interface Page1PreviewAsset {
  url: string;
  width: number;
  height: number;
  baseWidthPt?: number;
  baseHeightPt?: number;
  hasActiveCrop: boolean;
}

const MARGIN_INCHES_LABEL: Record<PdfMarginWidthOption, string> = {
  narrow: '2.4 in',
  standard: '3.2 in',
  wide: '4.1 in',
};

function decodeImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        width: Math.max(1, img.naturalWidth || img.width || 800),
        height: Math.max(1, img.naturalHeight || img.height || 1000),
      });
    img.onerror = () => reject(new Error('Unable to decode preview image.'));
    img.src = url;
  });
}

export const ExportPdfModal: React.FC<ExportPdfModalProps> = ({
  isOpen,
  defaultFileName,
  noteCount,
  pageCount,
  isExporting,
  previewProject,
  defaultPageSize = DEFAULT_PDF_EXPORT_OPTIONS.pageSize,
  defaultMarginWidth = DEFAULT_PDF_EXPORT_OPTIONS.marginWidth,
  onClose,
  onConfirm,
}) => {
  const [fileName, setFileName] = useState(defaultFileName);
  const [pageSize, setPageSize] = useState<PdfPageSizeOption>(defaultPageSize);
  const [marginWidth, setMarginWidth] = useState<PdfMarginWidthOption>(defaultMarginWidth);
  const [previewAsset, setPreviewAsset] = useState<Page1PreviewAsset | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const activePreviewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFileName(defaultFileName);
      setPageSize(defaultPageSize);
      setMarginWidth(defaultMarginWidth);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [isOpen, defaultFileName, defaultPageSize, defaultMarginWidth]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isExporting, onClose]);

  useEffect(() => {
    const revokeActiveUrl = () => {
      if (activePreviewUrlRef.current) {
        URL.revokeObjectURL(activePreviewUrlRef.current);
        activePreviewUrlRef.current = null;
      }
    };

    if (!isOpen || !previewProject || previewProject.fileData.byteLength === 0) {
      revokeActiveUrl();
      setPreviewAsset(null);
      setIsLoadingPreview(false);
      return;
    }

    let cancelled = false;
    setIsLoadingPreview(true);

    const buildPreview = async () => {
      if (previewProject.sourceType === 'pdf') {
        const rendered = await renderPdfPageToPngBuffer(previewProject.fileData, 1, 720, 1100);
        if (cancelled) return;
        const page1Crop = previewProject.cursor.pageCrops?.['1'];
        const hasCrop = Boolean(page1Crop && isCropActive(page1Crop));
        if (hasCrop && page1Crop) {
          const cropped = await cropImageBufferToBlobUrl(
            rendered.buffer,
            rendered.mimeType,
            page1Crop,
            900
          );
          if (cancelled) {
            URL.revokeObjectURL(cropped.url);
            return;
          }
          revokeActiveUrl();
          activePreviewUrlRef.current = cropped.url;
          setPreviewAsset({
            url: cropped.url,
            width: cropped.width,
            height: cropped.height,
            baseWidthPt: rendered.baseWidthPt,
            baseHeightPt: rendered.baseHeightPt,
            hasActiveCrop: true,
          });
          return;
        }

        const url = URL.createObjectURL(new Blob([rendered.buffer], { type: rendered.mimeType }));
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        revokeActiveUrl();
        activePreviewUrlRef.current = url;
        setPreviewAsset({
          url,
          width: rendered.width,
          height: rendered.height,
          baseWidthPt: rendered.baseWidthPt,
          baseHeightPt: rendered.baseHeightPt,
          hasActiveCrop: false,
        });
        return;
      }

      const imageCrop = previewProject.cursor.imageCrop;
      const hasCrop = Boolean(imageCrop && isCropActive(imageCrop));
      if (hasCrop && imageCrop) {
        const cropped = await cropImageBufferToBlobUrl(
          previewProject.fileData,
          previewProject.mimeType,
          imageCrop,
          900
        );
        if (cancelled) {
          URL.revokeObjectURL(cropped.url);
          return;
        }
        revokeActiveUrl();
        activePreviewUrlRef.current = cropped.url;
        setPreviewAsset({
          url: cropped.url,
          width: cropped.width,
          height: cropped.height,
          hasActiveCrop: true,
        });
        return;
      }

      const url = URL.createObjectURL(
        new Blob([previewProject.fileData], { type: previewProject.mimeType || 'image/png' })
      );
      try {
        const dims = await decodeImageDimensions(url);
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        revokeActiveUrl();
        activePreviewUrlRef.current = url;
        setPreviewAsset({
          url,
          width: dims.width,
          height: dims.height,
          hasActiveCrop: false,
        });
      } catch (err) {
        URL.revokeObjectURL(url);
        throw err;
      }
    };

    buildPreview()
      .catch(() => {
        if (!cancelled) {
          revokeActiveUrl();
          setPreviewAsset(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingPreview(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, previewProject]);

  useEffect(() => {
    return () => {
      if (activePreviewUrlRef.current) {
        URL.revokeObjectURL(activePreviewUrlRef.current);
        activePreviewUrlRef.current = null;
      }
    };
  }, []);

  const page1Notes = useMemo(
    () => (previewProject?.notes ?? []).filter((n) => n.pageNumber === 1),
    [previewProject?.notes]
  );

  const page1Drawings = useMemo(
    () => (previewProject?.cursor.drawings ?? []).filter((d) => d.pageNumber === 1),
    [previewProject?.cursor.drawings]
  );

  const previewLayout = useMemo(() => {
    const sourceType = previewProject?.sourceType ?? 'pdf';
    return computeFirstPagePreviewLayout({
      sourceType,
      imgWidthPx: previewAsset?.width ?? 612,
      imgHeightPx: previewAsset?.height ?? 792,
      hasActiveCrop: previewAsset?.hasActiveCrop ?? false,
      pdfBaseWidthPt: previewAsset?.baseWidthPt,
      pdfBaseHeightPt: previewAsset?.baseHeightPt,
      page1Notes,
      options: { pageSize, marginWidth },
    });
  }, [
    previewProject?.sourceType,
    previewAsset,
    page1Notes,
    pageSize,
    marginWidth,
  ]);

  const placedMiniNotes = useMemo(() => {
    const sorted = [...previewLayout.mappedNotes].sort((a, b) => a.yPercent - b.yPercent);
    const items: Array<{ id: string; tickPct: number; topPct: number; text: string }> = [];
    let nextTop = 18;
    const cardStep = 13;
    for (const note of sorted) {
      const clampedTop = Math.max(nextTop, Math.min(84, Math.max(18, note.yPercent - 2)));
      if (clampedTop > 86) break;
      items.push({
        id: note.id,
        tickPct: Math.max(18, Math.min(94, note.yPercent)),
        topPct: clampedTop,
        text: note.text,
      });
      nextTop = clampedTop + cardStep;
    }
    return {
      visible: items,
      overflowCount: Math.max(0, sorted.length - items.length),
    };
  }, [previewLayout.mappedNotes]);

  if (!isOpen) return null;

  const trimmed = fileName.trim().replace(/\.pdf$/i, '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed || isExporting) return;
    await onConfirm(trimmed, { pageSize, marginWidth });
  };

  // Scale miniature sheet proportions to fit cleanly inside a 180 x 186 px preview stage
  const maxStageW = 182;
  const maxStageH = 186;
  const sheetScale = Math.min(
    maxStageW / Math.max(1, previewLayout.sheetWidthPt),
    maxStageH / Math.max(1, previewLayout.sheetHeightPt)
  );
  const sheetBoxW = Math.max(64, Math.round(previewLayout.sheetWidthPt * sheetScale));
  const sheetBoxH = Math.max(64, Math.round(previewLayout.sheetHeightPt * sheetScale));

  const contentAreaPct = (previewLayout.contentWidthPt / previewLayout.sheetWidthPt) * 100;
  const marginAreaPct = (previewLayout.marginWidthPt / previewLayout.sheetWidthPt) * 100;
  const imgLeftPct = (previewLayout.imgXPt / previewLayout.contentWidthPt) * 100;
  const imgTopPct = (previewLayout.imgYFromTopPt / previewLayout.contentHeightPt) * 100;
  const imgWidthPct = (previewLayout.imgWidthPt / previewLayout.contentWidthPt) * 100;
  const imgHeightPct = (previewLayout.imgHeightPt / previewLayout.contentHeightPt) * 100;

  const sheetWidthIn = (previewLayout.sheetWidthPt / 72).toFixed(1);
  const sheetHeightIn = (previewLayout.sheetHeightPt / 72).toFixed(1);
  const marginPctRounded = Math.round(marginAreaPct);

  const modalNode = (
    <div
      className="fixed inset-0 z-50 h-full w-full flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-pdf-title"
      onClick={() => {
        if (!isExporting) onClose();
      }}
    >
      <div
        className={`w-full ${
          previewProject ? 'sm:max-w-2xl' : 'sm:max-w-md'
        } max-h-[min(90dvh,100%)] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <FileDown className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400" aria-hidden="true" />
            <h2 id="export-pdf-title" className="text-base font-semibold text-slate-900 dark:text-white">
              Save Annotated PDF
            </h2>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            aria-label="Close export dialog"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
          <div className={`flex flex-col ${previewProject ? 'sm:flex-row' : ''} gap-5 items-stretch`}>
            {/* Form Controls */}
            <div className="flex-1 min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                {pageCount} {pageCount === 1 ? 'page' : 'pages'} · {noteCount}{' '}
                {noteCount === 1 ? 'margin note' : 'margin notes'}
              </p>
              <label
                htmlFor="export-pdf-filename"
                className="mt-3 block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Output filename
              </label>
              <div className="mt-1.5 flex items-center rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus-within:border-[#0F5C6E] dark:focus-within:border-sky-400 overflow-hidden">
                <input
                  ref={inputRef}
                  id="export-pdf-filename"
                  type="text"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder="my-knitting-pattern-notes"
                  disabled={isExporting}
                  className="flex-1 min-w-0 h-11 px-3 text-sm text-slate-900 dark:text-white bg-transparent focus:outline-none"
                />
                <span className="px-3 h-11 flex items-center bg-slate-50 dark:bg-slate-900/70 border-l border-slate-200 dark:border-slate-700 text-xs font-mono-tabular font-semibold text-slate-500 dark:text-slate-400 select-none">
                  .pdf
                </span>
              </div>

              <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="export-pdf-page-size"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Page Size
                  </label>
                  <select
                    id="export-pdf-page-size"
                    value={pageSize}
                    disabled={isExporting}
                    onChange={(e) => setPageSize(e.target.value as PdfPageSizeOption)}
                    className="mt-1 w-full h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E] dark:focus:border-sky-400 cursor-pointer disabled:opacity-50"
                  >
                    <option value="auto">Original / Auto-fit</option>
                    <option value="letter">US Letter (8.5 × 11 in)</option>
                    <option value="a4">A4 (210 × 297 mm)</option>
                    <option value="legal">US Legal (8.5 × 14 in)</option>
                    <option value="tabloid">Tabloid (11 × 17 in)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="export-pdf-margin-width"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Notes Margin Width
                  </label>
                  <select
                    id="export-pdf-margin-width"
                    value={marginWidth}
                    disabled={isExporting}
                    onChange={(e) => setMarginWidth(e.target.value as PdfMarginWidthOption)}
                    className="mt-1 w-full h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E] dark:focus:border-sky-400 cursor-pointer disabled:opacity-50"
                  >
                    <option value="narrow">Narrow (2.4 in)</option>
                    <option value="standard">Standard (3.2 in)</option>
                    <option value="wide">Wide (4.1 in)</option>
                  </select>
                </div>
              </div>

              <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
                Combines the pattern, freehand drawings, and side margin notes into a new PDF file.
              </p>
            </div>

            {/* First Page Layout Preview Thumbnail */}
            {previewProject && (
              <div
                aria-label="First page PDF layout preview"
                className="w-full sm:w-56 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 p-3 flex flex-col items-center justify-between gap-2"
              >
                <div className="w-full flex items-center justify-between gap-1 text-[11px]">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Page 1 Preview
                  </span>
                  <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                    {sheetWidthIn} × {sheetHeightIn} in
                  </span>
                </div>

                <div className="w-full h-[190px] flex items-center justify-center">
                  <div
                    style={{ width: `${sheetBoxW}px`, height: `${sheetBoxH}px` }}
                    className="relative bg-white border border-slate-300 dark:border-slate-600 shadow-md rounded-[2px] overflow-hidden select-none transition-all duration-150"
                  >
                    {/* Pattern Content Area */}
                    <div
                      style={{ width: `${contentAreaPct}%` }}
                      className="absolute inset-y-0 left-0 bg-white overflow-hidden"
                    >
                      {isLoadingPreview && !previewAsset ? (
                        <div className="w-full h-full flex items-center justify-center bg-slate-50">
                          <Loader2 className="w-4 h-4 animate-spin text-slate-400" aria-hidden="true" />
                        </div>
                      ) : previewAsset ? (
                        <div
                          style={{
                            left: `${imgLeftPct}%`,
                            top: `${imgTopPct}%`,
                            width: `${imgWidthPct}%`,
                            height: `${imgHeightPct}%`,
                          }}
                          className="absolute"
                        >
                          <img
                            src={previewAsset.url}
                            alt="First page layout thumbnail"
                            draggable={false}
                            className="w-full h-full object-fill block"
                          />
                          {page1Drawings.length > 0 && (
                            <svg
                              viewBox="0 0 100 100"
                              preserveAspectRatio="none"
                              className="absolute inset-0 w-full h-full pointer-events-none"
                            >
                              {page1Drawings.map((stroke) => {
                                if (!stroke.points || stroke.points.length === 0) return null;
                                const width = Math.max(0.4, stroke.widthPercent);
                                if (stroke.points.length === 1) {
                                  const pt = stroke.points[0];
                                  return (
                                    <circle
                                      key={stroke.id}
                                      cx={pt.x}
                                      cy={pt.y}
                                      r={width / 2}
                                      fill={stroke.color}
                                    />
                                  );
                                }
                                const d = stroke.points
                                  .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
                                  .join(' ');
                                return (
                                  <path
                                    key={stroke.id}
                                    d={d}
                                    fill="none"
                                    stroke={stroke.color}
                                    strokeWidth={width}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                );
                              })}
                            </svg>
                          )}
                        </div>
                      ) : (
                        <div
                          style={{
                            left: `${imgLeftPct}%`,
                            top: `${imgTopPct}%`,
                            width: `${imgWidthPct}%`,
                            height: `${imgHeightPct}%`,
                          }}
                          className="absolute bg-slate-100 border border-dashed border-slate-300"
                        />
                      )}
                    </div>

                    {/* Margin Notes Panel */}
                    <div
                      style={{ width: `${marginAreaPct}%` }}
                      className="absolute inset-y-0 right-0 bg-[#f9fafc] border-l border-slate-300 overflow-hidden"
                    >
                      <div className="px-1 pt-1.5 pb-1 border-b border-slate-200/90">
                        <div className="text-[5px] leading-none font-bold tracking-wider text-[#0F5C6E] truncate">
                          NOTES
                        </div>
                        <div className="mt-0.5 h-[2px] w-3/4 rounded-full bg-slate-300/80" />
                      </div>

                      {placedMiniNotes.visible.length === 0 ? (
                        <div className="px-1 pt-2">
                          <div className="h-[2px] w-4/5 rounded-full bg-slate-200" />
                          <div className="mt-1 h-[2px] w-3/5 rounded-full bg-slate-200/70" />
                        </div>
                      ) : (
                        <div className="relative w-full h-full">
                          {placedMiniNotes.visible.map((note) => (
                            <React.Fragment key={note.id}>
                              <span
                                style={{ top: `${note.tickPct}%` }}
                                className="absolute -left-[2px] -translate-y-1/2 w-[4px] h-[4px] rounded-full bg-amber-600"
                              />
                              <div
                                style={{ top: `${note.topPct}%` }}
                                title={note.text}
                                className="absolute left-1 right-1 bg-white border border-slate-300/90 rounded-[1.5px] px-0.5 py-0.5 shadow-2xs"
                              >
                                <div className="h-[2px] w-1/2 rounded-full bg-[#0F5C6E]/70" />
                                <div className="mt-0.5 h-[1.5px] w-full rounded-full bg-slate-400/70" />
                              </div>
                            </React.Fragment>
                          ))}
                          {placedMiniNotes.overflowCount > 0 && (
                            <div className="absolute bottom-1 right-1 text-[5px] font-mono-tabular text-slate-500">
                              +{placedMiniNotes.overflowCount}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-center font-mono-tabular text-slate-500 dark:text-slate-400">
                  Margin {MARGIN_INCHES_LABEL[marginWidth]} ({marginPctRounded}% width)
                  {pageSize === 'auto' ? ' · Expands right' : ' · Pattern fits left'}
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1 shrink-0">
            <button
              type="button"
              disabled={isExporting}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!trimmed || isExporting}
              className="min-h-[44px] px-5 inline-flex items-center gap-2 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <FileDown className="w-4 h-4" aria-hidden="true" />
              <span>{isExporting ? 'Building PDF...' : 'Download PDF'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
