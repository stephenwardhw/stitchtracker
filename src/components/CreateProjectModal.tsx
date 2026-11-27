import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  FileImage,
  FileText,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CompositePanelLayout, PatternProject } from '../types/pattern';

interface CreateProjectModalProps {
  isOpen: boolean;
  patterns: PatternProject[];
  onClose: () => void;
  onUploadSinglePattern: (file: File) => Promise<PatternProject>;
  onCreateCompositeProject: (
    name: string,
    panels: CompositePanelLayout[]
  ) => Promise<void>;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  patterns,
  onClose,
  onUploadSinglePattern,
  onCreateCompositeProject,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [projectName, setProjectName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const singlePatterns = useMemo(
    () => patterns.filter((p) => p.sourceType !== 'composite'),
    [patterns]
  );

  if (!isOpen) return null;

  const selectedList = selectedIds
    .map((id, idx) => {
      const match = singlePatterns.find((p) => p.id === id);
      return match ? { instanceKey: `${id}-${idx}`, index: idx, pattern: match } : null;
    })
    .filter((item): item is { instanceKey: string; index: number; pattern: PatternProject } => item !== null);

  const handleQuickUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setError(null);
    setIsUploading(true);
    try {
      for (const file of files) {
        const uploaded = await onUploadSinglePattern(file);
        setSelectedIds((prev) => [...prev, uploaded.id]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload pattern file.');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    setSelectedIds((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeItem = (index: number) => {
    setSelectedIds((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = projectName.trim();
    if (!cleanName) {
      setError('Enter a name for this multi-pattern project.');
      return;
    }
    if (selectedList.length < 2) {
      setError('Select at least 2 patterns to arrange side by side.');
      return;
    }

    const panelWidth = Math.max(240, Math.round(920 / selectedList.length));
    const panels: CompositePanelLayout[] = selectedList.map((entry, idx) => ({
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `panel-${Date.now()}-${idx}`,
      patternId: entry.pattern.id,
      patternName: entry.pattern.name,
      sourceType: entry.pattern.sourceType === 'pdf' ? 'pdf' : 'image',
      mimeType: entry.pattern.mimeType,
      pageNumber: entry.pattern.currentPage || 1,
      x: 24 + idx * (panelWidth + 16),
      y: 24,
      width: panelWidth,
    }));

    setIsCreating(true);
    try {
      await onCreateCompositeProject(cleanName, panels);
      setProjectName('');
      setSelectedIds([]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create multi-pattern project.');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-project-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Columns2 className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="create-project-title"
                className="text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                New Side-by-Side Project
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Combine multiple charts side by side to knit straight across rows
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new project dialog"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <div>
              <label
                htmlFor="composite-project-name"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Project Name
              </label>
              <input
                id="composite-project-name"
                type="text"
                required
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="e.g. Sweater Left + Center + Right Charts"
                className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
              />
            </div>

            {/* Selected Left-to-Right Strip */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Side-by-Side Order ({selectedList.length} selected)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Left → Right
                </span>
              </div>

              {selectedList.length === 0 ? (
                <div className="mt-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  Choose patterns from your library below or upload new images/PDFs to place them side by side.
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  {selectedList.map((entry) => (
                    <div
                      key={entry.instanceKey}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-md bg-[#0F5C6E] text-white text-[11px] font-mono-tabular font-bold flex items-center justify-center shrink-0">
                          {entry.index + 1}
                        </span>
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {entry.pattern.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={entry.index === 0}
                          onClick={() => moveItem(entry.index, -1)}
                          aria-label="Move left"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={entry.index === selectedList.length - 1}
                          onClick={() => moveItem(entry.index, 1)}
                          aria-label="Move right"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(entry.index)}
                          aria-label={`Remove ${entry.pattern.name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Available Uploaded Patterns + Upload New */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Add Uploaded Patterns
                </span>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="application/pdf,image/*"
                    onChange={handleQuickUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C6E] dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isUploading ? 'Uploading...' : 'Upload Files'}</span>
                  </button>
                </div>
              </div>

              <div className="mt-2 max-h-48 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                {singlePatterns.map((p) => {
                  const countInProject = selectedIds.filter((id) => id === p.id).length;
                  return (
                    <div
                      key={p.id}
                      className="px-3 py-2.5 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {p.sourceType === 'pdf' ? (
                          <FileText className="w-4 h-4 text-[#0F5C6E] dark:text-sky-400 shrink-0" />
                        ) : (
                          <FileImage className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        )}
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                          {p.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedIds((prev) => [...prev, p.id])}
                        className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F5C6E] hover:text-[#0F5C6E] dark:hover:border-sky-400 dark:hover:text-sky-300 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{countInProject > 0 ? `Add (${countInProject})` : 'Add'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {error}
              </p>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isCreating || selectedList.length < 2}
              className="min-h-[42px] px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
            >
              {isCreating ? 'Creating Project...' : 'Create Side-by-Side Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
