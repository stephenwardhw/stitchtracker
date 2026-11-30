import React, { useEffect, useRef, useState } from 'react';
import { FileDown, X } from 'lucide-react';
import {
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
  onClose: () => void;
  onConfirm: (fileName: string, options: PdfExportOptions) => Promise<void>;
}

export const ExportPdfModal: React.FC<ExportPdfModalProps> = ({
  isOpen,
  defaultFileName,
  noteCount,
  pageCount,
  isExporting,
  onClose,
  onConfirm,
}) => {
  const [fileName, setFileName] = useState(defaultFileName);
  const [pageSize, setPageSize] = useState<PdfPageSizeOption>(DEFAULT_PDF_EXPORT_OPTIONS.pageSize);
  const [marginWidth, setMarginWidth] = useState<PdfMarginWidthOption>(
    DEFAULT_PDF_EXPORT_OPTIONS.marginWidth
  );
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setFileName(defaultFileName);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [isOpen, defaultFileName]);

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

  if (!isOpen) return null;

  const trimmed = fileName.trim().replace(/\.pdf$/i, '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed || isExporting) return;
    await onConfirm(trimmed, { pageSize, marginWidth });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-pdf-title"
      onClick={() => {
        if (!isExporting) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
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

            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Combines the pattern, freehand drawings, and side margin notes into a new PDF file.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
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
};
