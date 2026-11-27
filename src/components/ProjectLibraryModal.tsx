import React, { useEffect, useRef, useState } from 'react';
import {
  Columns2,
  FileImage,
  FileText,
  FolderOpen,
  KeyRound,
  LogOut,
  Plus,
  Share2,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { AuthUser, PatternProject } from '../types/pattern';
import { DirectoryUser, fetchUserDirectory } from '../utils/api';
import { ConfirmModal } from './ConfirmModal';

interface ProjectLibraryModalProps {
  isOpen: boolean;
  currentUser: AuthUser;
  projects: PatternProject[];
  activeProjectId: string;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onUploadFile: (file: File) => Promise<void>;
  onOpenCreateComposite: () => void;
  onDeleteProject: (id: string) => Promise<void>;
  onRenameProject: (id: string, newName: string) => Promise<void>;
  onUpdateSharing: (id: string, sharedWithUsernames: string[]) => Promise<void>;
  onOpenAccount: () => void;
  onOpenAdmin: () => void;
  onLogout: () => Promise<void>;
}

export const ProjectLibraryModal: React.FC<ProjectLibraryModalProps> = ({
  isOpen,
  currentUser,
  projects,
  activeProjectId,
  onClose,
  onSelectProject,
  onUploadFile,
  onOpenCreateComposite,
  onDeleteProject,
  onRenameProject,
  onUpdateSharing,
  onOpenAccount,
  onOpenAdmin,
  onLogout,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingDeleteProject, setPendingDeleteProject] = useState<PatternProject | null>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [pendingRemoveShare, setPendingRemoveShare] = useState<{
    project: PatternProject;
    username: string;
  } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [shareUsernameInput, setShareUsernameInput] = useState('');
  const [shareError, setShareError] = useState<string | null>(null);
  const [isSavingShare, setIsSavingShare] = useState(false);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUser[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    fetchUserDirectory()
      .then((users) => setDirectoryUsers(users))
      .catch(() => {});
  }, [isOpen]);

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

  const handleAddCollaborator = async (project: PatternProject, rawUsername: string) => {
    const target = rawUsername.trim().toLowerCase();
    if (!target) return;
    setShareError(null);
    setIsSavingShare(true);
    try {
      const current = project.sharedWithUsernames || [];
      if (current.includes(target)) {
        setShareUsernameInput('');
        return;
      }
      await onUpdateSharing(project.id, [...current, target]);
      setShareUsernameInput('');
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not share pattern.');
    } finally {
      setIsSavingShare(false);
    }
  };

  const handleRemoveCollaborator = async (project: PatternProject, usernameToRemove: string) => {
    setShareError(null);
    setIsSavingShare(true);
    try {
      const next = (project.sharedWithUsernames || []).filter((u) => u !== usernameToRemove);
      await onUpdateSharing(project.id, next);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not update sharing.');
    } finally {
      setIsSavingShare(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="library-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="library-modal-title" className="text-base font-semibold text-slate-900 dark:text-white truncate">
                Saved Patterns &amp; Projects
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular truncate">
                @{currentUser.username} ·{' '}
                {currentUser.role === 'admin' ? 'Administrator' : 'User'}
              </p>
            </div>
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

        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isUploading ? 'Uploading...' : 'Import PDF / Image'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCreateComposite();
              }}
              className="min-h-[44px] px-3 inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F5C6E]/35 bg-white dark:bg-slate-800 text-[#0F5C6E] dark:text-sky-300 hover:bg-[#0F5C6E]/8 dark:hover:bg-sky-400/10 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Columns2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>New Side-by-Side Project</span>
            </button>
          </div>
          {uploadError && <p className="text-xs text-red-600 dark:text-red-400">{uploadError}</p>}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {projects.map((p) => {
            const isActive = p.id === activeProjectId;
            const isOwner = p.isOwner !== false;
            const isSharingThis = sharingId === p.id;
            const sharedList = p.sharedWithUsernames || [];
            const availableToAdd = directoryUsers.filter((u) => !sharedList.includes(u.username));
            const panelCount = p.sourceType === 'composite' ? (p.counters.panels?.length ?? 0) : 0;

            return (
              <div
                key={p.id}
                className={`p-4 ${
                  isActive ? 'bg-[#0F5C6E]/6 dark:bg-sky-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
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
                          {p.sourceType === 'composite' ? (
                            <Columns2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                          ) : p.sourceType === 'pdf' ? (
                            <FileText className="w-4 h-4 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
                          ) : (
                            <FileImage className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                          )}
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-[#0F5C6E] dark:group-hover:text-sky-300">
                            {p.name}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                          {p.sourceType === 'composite'
                            ? `SIDE-BY-SIDE (${panelCount} ${panelCount === 1 ? 'chart' : 'charts'})`
                            : p.sourceType.toUpperCase()}{' '}
                          · Row {p.counters.rowCount} · St {p.counters.stitchCount} ·{' '}
                          {p.notes.length} {p.notes.length === 1 ? 'note' : 'notes'}
                          {!isOwner && p.ownerUsername ? ` · Shared by @${p.ownerUsername}` : ''}
                          {isOwner && sharedList.length > 0 ? ` · Shared (${sharedList.length})` : ''}
                        </p>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isOwner && editingId !== p.id && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSharingId((curr) => (curr === p.id ? null : p.id));
                            setShareError(null);
                          }}
                          aria-label={`Share ${p.name}`}
                          className={`min-h-[36px] px-2.5 inline-flex items-center gap-1 rounded-lg text-xs font-medium cursor-pointer ${
                            isSharingThis
                              ? 'bg-[#0F5C6E]/10 text-[#0F5C6E] dark:bg-sky-400/15 dark:text-sky-300'
                              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Share</span>
                        </button>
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
                      </>
                    )}

                    {projects.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteProject(p)}
                        aria-label={isOwner ? `Delete ${p.name}` : `Remove shared pattern ${p.name}`}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Sharing Controls for Pattern Owner */}
                {isOwner && isSharingThis && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Each person keeps their own row counter, cursors, and margin notes for this pattern.
                    </p>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleAddCollaborator(p, shareUsernameInput);
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={shareUsernameInput}
                        onChange={(e) => setShareUsernameInput(e.target.value)}
                        placeholder="Enter username to share with..."
                        disabled={isSavingShare}
                        className="flex-1 h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                      />
                      <button
                        type="submit"
                        disabled={!shareUsernameInput.trim() || isSavingShare}
                        className="h-9 px-3 inline-flex items-center gap-1 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                      >
                        <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add</span>
                      </button>
                    </form>

                    {availableToAdd.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>Users:</span>
                        {availableToAdd.slice(0, 6).map((u) => (
                          <button
                            key={u.username}
                            type="button"
                            disabled={isSavingShare}
                            onClick={() => handleAddCollaborator(p, u.username)}
                            className="text-xs font-mono-tabular text-[#0F5C6E] dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            +@{u.username}
                          </button>
                        ))}
                      </div>
                    )}

                    {sharedList.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Shared with:
                        </p>
                        <div className="flex flex-wrap items-center gap-3">
                          {sharedList.map((uname) => (
                            <span
                              key={uname}
                              className="inline-flex items-center gap-1 text-xs font-mono-tabular text-slate-700 dark:text-slate-200"
                            >
                              <span>@{uname}</span>
                              <button
                                type="button"
                                disabled={isSavingShare}
                                onClick={() => setPendingRemoveShare({ project: p, username: uname })}
                                aria-label={`Stop sharing with ${uname}`}
                                className="text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {shareError && (
                      <p className="text-xs text-red-600 dark:text-red-400">{shareError}</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
          <span>Rowline · b{__APP_BUILD__}</span>
          <div className="flex items-center gap-3 font-sans">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAccount();
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-[#0F5C6E] dark:hover:text-sky-400 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Password</span>
            </button>
            {currentUser.role === 'admin' && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdmin();
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-[#0F5C6E] dark:hover:text-sky-400 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                await onLogout();
                onClose();
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={pendingDeleteProject !== null}
        title={
          pendingDeleteProject?.isOwner !== false
            ? `Delete "${pendingDeleteProject?.name}"?`
            : `Leave "${pendingDeleteProject?.name}"?`
        }
        description={
          pendingDeleteProject?.isOwner !== false
            ? `This will permanently delete "${pendingDeleteProject?.name}", its saved counters, notes, and collaborators' access.`
            : `Remove "${pendingDeleteProject?.name}" from your library and clear your saved row/stitch progress for it?`
        }
        confirmLabel={pendingDeleteProject?.isOwner !== false ? 'Delete Permanently' : 'Leave Pattern'}
        isBusy={isDeletingProject}
        onConfirm={async () => {
          if (!pendingDeleteProject) return;
          setIsDeletingProject(true);
          try {
            await onDeleteProject(pendingDeleteProject.id);
            setPendingDeleteProject(null);
          } finally {
            setIsDeletingProject(false);
          }
        }}
        onCancel={() => setPendingDeleteProject(null)}
      />

      <ConfirmModal
        isOpen={pendingRemoveShare !== null}
        title={`Remove @${pendingRemoveShare?.username}?`}
        description={`Stop sharing "${pendingRemoveShare?.project.name}" with @${pendingRemoveShare?.username}?`}
        confirmLabel="Remove Collaborator"
        onConfirm={async () => {
          if (!pendingRemoveShare) return;
          const target = pendingRemoveShare;
          setPendingRemoveShare(null);
          await handleRemoveCollaborator(target.project, target.username);
        }}
        onCancel={() => setPendingRemoveShare(null)}
      />
    </div>
  );
};
