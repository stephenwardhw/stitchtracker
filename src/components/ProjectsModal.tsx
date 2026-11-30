import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Check,
  Edit3,
  FolderKanban,
  LayoutGrid,
  Layers,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { KnittingProject, PatternProject } from '../types/pattern';
import { parsePinnedEntry } from '../utils/storage';
import { ConfirmModal } from './ConfirmModal';
import { PatternThumbnail } from './PatternThumbnail';

interface ProjectsModalProps {
  isOpen: boolean;
  knittingProjects: KnittingProject[];
  activeKnittingProjectId: string | null;
  patterns: PatternProject[];
  onClose: () => void;
  onSelectKnittingProject: (projectId: string | null) => Promise<void>;
  onCreateKnittingProject: (payload: {
    name: string;
    patternIds: string[];
    pinnedPatternIds: string[];
    seedFromCurrentStates: boolean;
  }) => Promise<void>;
  onUpdateKnittingProject: (
    projectId: string,
    patch: {
      name?: string;
      patternIds?: string[];
      pinnedPatternIds?: string[];
    }
  ) => Promise<void>;
  onDeleteKnittingProject: (projectId: string) => Promise<void>;
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  isOpen,
  knittingProjects,
  activeKnittingProjectId,
  patterns,
  onClose,
  onSelectKnittingProject,
  onCreateKnittingProject,
  onUpdateKnittingProject,
  onDeleteKnittingProject,
}) => {
  const [selectedEditId, setSelectedEditId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPatternIds, setNewPatternIds] = useState<string[]>([]);
  const [newPinnedIds, setNewPinnedIds] = useState<string[]>([]);
  const [seedFromCurrent, setSeedFromCurrent] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [pendingDeleteProject, setPendingDeleteProject] = useState<KnittingProject | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSelectedEditId(activeKnittingProjectId);
  }, [isOpen, activeKnittingProjectId]);

  if (!isOpen) return null;

  const editingProject = knittingProjects.find((kp) => kp.id === selectedEditId) || null;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setError('Please enter a project name.');
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      await onCreateKnittingProject({
        name: trimmed,
        patternIds: newPatternIds,
        pinnedPatternIds: newPinnedIds,
        seedFromCurrentStates: seedFromCurrent,
      });
      setNewName('');
      setNewPatternIds([]);
      setNewPinnedIds([]);
      setIsCreating(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleNewPattern = (patternId: string) => {
    setNewPatternIds((prev) => {
      if (prev.includes(patternId)) {
        setNewPinnedIds((pins) => pins.filter((p) => p !== patternId));
        return prev.filter((p) => p !== patternId);
      }
      return [...prev, patternId];
    });
  };

  const toggleNewPinned = (patternId: string) => {
    setNewPatternIds((prev) => (prev.includes(patternId) ? prev : [...prev, patternId]));
    setNewPinnedIds((prev) =>
      prev.includes(patternId) ? prev.filter((p) => p !== patternId) : [...prev, patternId]
    );
  };

  const handleToggleProjectPattern = async (project: KnittingProject, patternId: string) => {
    setError(null);
    const exists = project.patternIds.includes(patternId);
    const nextPatternIds = exists
      ? project.patternIds.filter((id) => id !== patternId)
      : [...project.patternIds, patternId];
    const nextPinned = exists
      ? project.pinnedPatternIds.filter((entry) => {
          const parsed = parsePinnedEntry(entry);
          return !parsed || parsed.patternId !== patternId;
        })
      : project.pinnedPatternIds;
    try {
      await onUpdateKnittingProject(project.id, {
        patternIds: nextPatternIds,
        pinnedPatternIds: nextPinned,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update project patterns.');
    }
  };

  const handleToggleProjectToolbarPin = async (project: KnittingProject, patternId: string) => {
    setError(null);
    const isPinned = project.pinnedPatternIds.includes(patternId);
    const nextPinned = isPinned
      ? project.pinnedPatternIds.filter((entry) => entry !== patternId)
      : [...project.pinnedPatternIds, patternId];
    const nextPatternIds =
      !isPinned && !project.patternIds.includes(patternId)
        ? [...project.patternIds, patternId]
        : project.patternIds;

    try {
      await onUpdateKnittingProject(project.id, {
        patternIds: nextPatternIds,
        pinnedPatternIds: nextPinned,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update project toolbar.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="projects-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Briefcase className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="projects-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                Knitting Projects
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Group patterns together with independent counters, notes, cursors &amp; Quick-Switch bars.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close knitting projects"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={async () => {
                await onSelectKnittingProject(null);
                onClose();
              }}
              className={`flex-1 min-w-[200px] px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                activeKnittingProjectId === null
                  ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:bg-sky-400/15 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0F5C6E]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">Personal Workspace (Default)</div>
                  <div className="text-[11px] opacity-80 truncate">All patterns with standalone progress</div>
                </div>
              </div>
              {activeKnittingProjectId === null && (
                <span className="px-2 py-0.5 rounded bg-[#0F5C6E] text-white text-[10px] font-semibold shrink-0">
                  Active
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsCreating((v) => !v);
                setError(null);
              }}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{isCreating ? 'Hide Form' : 'New Project'}</span>
            </button>
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

          {isCreating && (
            <form
              onSubmit={handleCreateSubmit}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-3.5 space-y-3"
            >
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Project name (e.g., Winter Cable Cardigan)"
                  className="flex-1 h-9 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="h-9 px-4 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Creating...' : 'Create Project'}
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seedFromCurrent}
                  onChange={(e) => setSeedFromCurrent(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#0F5C6E]"
                />
                <span>Start selected patterns with their current counters, cursors &amp; notes</span>
              </label>

              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Include Patterns &amp; Toolbar Shortcuts
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700/70 rounded-lg border border-slate-200 dark:border-slate-700">
                  {patterns.map((p) => {
                    const included = newPatternIds.includes(p.id);
                    const pinned = newPinnedIds.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={included}
                            onChange={() => toggleNewPattern(p.id)}
                            className="w-3.5 h-3.5 accent-[#0F5C6E]"
                          />
                          <span className="truncate text-slate-800 dark:text-slate-100 font-medium">
                            {p.name}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => toggleNewPinned(p.id)}
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer shrink-0 ${
                            pinned
                              ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:text-sky-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {pinned ? 'In Toolbar' : 'Pin to Bar'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </form>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {knittingProjects.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-2">
              <FolderKanban className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No multi-pattern projects yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                Create a Knitting Project to bundle multiple charts together—each project remembers its own row counts, notes, and Quick-Switch toolbar pins.
              </p>
            </div>
          ) : (
            knittingProjects.map((kp) => {
              const isActive = kp.id === activeKnittingProjectId;
              const isEditing = kp.id === editingProject?.id;

              return (
                <div
                  key={kp.id}
                  className={`p-4 space-y-3 ${
                    isActive ? 'bg-[#0F5C6E]/5 dark:bg-sky-500/10' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {renamingId === kp.id ? (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (renameDraft.trim()) {
                              await onUpdateKnittingProject(kp.id, { name: renameDraft.trim() });
                            }
                            setRenamingId(null);
                          }}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className="flex-1 h-8 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                          />
                          <button
                            type="submit"
                            className="px-2.5 h-8 rounded-lg bg-[#0F5C6E] text-white text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {kp.name}
                          </h3>
                          {isActive && (
                            <span className="px-2 py-0.5 rounded bg-[#0F5C6E] text-white text-[10px] font-semibold shrink-0">
                              Active
                            </span>
                          )}
                        </div>
                      )}
                      <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {kp.patternIds.length} {kp.patternIds.length === 1 ? 'pattern' : 'patterns'} ·{' '}
                        {kp.pinnedPatternIds.length} pinned in toolbar
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onSelectKnittingProject(kp.id);
                            onClose();
                          }}
                          className="h-8 px-3 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer"
                        >
                          Open Project
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedEditId(isEditing ? null : kp.id)}
                        className={`h-8 px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
                          isEditing
                            ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:text-sky-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isEditing ? 'Hide Patterns' : 'Manage'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(kp.id);
                          setRenameDraft(kp.name);
                        }}
                        aria-label={`Rename ${kp.name}`}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteProject(kp)}
                        aria-label={`Delete ${kp.name}`}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <span>Check patterns included in this project &amp; choose toolbar pins</span>
                      </div>
                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {patterns.map((p) => {
                          const included = kp.patternIds.includes(p.id);
                          const pinned = kp.pinnedPatternIds.includes(p.id);
                          return (
                            <div
                              key={p.id}
                              className="py-1.5 px-1 flex items-center justify-between gap-2 text-xs"
                            >
                              <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={included}
                                  onChange={() => void handleToggleProjectPattern(kp, p.id)}
                                  className="w-3.5 h-3.5 accent-[#0F5C6E]"
                                />
                                <PatternThumbnail
                                  name={p.name}
                                  sourceType={p.sourceType}
                                  thumbnailDataUrl={p.thumbnailDataUrl}
                                  className="w-6 h-6 rounded-md shrink-0"
                                  iconClassName="w-3 h-3"
                                />
                                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                  {p.name}
                                </span>
                              </label>
                              <button
                                type="button"
                                onClick={() => void handleToggleProjectToolbarPin(kp, p.id)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer shrink-0 ${
                                  pinned
                                    ? 'border-[#0F5C6E]/45 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/45 dark:text-sky-300 font-semibold'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                              >
                                {pinned ? (
                                  <Check className="w-3 h-3" />
                                ) : (
                                  <LayoutGrid className="w-3 h-3" />
                                )}
                                <span>{pinned ? 'In Toolbar' : 'Pin'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <ConfirmModal
        isOpen={pendingDeleteProject !== null}
        title={`Delete Project "${pendingDeleteProject?.name}"?`}
        description="This removes the project and its project-specific counter/note overrides. Your pattern files remain safely in the Pattern Library."
        confirmLabel="Delete Project"
        isBusy={isDeleting}
        onConfirm={async () => {
          if (!pendingDeleteProject) return;
          setIsDeleting(true);
          try {
            await onDeleteKnittingProject(pendingDeleteProject.id);
            setPendingDeleteProject(null);
          } finally {
            setIsDeleting(false);
          }
        }}
        onCancel={() => setPendingDeleteProject(null)}
      />
    </div>
  );
};
