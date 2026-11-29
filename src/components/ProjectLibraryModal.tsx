import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crop,
  FolderOpen,
  Globe,
  Grid,
  ImagePlus,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Pencil,
  Plus,
  Scissors,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { AuthUser, PatternProject } from '../types/pattern';
import { DirectoryUser, fetchUserDirectory } from '../utils/api';
import { getFormattedBuildInfo } from '../utils/buildInfo';
import { formatPinnedEntry, parsePinnedEntry } from '../utils/storage';
import { fileToThumbnailDataUrl } from '../utils/thumbnail';
import { ConfirmModal } from './ConfirmModal';
import { PatternThumbnail } from './PatternThumbnail';

type LibraryScope = 'all' | 'mine' | 'community';

interface ProjectLibraryModalProps {
  isOpen: boolean;
  currentUser: AuthUser;
  projects: PatternProject[];
  activeProjectId: string;
  pinnedPatternIds: string[];
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onUploadFile: (file: File) => Promise<void>;
  onOpenGridBuilder: () => void;
  onEditGridPattern: (id: string) => Promise<void>;
  onOpenCropForProject: (id: string, mode: 'display' | 'thumbnail' | 'capture') => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onRenameProject: (id: string, newName: string) => Promise<void>;
  onTogglePublic: (id: string, nextIsPublic: boolean) => Promise<void>;
  onUpdateSharing: (id: string, sharedWithUsernames: string[]) => Promise<void>;
  onUpdateThumbnail: (id: string, thumbnailDataUrl: string | null) => Promise<void>;
  onTogglePinPattern: (id: string) => void;
  onSetPinnedPatterns: (ids: string[]) => void;
  onOpenAccount: () => void;
  onOpenAdmin: () => void;
  onLogout: () => Promise<void>;
}

