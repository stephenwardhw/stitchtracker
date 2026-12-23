import {
  AdminUserSummary,
  AuthUser,
  CounterState,
  CursorState,
  CustomGridData,
  KnittingProject,
  LibraryFolder,
  PatternNote,
  PatternSourceType,
  ProjectPatternStateSnapshot,
  UserPreferences,
  UserRole,
} from '../types/pattern';

export interface ServerPatternSummary {
  id: string;
  name: string;
  sourceType: PatternSourceType;
  mimeType: string;
  pageCount: number;
  thumbnailDataUrl?: string | null;
  folderId?: string | null;
  hasGridData?: boolean;
  isPublic?: boolean;
  isOwner: boolean;
  ownerUsername: string;
  ownerDisplayName?: string;
  sharedWithUsernames: string[];
  isSample?: boolean;
  currentPage: number;
  cursor: CursorState;
  counters: CounterState;
  notes: PatternNote[];
  createdAt?: number;
  updatedAt: number;
  lastAccessedAt?: number;
}

export interface DirectoryUser {
  username: string;
  displayName: string;
}

function tryParseJson(raw: string): { ok: true; data: unknown } | { ok: false } {
  if (!raw || !raw.trim()) {
    return { ok: false };
  }
  try {
    return { ok: true, data: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'Rowline');
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers,
  });

  const rawText = await res.text();
  const parsed = tryParseJson(rawText);
  const looksLikeHtml = rawText.trimStart().startsWith('<');

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    if (parsed.ok && parsed.data && typeof parsed.data === 'object') {
      const errObj = parsed.data as { error?: unknown };
      if (typeof errObj.error === 'string' && errObj.error.trim()) {
        msg = errObj.error;
      }
    } else if (looksLikeHtml) {
      msg = `Server returned an unexpected HTML response (${res.status}). Ensure the Rowline backend is running on this host.`;
    }
    throw new Error(msg);
  }

  if (!parsed.ok) {
    if (looksLikeHtml || res.redirected) {
      throw new Error(
        'Received an HTML page instead of an API response. Make sure you are accessing the site through the running Rowline server and your browser session is signed in.'
      );
    }
    throw new Error('Server returned an invalid non-JSON response.');
  }

  return parsed.data as T;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export interface SessionStatus {
  user: AuthUser | null;
  hasAdmin: boolean;
  requiresSetupCode: boolean;
  adminNetworkAllowed: boolean;
}

export async function getSessionStatus(): Promise<SessionStatus> {
  return apiFetch<SessionStatus>('/api/auth/me');
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const data = await getSessionStatus();
  return data.user;
}

export async function registerAccount(
  username: string,
  displayName: string,
  password: string
): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, displayName, password }),
  });
  return data.user;
}

export async function loginAccount(username: string, password: string): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  return data.user;
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<AuthUser> {
  const data = await apiFetch<{ ok: boolean; user: AuthUser }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return data.user;
}

export async function resetPasswordWithCode(
  username: string,
  resetCode: string,
  newPassword: string
): Promise<AuthUser> {
  const data = await apiFetch<{ ok: boolean; user: AuthUser }>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ username, resetCode, newPassword }),
  });
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export async function bootstrapInitialAdmin(setupCode?: string): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/admin/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ setupCode }),
  });
  return data.user;
}

export async function fetchAdminUsers(): Promise<{
  users: AdminUserSummary[];
  stats: { totalUsers: number; adminCount: number; totalPatterns: number };
}> {
  return apiFetch<{
    users: AdminUserSummary[];
    stats: { totalUsers: number; adminCount: number; totalPatterns: number };
  }>('/api/admin/users');
}

