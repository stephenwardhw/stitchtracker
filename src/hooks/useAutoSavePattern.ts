import { useCallback, useEffect, useRef, useState } from 'react';
import { PatternProject } from '../types/pattern';
import { savePatternStateToServer, saveProjectPatternStateToServer } from '../utils/api';
import { cacheProjectForUser } from '../utils/storage';

export type AutoSaveStatus = 'synced' | 'pending' | 'saving' | 'offline';

interface UseAutoSavePatternOptions {
  userId: string | null;
  project: PatternProject | null;
  activeKnittingProjectId?: string | null;
  dirtyRevision: number;
  idleDelayMs?: number;
}

export function useAutoSavePattern({
  userId,
  project,
  activeKnittingProjectId = null,
  dirtyRevision,
  idleDelayMs = 2500,
}: UseAutoSavePatternOptions) {
  const [syncStatus, setSyncStatus] = useState<AutoSaveStatus>('synced');

  const pendingSnapshotRef = useRef<{
    userId: string;
    project: PatternProject;
    knittingProjectId: string | null;
  } | null>(null);
  const latestProjectRef = useRef<PatternProject | null>(project);
  latestProjectRef.current = project;
  const activeKnittingProjectIdRef = useRef<string | null>(activeKnittingProjectId);
  activeKnittingProjectIdRef.current = activeKnittingProjectId;

  const timerRef = useRef<number | null>(null);
  const lastHandledRevisionRef = useRef<number>(0);

  const performSync = useCallback(
    async (
      snapshot: { userId: string; project: PatternProject; knittingProjectId: string | null },
      keepalive = false
    ) => {
      const { project: proj, knittingProjectId } = snapshot;
      // Clear pending marker optimistically; restore if network fails
      if (
        pendingSnapshotRef.current &&
        pendingSnapshotRef.current.project.id === proj.id &&
        pendingSnapshotRef.current.project.updatedAt === proj.updatedAt &&
        pendingSnapshotRef.current.knittingProjectId === knittingProjectId
      ) {
        pendingSnapshotRef.current = null;
      }

      if (!keepalive) {
        setSyncStatus('saving');
      }

      try {
        if (knittingProjectId) {
          await saveProjectPatternStateToServer(
            knittingProjectId,
            proj.id,
            {
              currentPage: proj.currentPage,
              cursor: proj.cursor,
              counters: proj.counters,
              notes: proj.notes,
              updatedAt: proj.updatedAt,
            },
            keepalive
          );
        } else {
          await savePatternStateToServer(
            proj.id,
            {
              currentPage: proj.currentPage,
              pageCount: proj.pageCount,
              cursor: proj.cursor,
              counters: proj.counters,
              notes: proj.notes,
            },
            keepalive
          );
        }
        if (!keepalive && !pendingSnapshotRef.current) {
          setSyncStatus('synced');
        }
      } catch {
        // Retain snapshot if no newer change replaced it so it retries on reconnect
        if (!pendingSnapshotRef.current) {
          pendingSnapshotRef.current = snapshot;
        }
        if (!keepalive) {
          setSyncStatus('offline');
        }
      }
    },
    []
  );

  // Schedule idle auto-save whenever user mutates the active pattern
  useEffect(() => {
    if (!userId) {
      pendingSnapshotRef.current = null;
      return;
    }
    const activeProj = latestProjectRef.current;
    if (!activeProj || dirtyRevision === 0) return;
    if (dirtyRevision === lastHandledRevisionRef.current) return;
    lastHandledRevisionRef.current = dirtyRevision;

    const knittingProjectId = activeKnittingProjectIdRef.current;
    const snapshot = { userId, project: activeProj, knittingProjectId };
    pendingSnapshotRef.current = snapshot;

    // Persist immediately to local IndexedDB for instant offline safety when in personal workspace
    if (!knittingProjectId) {
      cacheProjectForUser(userId, activeProj).catch(() => {});
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('offline');
      return;
    }

    setSyncStatus('pending');
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const latest = pendingSnapshotRef.current;
      if (latest) {
        void performSync(latest, false);
      }
    }, idleDelayMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [userId, dirtyRevision, idleDelayMs, performSync]);

  // If switching patterns or projects while a change is still inside the idle window, save immediately
  useEffect(() => {
    const activeId = project?.id;
    const activeKpId = activeKnittingProjectId;
    return () => {
      const pending = pendingSnapshotRef.current;
      if (
        pending &&
        (pending.project.id === activeId || pending.knittingProjectId === activeKpId)
      ) {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        void performSync(pending, true);
      }
    };
  }, [project?.id, activeKnittingProjectId, performSync]);

  // Auto-sync immediately when browser backgrounds/closes or regains network connectivity
  useEffect(() => {
    const handleBackground = () => {
      if (document.visibilityState === 'hidden' && pendingSnapshotRef.current) {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        void performSync(pendingSnapshotRef.current, true);
      }
    };

    const handlePageHide = () => {
      if (pendingSnapshotRef.current) {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        void performSync(pendingSnapshotRef.current, true);
      }
    };

    const handleOnline = () => {
      if (pendingSnapshotRef.current) {
        void performSync(pendingSnapshotRef.current, false);
      }
    };

    document.addEventListener('visibilitychange', handleBackground);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleBackground);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('online', handleOnline);
    };
  }, [performSync]);

  const hasUnsavedChanges = useCallback(() => pendingSnapshotRef.current !== null, []);

  const syncPendingNow = useCallback(async () => {
    const pending = pendingSnapshotRef.current;
    if (!pending) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    await performSync(pending, false);
  }, [performSync]);

  const markSynced = useCallback(() => {
    pendingSnapshotRef.current = null;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
  }, []);

  const markOffline = useCallback(() => {
    setSyncStatus('offline');
  }, []);

  return {
    syncStatus,
    hasUnsavedChanges,
    syncPendingNow,
    markSynced,
    markOffline,
  };
}