export const ProjectLibraryModal: React.FC<ProjectLibraryModalProps> = ({
  isOpen,
  currentUser,
  projects,
  activeProjectId,
  pinnedPatternIds,
  onClose,
  onSelectProject,
  onUploadFile,
  onOpenGridBuilder,
  onEditGridPattern,
  onOpenCropForProject,
  onDeleteProject,
  onRenameProject,
  onTogglePublic,
  onUpdateSharing,
  onUpdateThumbnail,
  onTogglePinPattern,
  onSetPinnedPatterns,
  onOpenAccount,
  onOpenAdmin,
  onLogout,
}) => {
  const buildInfo = getFormattedBuildInfo();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [libraryScope, setLibraryScope] = useState<LibraryScope>('all');
  const [togglingPublicId, setTogglingPublicId] = useState<string | null>(null);
  const [loadingEditGridId, setLoadingEditGridId] = useState<string | null>(null);
  const [thumbTargetId, setThumbTargetId] = useState<string | null>(null);
  const [uploadingThumbId, setUploadingThumbId] = useState<string | null>(null);
  const [pendingDeleteThumbProject, setPendingDeleteThumbProject] =
    useState<PatternProject | null>(null);
  const [isRemovingThumb, setIsRemovingThumb] = useState(false);
  const [pendingDeleteProject, setPendingDeleteProject] = useState<PatternProject | null>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [pendingRemoveShare, setPendingRemoveShare] = useState<{
    project: PatternProject;
    username: string;
  } | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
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

  const countsByScope = useMemo(() => {
    let mine = 0;
    let community = 0;
    for (const p of projects) {
      if (p.isOwner !== false) mine++;
      else community++;
    }
    return { all: projects.length, mine, community };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^@+/, '');
    return projects.filter((p) => {
      const isOwner = p.isOwner !== false;
      if (libraryScope === 'mine' && !isOwner) return false;
      if (libraryScope === 'community' && isOwner) return false;
      if (!q) return true;

      const nameMatch = p.name.toLowerCase().includes(q);
      const ownerUname = (p.ownerUsername || currentUser.username).toLowerCase();
      const ownerDname = (p.ownerDisplayName || currentUser.displayName || '').toLowerCase();
      const userMatch = ownerUname.includes(q) || ownerDname.includes(q);
      return nameMatch || userMatch;
    });
  }, [projects, searchQuery, libraryScope, currentUser.username, currentUser.displayName]);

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

  const triggerThumbnailUpload = (patternId: string) => {
    setUploadError(null);
    setThumbTargetId(patternId);
    thumbInputRef.current?.click();
  };

  const handleThumbFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = thumbTargetId;
    e.target.value = '';
    setThumbTargetId(null);
    if (!file || !targetId) return;

    setUploadError(null);
    setUploadingThumbId(targetId);
    try {
      const dataUrl = await fileToThumbnailDataUrl(file, 160);
      await onUpdateThumbnail(targetId, dataUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload thumbnail image.');
    } finally {
      setUploadingThumbId(null);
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
      const msg = err instanceof Error ? err.message : 'Could not update sharing.';
      setShareError(msg);
      throw new Error(msg);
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
        className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="library-modal-title" className="text-base font-semibold text-slate-900 dark:text-white truncate">
                Pattern Library
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular truncate">
                @{currentUser.username} ·{' '}
                {currentUser.role === 'admin' ? 'Administrator' : 'User'} · {projects.length} available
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

        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <input
            ref={thumbInputRef}
            type="file"
            accept="image/*"
            onChange={handleThumbFileChange}
            className="hidden"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[42px] px-3 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isUploading ? 'Uploading...' : 'Import PDF / Image'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenGridBuilder}
              className="w-full min-h-[42px] px-3 inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F5C6E]/35 dark:border-sky-400/35 bg-white dark:bg-slate-800 text-[#0F5C6E] dark:text-sky-300 hover:bg-[#0F5C6E]/5 dark:hover:bg-sky-400/10 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Grid className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Create Grid Pattern</span>
            </button>
          </div>

          {/* Search & Scope Filter */}
          <div className="space-y-2">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by pattern name or user (@username or name)..."
                aria-label="Search patterns by name or user"
                className="w-full h-10 pl-9 pr-8 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F5C6E]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear pattern search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setLibraryScope('all')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    libraryScope === 'all'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  All ({countsByScope.all})
                </button>
                <button
                  type="button"
                  onClick={() => setLibraryScope('mine')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    libraryScope === 'mine'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  My Patterns ({countsByScope.mine})
                </button>
                <button
                  type="button"
                  onClick={() => setLibraryScope('community')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    libraryScope === 'community'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Shared &amp; Public ({countsByScope.community})
                </button>
              </div>

              {projects.length > 0 && (
                <div className="flex items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <LayoutGrid className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
                    <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                      {pinnedPatternIds.length}
                    </span>{' '}
                    pinned
                  </span>
                  <button
                    type="button"
                    onClick={() => onSetPinnedPatterns(projects.map((proj) => proj.id))}
                    disabled={pinnedPatternIds.length === projects.length}
                    className="font-semibold text-[#0F5C6E] dark:text-sky-400 hover:underline disabled:opacity-40 cursor-pointer"
                  >
                    Pin All
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetPinnedPatterns([])}
                    disabled={pinnedPatternIds.length === 0}
                    className="font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:underline disabled:opacity-40 cursor-pointer"
                  >
                    Clear Bar
                  </button>
                </div>
              )}
            </div>
          </div>
          {uploadError && <p className="text-xs text-red-600 dark:text-red-400">{uploadError}</p>}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {filteredProjects.length === 0 && (
            <div className="px-6 py-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No matching patterns found
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Try searching a different pattern title, username, or switch the filter above.
              </p>
              {(searchQuery || libraryScope !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setLibraryScope('all');
                  }}
                  className="mt-2 inline-flex items-center px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#0F5C6E] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
            </div>
          )}
          {filteredProjects.map((p) => {
            const isActive = p.id === activeProjectId;
            const isPinned = pinnedPatternIds.includes(p.id);
            const pinnedPagesForPattern = pinnedPatternIds
              .map((entry) => parsePinnedEntry(entry))
              .filter(
                (parsed): parsed is NonNullable<ReturnType<typeof parsePinnedEntry>> =>
                  Boolean(parsed && parsed.patternId === p.id && parsed.pageNumber !== null)
              )
              .map((parsed) => parsed.pageNumber as number);
            const isOwner = p.isOwner !== false;
            const isPublic = Boolean(p.isPublic);
            const isSharingThis = sharingId === p.id;
            const isUploadingThumb = uploadingThumbId === p.id;
            const isTogglingPublic = togglingPublicId === p.id;
            const isLoadingEditGrid = loadingEditGridId === p.id;
            const sharedList = p.sharedWithUsernames || [];
            const isExplicitlySharedWithMe = !isOwner && sharedList.includes(currentUser.username);
            const availableToAdd = directoryUsers.filter((u) => !sharedList.includes(u.username));
            const authorName =
              p.ownerDisplayName && p.ownerDisplayName !== p.ownerUsername
                ? `${p.ownerDisplayName} (@${p.ownerUsername})`
                : `@${p.ownerUsername || currentUser.username}`;

            return (
              <div
                key={p.id}
                className={`p-4 ${
                  isActive ? 'bg-[#0F5C6E]/6 dark:bg-sky-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  {/* Pattern Thumbnail Slot (clickable to upload when owner) */}
                  {isOwner ? (
                    <button
                      type="button"
                      disabled={isUploadingThumb}
                      onClick={() => triggerThumbnailUpload(p.id)}
                      title={
                        p.thumbnailDataUrl
                          ? `Change thumbnail for ${p.name}`
                          : `Upload thumbnail for ${p.name}`
                      }
                      aria-label={
                        p.thumbnailDataUrl
                          ? `Change thumbnail for ${p.name}`
                          : `Upload thumbnail for ${p.name}`
                      }
                      className="group relative shrink-0 rounded-xl cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0F5C6E]"
                    >
                      <PatternThumbnail
                        name={p.name}
                        sourceType={p.sourceType}
                        thumbnailDataUrl={p.thumbnailDataUrl}
                        className="w-12 h-12 rounded-xl"
                        iconClassName="w-5 h-5"
                      />
                      <span className="absolute inset-0 rounded-xl bg-slate-950/45 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <ImagePlus className="w-4 h-4" aria-hidden="true" />
                      </span>
                    </button>
                  ) : (
                    <PatternThumbnail
                      name={p.name}
                      sourceType={p.sourceType}
                      thumbnailDataUrl={p.thumbnailDataUrl}
                      className="w-12 h-12 rounded-xl"
                      iconClassName="w-5 h-5"
                    />
                  )}

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="min-w-0">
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
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-[#0F5C6E] dark:group-hover:text-sky-300">
                              {p.name}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                            {p.sourceType.toUpperCase()} · {isPublic ? 'Public' : 'Private'} · Row{' '}
                            {p.counters.rowCount} · St {p.counters.stitchCount} · {p.notes.length}{' '}
                            {p.notes.length === 1 ? 'note' : 'notes'}
                            {!isOwner ? ` · By ${authorName}` : ''}
                            {isOwner && sharedList.length > 0 ? ` · Shared (${sharedList.length})` : ''}
                          </p>
                        </button>
                      )}
                    </div>

                    {editingId !== p.id && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onTogglePinPattern(p.id)}
                          aria-pressed={isPinned}
                          title={
                            isPinned
                              ? `Remove ${p.name} from the top Quick-Switch Bar`
                              : `Add ${p.name} to the top Quick-Switch Bar`
                          }
                          className={`min-h-[32px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            isPinned
                              ? 'border-[#0F5C6E]/45 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/45 dark:bg-sky-400/15 dark:text-sky-300 font-semibold'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {isPinned ? (
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{isPinned ? 'In Toolbar' : 'Add to Toolbar'}</span>
                        </button>

                        {(p.sourceType === 'image' || p.sourceType === 'pdf') && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                setUploadError(null);
                                try {
                                  await onOpenCropForProject(p.id, 'display');
                                } catch (err) {
                                  setUploadError(
                                    err instanceof Error ? err.message : 'Unable to open crop editor.'
                                  );
                                }
                              }}
                              className="min-h-[32px] px-2 inline-flex items-center gap-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {p.sourceType === 'pdf'
                                  ? p.cursor.pageCrops && Object.keys(p.cursor.pageCrops).length > 0
                                    ? 'Edit Page Crops'
                                    : 'Crop Pages'
                                  : p.cursor.imageCrop
                                  ? 'Edit Crop'
                                  : 'Crop Borders'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                setUploadError(null);
                                try {
                                  await onOpenCropForProject(p.id, 'capture');
                                } catch (err) {
                                  setUploadError(
                                    err instanceof Error ? err.message : 'Unable to open capture editor.'
                                  );
                                }
                              }}
                              title="Capture a region from this pattern as a new pattern entry"
                              className="min-h-[32px] px-2 inline-flex items-center gap-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Capture Clip</span>
                            </button>

                            {p.sourceType === 'pdf' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setUploadError(null);
                                  try {
                                    await onOpenCropForProject(p.id, 'thumbnail');
                                  } catch (err) {
                                    setUploadError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to open page thumbnail selector.'
                                    );
                                  }
                                }}
                                title="Select and pin a thumbnail for a specific page of this PDF"
                                className="min-h-[32px] px-2 inline-flex items-center gap-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Thumb from Page</span>
                              </button>
                            )}
                          </>
                        )}

                        {pinnedPagesForPattern.map((pageNum) => (
                          <button
                            key={`${p.id}-p-${pageNum}`}
                            type="button"
                            onClick={() => onTogglePinPattern(formatPinnedEntry(p.id, pageNum))}
                            title={`Unpin Page ${pageNum} from Quick-Switch Bar`}
                            className="min-h-[30px] px-2 inline-flex items-center gap-1 rounded-lg border border-[#0F5C6E]/35 bg-[#0F5C6E]/8 text-[#0F5C6E] dark:border-sky-400/35 dark:bg-sky-400/12 dark:text-sky-300 text-[11px] font-mono-tabular font-semibold cursor-pointer hover:bg-red-50 hover:text-red-600 hover:border-red-300 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                          >
                            <span>P{pageNum}</span>
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        ))}

                        {isOwner && (
                          <>
                            <button
                              type="button"
                              disabled={isTogglingPublic}
                              onClick={async () => {
                                setUploadError(null);
                                setTogglingPublicId(p.id);
                                try {
                                  await onTogglePublic(p.id, !isPublic);
                                } catch (err) {
                                  setUploadError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not update pattern visibility.'
                                  );
                                } finally {
                                  setTogglingPublicId(null);
                                }
                              }}
                              aria-pressed={isPublic}
                              title={
                                isPublic
                                  ? 'Public — visible to all signed-in users. Click to make Private.'
                                  : 'Private — visible only to you and invited users. Click to make Public.'
                              }
                              className={`min-h-[32px] px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                                isPublic
                                  ? 'border-emerald-600/35 bg-emerald-50 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {isPublic ? (
                                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>{isTogglingPublic ? 'Saving...' : isPublic ? 'Public' : 'Private'}</span>
                            </button>

                            {p.hasGridData && (
                              <button
                                type="button"
                                disabled={isLoadingEditGrid}
                                onClick={async () => {
                                  setUploadError(null);
                                  setLoadingEditGridId(p.id);
                                  try {
                                    await onEditGridPattern(p.id);
                                  } catch (err) {
                                    setUploadError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to open custom grid editor.'
                                    );
                                  } finally {
                                    setLoadingEditGridId(null);
                                  }
                                }}
                                className="min-h-[32px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-[#0F5C6E]/30 bg-white dark:bg-slate-800 text-[#0F5C6E] dark:text-sky-300 hover:bg-[#0F5C6E]/8 text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{isLoadingEditGrid ? 'Opening...' : 'Edit Grid'}</span>
                              </button>
                            )}

                            {p.sourceType === 'image' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setUploadError(null);
                                  try {
                                    await onOpenCropForProject(p.id, 'thumbnail');
                                  } catch (err) {
                                    setUploadError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to open thumbnail selector.'
                                    );
                                  }
                                }}
                                className="min-h-[32px] px-2 inline-flex items-center gap-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Thumb from Image</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={isUploadingThumb}
                              onClick={() => triggerThumbnailUpload(p.id)}
                              className="min-h-[32px] px-2 inline-flex items-center gap-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                            >
                              <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {isUploadingThumb
                                  ? 'Saving...'
                                  : p.thumbnailDataUrl
                                  ? 'Upload Thumb'
                                  : 'Set Thumb'}
                              </span>
                            </button>

                            {p.thumbnailDataUrl && (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmError(null);
                                  setPendingDeleteThumbProject(p);
                                }}
                                aria-label={`Remove thumbnail for ${p.name}`}
                                className="min-h-[32px] px-2 rounded-lg text-xs font-medium text-slate-500 hover:text-red-600 hover:bg-red-50 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                Clear Thumb
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setSharingId((curr) => (curr === p.id ? null : p.id));
                                setShareError(null);
                              }}
                              aria-label={`Share ${p.name}`}
                              className={`min-h-[32px] px-2 inline-flex items-center gap-1 rounded-lg text-xs font-medium cursor-pointer ${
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
                              className="min-h-[32px] px-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Rename
                            </button>
                          </>
                        )}

                        {projects.length > 1 && (isOwner || isExplicitlySharedWithMe) && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmError(null);
                              setPendingDeleteProject(p);
                            }}
                            aria-label={isOwner ? `Delete ${p.name}` : `Remove shared pattern ${p.name}`}
                            className="min-w-[32px] min-h-[32px] ml-auto flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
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
                                onClick={() => {
                                  setConfirmError(null);
                                  setPendingRemoveShare({ project: p, username: uname });
                                }}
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
          <span>
            Rowline · {buildInfo.buildLabel}
            {buildInfo.formattedTime ? ` · ${buildInfo.formattedTime}` : ''}
          </span>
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
        error={pendingDeleteProject ? confirmError : null}
        onConfirm={async () => {
          if (!pendingDeleteProject) return;
          setConfirmError(null);
          setIsDeletingProject(true);
          try {
            await onDeleteProject(pendingDeleteProject.id);
            setPendingDeleteProject(null);
          } catch (err) {
            setConfirmError(
              err instanceof Error ? err.message : 'Unable to delete pattern.'
            );
          } finally {
            setIsDeletingProject(false);
          }
        }}
        onCancel={() => {
          setConfirmError(null);
          setPendingDeleteProject(null);
        }}
      />

      <ConfirmModal
        isOpen={pendingDeleteThumbProject !== null}
        title={`Remove thumbnail for "${pendingDeleteThumbProject?.name}"?`}
        description="This will remove the custom thumbnail image and show the default pattern icon instead."
        confirmLabel="Remove Thumbnail"
        isBusy={isRemovingThumb}
        error={pendingDeleteThumbProject ? confirmError : null}
        onConfirm={async () => {
          if (!pendingDeleteThumbProject) return;
          setConfirmError(null);
          setIsRemovingThumb(true);
          try {
            await onUpdateThumbnail(pendingDeleteThumbProject.id, null);
            setPendingDeleteThumbProject(null);
          } catch (err) {
            setConfirmError(
              err instanceof Error ? err.message : 'Unable to remove thumbnail.'
            );
          } finally {
            setIsRemovingThumb(false);
          }
        }}
        onCancel={() => {
          setConfirmError(null);
          setPendingDeleteThumbProject(null);
        }}
      />

      <ConfirmModal
        isOpen={pendingRemoveShare !== null}
        title={`Remove @${pendingRemoveShare?.username}?`}
        description={`Stop sharing "${pendingRemoveShare?.project.name}" with @${pendingRemoveShare?.username}?`}
        confirmLabel="Remove Collaborator"
        isBusy={isSavingShare}
        error={pendingRemoveShare ? confirmError : null}
        onConfirm={async () => {
          if (!pendingRemoveShare) return;
          setConfirmError(null);
          const target = pendingRemoveShare;
          try {
            await handleRemoveCollaborator(target.project, target.username);
            setPendingRemoveShare(null);
          } catch (err) {
            setConfirmError(
              err instanceof Error ? err.message : 'Could not update sharing.'
            );
          }
        }}
        onCancel={() => {
          setConfirmError(null);
          setPendingRemoveShare(null);
        }}
      />
    </div>
  );
};