export async function createAdminUser(payload: {
  username: string;
  displayName: string;
  password: string;
  role: UserRole;
}): Promise<AdminUserSummary> {
  const data = await apiFetch<{ user: AdminUserSummary }>('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.user;
}

export async function updateAdminUser(
  userId: string,
  patch: { displayName?: string; role?: UserRole }
): Promise<AdminUserSummary> {
  const data = await apiFetch<{ user: AdminUserSummary }>(
    `/api/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return data.user;
}

export async function generateAdminResetCode(userId: string): Promise<{
  username: string;
  resetCode: string;
  expiresAt: number;
}> {
  return apiFetch<{ username: string; resetCode: string; expiresAt: number }>(
    `/api/admin/users/${encodeURIComponent(userId)}/reset-token`,
    {
      method: 'POST',
    }
  );
}

export async function setAdminUserPassword(userId: string, newPassword: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}/reset-password`,
    {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }
  );
}

export async function deleteAdminUser(userId: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export async function setActivePatternOnServer(
  patternId: string
): Promise<{ lastAccessedAt?: number }> {
  const data = await apiFetch<{ ok: boolean; lastAccessedAt?: number }>('/api/auth/active-pattern', {
    method: 'PUT',
    body: JSON.stringify({ patternId }),
  });
  return { lastAccessedAt: data.lastAccessedAt };
}

export async function setPinnedPatternsOnServer(patternIds: string[]): Promise<string[]> {
  const data = await apiFetch<{ ok: boolean; pinnedPatternIds: string[] }>(
    '/api/auth/pinned-patterns',
    {
      method: 'PUT',
      body: JSON.stringify({ patternIds }),
    }
  );
  return data.pinnedPatternIds;
}

export async function saveUserPreferencesOnServer(
  preferences: UserPreferences
): Promise<UserPreferences> {
  const data = await apiFetch<{ ok: boolean; preferences: UserPreferences }>(
    '/api/auth/preferences',
    {
      method: 'PUT',
      body: JSON.stringify({ preferences }),
    }
  );
  return data.preferences;
}

export async function fetchUserDirectory(): Promise<DirectoryUser[]> {
  const data = await apiFetch<{ users: DirectoryUser[] }>('/api/users/directory');
  return data.users;
}

export async function fetchServerPatterns(): Promise<{
  patterns: ServerPatternSummary[];
  lastActivePatternId: string | null;
  lastActiveProjectId: string | null;
  pinnedPatternIds: string[];
}> {
  return apiFetch<{
    patterns: ServerPatternSummary[];
    lastActivePatternId: string | null;
    lastActiveProjectId: string | null;
    pinnedPatternIds: string[];
  }>('/api/patterns');
}

export async function fetchPatternBinary(patternId: string): Promise<ArrayBuffer> {
  const res = await fetch(`/api/patterns/${encodeURIComponent(patternId)}/file`, {
    credentials: 'include',
    headers: { 'X-Requested-With': 'Rowline' },
  });
  if (!res.ok) {
    throw new Error(`Unable to load pattern file (${res.status})`);
  }
  return res.arrayBuffer();
}

export async function uploadPatternToServer(payload: {
  id?: string;
  name: string;
  sourceType: PatternSourceType;
  mimeType: string;
  pageCount: number;
  fileData: ArrayBuffer;
  currentPage: number;
  cursor: CursorState;
  counters: CounterState;
  notes: PatternNote[];
  thumbnailDataUrl?: string | null;
  folderId?: string | null;
  isSample?: boolean;
  isPublic?: boolean;
  gridData?: CustomGridData | null;
}): Promise<ServerPatternSummary> {
  const data = await apiFetch<{ pattern: ServerPatternSummary }>('/api/patterns', {
    method: 'POST',
    body: JSON.stringify({
      id: payload.id,
      name: payload.name,
      sourceType: payload.sourceType,
      mimeType: payload.mimeType,
      pageCount: payload.pageCount,
      fileDataBase64: arrayBufferToBase64(payload.fileData),
      currentPage: payload.currentPage,
      cursor: payload.cursor,
      counters: payload.counters,
      notes: payload.notes,
      thumbnailDataUrl: payload.thumbnailDataUrl ?? null,
      folderId: payload.folderId ?? null,
      isSample: payload.isSample,
      isPublic: payload.isPublic,
      gridData: payload.gridData ?? null,
    }),
  });
  return data.pattern;
}

export async function fetchPatternGridData(patternId: string): Promise<CustomGridData> {
  const data = await apiFetch<{ gridData: CustomGridData }>(
    `/api/patterns/${encodeURIComponent(patternId)}/grid`
  );
  return data.gridData;
}

export async function updatePatternGridOnServer(
  patternId: string,
  payload: {
    name: string;
    fileData: ArrayBuffer;
    gridData: CustomGridData;
    isPublic?: boolean;
  }
): Promise<{
  name: string;
  isPublic: boolean;
  hasGridData: boolean;
  updatedAt: number;
}> {
  return apiFetch<{
    ok: boolean;
    name: string;
    isPublic: boolean;
    hasGridData: boolean;
    updatedAt: number;
  }>(`/api/patterns/${encodeURIComponent(patternId)}/grid`, {
    method: 'PUT',
    body: JSON.stringify({
      name: payload.name,
      fileDataBase64: arrayBufferToBase64(payload.fileData),
      gridData: payload.gridData,
      isPublic: payload.isPublic,
    }),
  });
}

export async function savePatternStateToServer(
  patternId: string,
  state: {
    currentPage: number;
    pageCount?: number;
    cursor: CursorState;
    counters: CounterState;
    notes: PatternNote[];
  },
  keepalive = false
): Promise<{ updatedAt: number }> {
  return apiFetch<{ ok: boolean; updatedAt: number }>(
    `/api/patterns/${encodeURIComponent(patternId)}/state`,
    {
      method: 'PUT',
      keepalive,
      body: JSON.stringify(state),
    }
  );
}

export async function updatePatternMetaOnServer(
  patternId: string,
  patch: { name?: string; sharedWithUsernames?: string[]; isPublic?: boolean }
): Promise<{ name: string; sharedWithUsernames: string[]; isPublic: boolean; updatedAt: number }> {
  return apiFetch<{
    ok: boolean;
    name: string;
    sharedWithUsernames: string[];
    isPublic: boolean;
    updatedAt: number;
  }>(`/api/patterns/${encodeURIComponent(patternId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function updatePatternThumbnailOnServer(
  patternId: string,
  thumbnailDataUrl: string | null
): Promise<{ thumbnailDataUrl: string | null; updatedAt: number }> {
  if (thumbnailDataUrl === null) {
    return apiFetch<{ ok: boolean; thumbnailDataUrl: string | null; updatedAt: number }>(
      `/api/patterns/${encodeURIComponent(patternId)}/thumbnail`,
      {
        method: 'DELETE',
      }
    );
  }
  return apiFetch<{ ok: boolean; thumbnailDataUrl: string | null; updatedAt: number }>(
    `/api/patterns/${encodeURIComponent(patternId)}/thumbnail`,
    {
      method: 'PUT',
      body: JSON.stringify({ thumbnailDataUrl }),
    }
  );
}

export async function deletePatternOnServer(patternId: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/patterns/${encodeURIComponent(patternId)}`, {
    method: 'DELETE',
  });
}

export async function updatePatternFileOnServer(
  patternId: string,
  payload: {
    fileData: ArrayBuffer;
    mimeType: string;
    pageCount: number;
    thumbnailDataUrl?: string | null;
  }
): Promise<{
  sourceType: PatternSourceType;
  mimeType: string;
  pageCount: number;
  hasGridData: boolean;
  thumbnailDataUrl: string | null;
  updatedAt: number;
}> {
  return apiFetch<{
    ok: boolean;
    sourceType: PatternSourceType;
    mimeType: string;
    pageCount: number;
    hasGridData: boolean;
    thumbnailDataUrl: string | null;
    updatedAt: number;
  }>(`/api/patterns/${encodeURIComponent(patternId)}/file`, {
    method: 'PUT',
    body: JSON.stringify({
      fileDataBase64: arrayBufferToBase64(payload.fileData),
      mimeType: payload.mimeType,
      pageCount: payload.pageCount,
      thumbnailDataUrl: payload.thumbnailDataUrl,
    }),
  });
}

export async function fetchLibraryFolders(): Promise<LibraryFolder[]> {
  const data = await apiFetch<{ folders: LibraryFolder[] }>('/api/folders');
  return data.folders;
}

export async function createLibraryFolderOnServer(
  name: string,
  parentId: string | null
): Promise<LibraryFolder> {
  const data = await apiFetch<{ folder: LibraryFolder }>('/api/folders', {
    method: 'POST',
    body: JSON.stringify({ name, parentId }),
  });
  return data.folder;
}

export async function updateLibraryFolderOnServer(
  folderId: string,
  patch: { name?: string; parentId?: string | null }
): Promise<LibraryFolder | null> {
  const data = await apiFetch<{ ok: boolean; folder: LibraryFolder | null }>(
    `/api/folders/${encodeURIComponent(folderId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return data.folder;
}

export async function deleteLibraryFolderOnServer(folderId: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/folders/${encodeURIComponent(folderId)}`, {
    method: 'DELETE',
  });
}

export async function assignPatternFolderOnServer(
  patternId: string,
  folderId: string | null
): Promise<string | null> {
  const data = await apiFetch<{ ok: boolean; folderId: string | null }>(
    `/api/patterns/${encodeURIComponent(patternId)}/folder`,
    {
      method: 'PUT',
      body: JSON.stringify({ folderId }),
    }
  );
  return data.folderId;
}

export async function setActiveKnittingProjectOnServer(
  projectId: string | null
): Promise<string | null> {
  const data = await apiFetch<{ ok: boolean; lastActiveProjectId: string | null }>(
    '/api/auth/active-project',
    {
      method: 'PUT',
      body: JSON.stringify({ projectId }),
    }
  );
  return data.lastActiveProjectId;
}

export async function fetchKnittingProjects(): Promise<{
  projects: KnittingProject[];
  lastActiveProjectId: string | null;
}> {
  return apiFetch<{
    projects: KnittingProject[];
    lastActiveProjectId: string | null;
  }>('/api/projects');
}

export async function createKnittingProjectOnServer(payload: {
  name: string;
  patternIds?: string[];
  activePatternId?: string | null;
  pinnedPatternIds?: string[];
  patternStates?: Record<string, ProjectPatternStateSnapshot>;
}): Promise<KnittingProject> {
  const data = await apiFetch<{ project: KnittingProject }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.project;
}

export async function updateKnittingProjectOnServer(
  projectId: string,
  patch: {
    name?: string;
    patternIds?: string[];
    activePatternId?: string | null;
    pinnedPatternIds?: string[];
    patternStates?: Record<string, ProjectPatternStateSnapshot>;
  }
): Promise<KnittingProject> {
  const data = await apiFetch<{ ok: boolean; project: KnittingProject }>(
    `/api/projects/${encodeURIComponent(projectId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return data.project;
}

export async function saveProjectPatternStateToServer(
  projectId: string,
  patternId: string,
  state: ProjectPatternStateSnapshot,
  keepalive = false
): Promise<{ updatedAt: number }> {
  return apiFetch<{ ok: boolean; updatedAt: number }>(
    `/api/projects/${encodeURIComponent(projectId)}/pattern-state/${encodeURIComponent(patternId)}`,
    {
      method: 'PUT',
      keepalive,
      body: JSON.stringify(state),
    }
  );
}

export async function deleteKnittingProjectOnServer(projectId: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
}
