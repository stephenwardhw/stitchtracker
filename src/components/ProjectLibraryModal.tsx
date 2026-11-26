import React, { useRef, useState } from 'react';
import { FileImage, FileText, FolderOpen, Plus, Trash2, X } from 'lucide-react';
import { PatternProject } from '../types/pattern';

interface ProjectLibraryModalProps {
  isOpen: boolean;
  projects: PatternProject[];
  activeProjectId: string;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onUploadFile: (file: File) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onRenameProject: (id: string, newName: string) => Promise<void>;
}

export const ProjectLibraryModal: React.FC<ProjectLibraryModalProps> = ({
  isOpen,
  projects,
  activeProjectId,
  onClose,
  onSelectProject,
  onUploadFile,
  onDeleteProject,
  onRenameProject,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setIsUploading(true);
    try {
      await onUploadFile(file);
      onClose();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to load file.');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="library-modal-title"
    >
      <div className="w-full sm:max-w-lg max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400" aria-hidden="true" />
            <h2 id="library-modal-title" className="text-base font-semibold text-slate-900 dark:text-white">
              Saved Patterns
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pattern library"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{isUploading ? 'Loading Pattern...' : 'Import PDF or Image Pattern'}</span>
          </button>
          {uploadError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{uploadError}</p>}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {projects.map((p) => {
            const isActive = p.id === activeProjectId;
            return (
              <div
                key={p.id}
                className={`p-4 flex items-center justify-between gap-3 ${
                  isActive ? 'bg-[#0F5C6E]/6 dark:bg-sky-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {editingId === p.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (nameDraft.trim()) {
                          onRenameProject(p.id, nameDraft.trim());
                        }
                        setEditingId(null);
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        className="flex-1 h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                      <button
                        type="submit"
                        className="px-3 h-9 rounded-lg bg-[#0F5C6E] text-white text-xs font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProject(p.id);
                        onClose();
                      }}
                      className="w-full text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-2">
                        {p.sourceType === 'pdf' ? (
                          <FileText className="w-4 h-4 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <FileImage className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                        )}
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-[#0F5C6E] dark:group-hover:text-sky-300">
                          {p.name}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {p.sourceType.toUpperCase()} · Row {p.counters.rowCount} · {p.notes.length}{' '}
                        {p.notes.length === 1 ? 'note' : 'notes'}
                      </p>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {editingId !== p.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(p.id);
                        setNameDraft(p.name);
                      }}
                      className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Rename
                    </button>
                  )}

                  {projects.length > 1 && (
                    confirmDeleteId === p.id ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteProject(p.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        aria-label={`Delete ${p.name}`}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-between text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
          <span>Rowline · Build {__APP_BUILD__}</span>
          <span>Offline Local Storage</span>
        </div>
      </div>
    </div>
  );
};
