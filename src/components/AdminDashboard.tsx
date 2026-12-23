import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Moon,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { AdminUserSummary, AuthUser, UserRole } from '../types/pattern';
import {
  bootstrapInitialAdmin,
  createAdminUser,
  deleteAdminUser,
  fetchAdminUsers,
  generateAdminResetCode,
  setAdminUserPassword,
  updateAdminUser,
} from '../utils/api';
import { getFormattedBuildInfo } from '../utils/buildInfo';
import { ConfirmModal } from './ConfirmModal';

interface AdminDashboardProps {
  currentUser: AuthUser;
  hasAdmin: boolean;
  requiresSetupCode: boolean;
  adminNetworkAllowed?: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onAdminClaimed: () => void;
  onBackToStudio: () => void;
  onLogout: () => Promise<void>;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  hasAdmin,
  requiresSetupCode,
  adminNetworkAllowed = false,
  theme,
  onToggleTheme,
  onUserUpdated,
  onAdminClaimed,
  onBackToStudio,
  onLogout,
}) => {
  const buildInfo = getFormattedBuildInfo();
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [stats, setStats] = useState({ totalUsers: 0, adminCount: 0, totalPatterns: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Claim initial admin state (for legacy upgraded stores with zero admins)
  const [setupCodeInput, setSetupCodeInput] = useState('');
  const [isClaiming, setIsClaiming] = useState(false);

  // Create user modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('user');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Reset password modal for a target user
  const [resetTarget, setResetTarget] = useState<AdminUserSummary | null>(null);
  const [resetMode, setResetMode] = useState<'code' | 'direct'>('code');
  const [issuedCodeInfo, setIssuedCodeInfo] = useState<{
    username: string;
    resetCode: string;
    expiresAt: number;
  } | null>(null);
  const [directPassword, setDirectPassword] = useState('');
  const [directPasswordConfirm, setDirectPasswordConfirm] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);

  // Inline edit display name & delete confirmation
  const [editingNameUserId, setEditingNameUserId] = useState<string | null>(null);
  const [editingNameDraft, setEditingNameDraft] = useState('');
  const [pendingDeleteUser, setPendingDeleteUser] = useState<AdminUserSummary | null>(null);
  const [deleteUserError, setDeleteUserError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const loadDirectory = useCallback(async () => {
    if (!adminNetworkAllowed || currentUser.role !== 'admin') {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchAdminUsers();
      setUsers(data.users);
      setStats(data.stats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load user directory.');
    } finally {
      setIsLoading(false);
    }
  }, [adminNetworkAllowed, currentUser.role]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [searchQuery, users]);

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 3600);
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsClaiming(true);
    try {
      const promoted = await bootstrapInitialAdmin(setupCodeInput || undefined);
      onUserUpdated(promoted);
      onAdminClaimed();
      showStatus('Administrator role granted to your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim administrator access.');
    } finally {
      setIsClaiming(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setIsCreating(true);
    try {
      await createAdminUser({
        username: newUsername,
        displayName: newDisplayName,
        password: newPassword,
        role: newRole,
      });
      setIsCreateOpen(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNewRole('user');
      await loadDirectory();
      showStatus(`Created account @${newUsername.trim().toLowerCase()}.`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create user.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleRoleChange = async (user: AdminUserSummary, role: UserRole) => {
    if (user.role === role) return;
    setError(null);
    setBusyUserId(user.id);
    try {
      const updated = await updateAdminUser(user.id, { role });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setStats((prev) => ({
        ...prev,
        adminCount: prev.adminCount + (role === 'admin' ? 1 : -1),
      }));
      if (user.id === currentUser.id) {
        onUserUpdated({ ...currentUser, role });
      }
      showStatus(`Updated @${user.username} to ${role === 'admin' ? 'Administrator' : 'User'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update role.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleSaveDisplayName = async (user: AdminUserSummary) => {
    const trimmed = editingNameDraft.trim();
    setEditingNameUserId(null);
    if (!trimmed || trimmed === user.displayName) return;
    setError(null);
    setBusyUserId(user.id);
    try {
      const updated = await updateAdminUser(user.id, { displayName: trimmed });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      if (user.id === currentUser.id) {
        onUserUpdated({ ...currentUser, displayName: updated.displayName });
      }
      showStatus(`Renamed @${user.username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename account.');
    } finally {
      setBusyUserId(null);
    }
  };

  const openResetModal = (user: AdminUserSummary) => {
    setResetTarget(user);
    setResetMode('code');
    setIssuedCodeInfo(null);
    setDirectPassword('');
    setDirectPasswordConfirm('');
    setResetError(null);
    setCopiedField(null);
  };

  const handleGenerateResetCode = async () => {
    if (!resetTarget) return;
    setResetError(null);
    setIsResetting(true);
    try {
      const res = await generateAdminResetCode(resetTarget.id);
      setIssuedCodeInfo(res);
      setUsers((prev) =>
        prev.map((u) =>
          u.id === resetTarget.id
            ? { ...u, hasActiveResetCode: true, resetTokenExpiresAt: res.expiresAt }
            : u
        )
      );
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Could not generate reset code.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleDirectPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (directPassword !== directPasswordConfirm) {
      setResetError('Passwords do not match.');
      return;
    }
    setIsResetting(true);
    try {
      await setAdminUserPassword(resetTarget.id, directPassword);
      const targetName = resetTarget.username;
      setResetTarget(null);
      await loadDirectory();
      showStatus(`Password updated for @${targetName}.`);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Could not set password.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleDeleteUser = async (user: AdminUserSummary) => {
    setDeleteUserError(null);
    setBusyUserId(user.id);
    try {
      await deleteAdminUser(user.id);
      setPendingDeleteUser(null);
      await loadDirectory();
      showStatus(`Removed account @${user.username}.`);
    } catch (err) {
      setDeleteUserError(err instanceof Error ? err.message : 'Could not remove account.');
    } finally {
      setBusyUserId(null);
    }
  };

  const copyText = async (value: string, field: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // clipboard blocked fallback ignored
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar — 3-Zone Contract */}
      <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            Rowline Admin
          </span>
          <span
            title={`Version ${buildInfo.buildLabel}`}
            className="text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0"
          >
            {buildInfo.buildLabel}
          </span>
        </div>

        <nav
          aria-label="Admin navigation"
          className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <button
            type="button"
            onClick={onBackToStudio}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pattern Studio</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{theme === 'light' ? 'Low Light' : 'Daylight'}</span>
          </button>

          <span className="hidden md:inline font-mono-tabular text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            @{currentUser.username}
          </span>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {!adminNetworkAllowed ? (
          <div className="max-w-lg mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-4">
            <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
              <ShieldAlert className="w-6 h-6 shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Access Restricted
              </h1>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              The Rowline administration area is only available from the local VPN network.
            </p>
            <button
              type="button"
              onClick={onBackToStudio}
              className="min-h-[44px] px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-sm font-semibold cursor-pointer"
            >
              Back to Pattern Studio
            </button>
          </div>
        ) : currentUser.role !== 'admin' ? (
          !hasAdmin ? (
            <div className="max-w-lg mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 text-[#0F5C6E] dark:text-sky-400">
                <ShieldCheck className="w-6 h-6 shrink-0" aria-hidden="true" />
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  Claim Initial Administrator Access
                </h1>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                No administrator account has been assigned yet. Promoting{' '}
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                  @{currentUser.username}
                </span>{' '}
                unlocks user management, role assignment, and password resets.
              </p>

              <form onSubmit={handleClaimAdmin} className="space-y-4">
                {requiresSetupCode && (
                  <div>
                    <label
                      htmlFor="admin-setup-code"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Administrator Setup Code
                    </label>
                    <input
                      id="admin-setup-code"
                      type="password"
                      required
                      value={setupCodeInput}
                      onChange={(e) => setSetupCodeInput(e.target.value)}
                      placeholder="Enter ADMIN_SETUP_CODE"
                      className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                    />
                  </div>
                )}

                {error && (
                  <p
                    role="alert"
                    className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300"
                  >
                    {error}
                  </p>
                )}

                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={isClaiming}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isClaiming ? 'Activating...' : 'Become Administrator'}
                  </button>
                  <button
                    type="button"
                    onClick={onBackToStudio}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Return to Studio
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="max-w-lg mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
                <ShieldAlert className="w-6 h-6 shrink-0" aria-hidden="true" />
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  Administrator Access Required
                </h1>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Signed in as{' '}
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                  @{currentUser.username}
                </span>{' '}
                (User role). Ask an administrator to grant administrator privileges if you need to
                manage user accounts.
              </p>
              <button
                type="button"
                onClick={onBackToStudio}
                className="min-h-[44px] px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-sm font-semibold cursor-pointer"
              >
                Back to Pattern Studio
              </button>
            </div>
          )
        ) : (
          <>
            {/* Header & Primary Action */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  User &amp; Role Administration
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Manage Rowline accounts, assign Administrator or User roles, and issue password
                  resets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setIsCreateOpen(true);
                }}
                className="min-h-[44px] px-4 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-sm font-semibold transition-colors cursor-pointer shrink-0"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                <span>Add Account</span>
              </button>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-3 gap-3 sm:gap-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Total Accounts
                </p>
                <p className="mt-1 text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                  {stats.totalUsers}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Administrators
                </p>
                <p className="mt-1 text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                  {stats.adminCount}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Stored Patterns
                </p>
                <p className="mt-1 text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                  {stats.totalPatterns}
                </p>
              </div>
            </div>

            {/* Search & Notifications */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative w-full sm:max-w-sm">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by username, name, or role..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                />
              </div>

              {statusMessage && (
                <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {statusMessage}
                </p>
              )}
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {error}
              </p>
            )}

            {/* User Directory */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
              {isLoading ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Loading accounts...
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  No matching user accounts found.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    const isLastAdmin = u.role === 'admin' && stats.adminCount <= 1;
                    const isBusy = busyUserId === u.id;

                    return (
                      <div
                        key={u.id}
                        className="p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {editingNameUserId === u.id ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleSaveDisplayName(u);
                                }}
                                className="flex items-center gap-2"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingNameDraft}
                                  onChange={(e) => setEditingNameDraft(e.target.value)}
                                  className="h-8 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                                />
                                <button
                                  type="submit"
                                  className="h-8 px-2.5 rounded-lg bg-[#0F5C6E] text-white text-xs font-semibold cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingNameUserId(null)}
                                  className="h-8 px-2 text-xs text-slate-500 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingNameUserId(u.id);
                                    setEditingNameDraft(u.displayName);
                                  }}
                                  title="Click to edit display name"
                                  className="text-sm font-semibold text-slate-900 dark:text-white hover:underline cursor-pointer text-left"
                                >
                                  {u.displayName}
                                </button>
                                <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                                  @{u.username}
                                </span>
                                {isSelf && (
                                  <span className="text-[11px] font-semibold text-[#0F5C6E] dark:text-sky-400">
                                    (You)
                                  </span>
                                )}
                              </>
                            )}
                          </div>

                          <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                            {u.ownedPatternCount}{' '}
                            {u.ownedPatternCount === 1 ? 'pattern' : 'patterns'} ·{' '}
                            {u.sharedPatternCount} shared · Joined{' '}
                            {new Date(u.createdAt).toLocaleDateString()}
                            {u.hasActiveResetCode ? ' · Reset code active' : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {/* Role selector */}
                          <label className="sr-only" htmlFor={`role-${u.id}`}>
                            Role for {u.username}
                          </label>
                          <select
                            id={`role-${u.id}`}
                            value={u.role}
                            disabled={isBusy || (isLastAdmin && u.role === 'admin')}
                            onChange={(e) =>
                              void handleRoleChange(u, e.target.value as UserRole)
                            }
                            title={
                              isLastAdmin
                                ? 'At least one administrator must remain'
                                : 'Change account role'
                            }
                            className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F5C6E] disabled:opacity-60 cursor-pointer"
                          >
                            <option value="user">User</option>
                            <option value="admin">Administrator</option>
                          </select>

                          {/* Reset Password */}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openResetModal(u)}
                            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Reset Password</span>
                          </button>

                          {/* Delete Account */}
                          {!isSelf && !isLastAdmin && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setDeleteUserError(null);
                                setPendingDeleteUser(u);
                              }}
                              aria-label={`Delete @${u.username}`}
                              className="min-w-[36px] h-9 px-2 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* Create User Modal */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-create-title"
          onClick={() => setIsCreateOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2
                id="admin-create-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Create Account
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                aria-label="Close create account dialog"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="create-username"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Username
                </label>
                <input
                  id="create-username"
                  type="text"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="e.g. maya_knits"
                  className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                />
              </div>

              <div>
                <label
                  htmlFor="create-display-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Display Name
                </label>
                <input
                  id="create-display-name"
                  type="text"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                />
              </div>

              <div>
                <label
                  htmlFor="create-role"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Role
                </label>
                <select
                  id="create-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                >
                  <option value="user">User</option>
                  <option value="admin">Administrator</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="create-password"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Initial Password
                </label>
                <input
                  id="create-password"
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                />
              </div>

              {createError && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300"
                >
                  {createError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="min-h-[42px] px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isCreating ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Password Reset Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-reset-title"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h2
                  id="admin-reset-title"
                  className="text-base font-semibold text-slate-900 dark:text-white"
                >
                  Reset Password
                </h2>
                <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                  @{resetTarget.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Close reset password dialog"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setResetMode('code');
                    setResetError(null);
                  }}
                  className={`min-h-[38px] text-xs font-semibold rounded-lg cursor-pointer ${
                    resetMode === 'code'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  One-Time Code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResetMode('direct');
                    setResetError(null);
                  }}
                  className={`min-h-[38px] text-xs font-semibold rounded-lg cursor-pointer ${
                    resetMode === 'direct'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Set Password Directly
                </button>
              </div>

              {resetMode === 'code' ? (
                <div className="space-y-4">
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Generate a single-use reset code valid for 24 hours. Share the code or reset
                    link with the account holder so they can choose their own new password.
                  </p>

                  {issuedCodeInfo ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          One-Time Code
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyText(issuedCodeInfo.resetCode, 'code')}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5C6E] dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          {copiedField === 'code' ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Code</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="font-mono-tabular text-base font-bold tracking-wider text-slate-900 dark:text-white select-all">
                        {issuedCodeInfo.resetCode}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}/?username=${encodeURIComponent(
                            issuedCodeInfo.username
                          )}&resetCode=${encodeURIComponent(issuedCodeInfo.resetCode)}`;
                          void copyText(url, 'link');
                        }}
                        className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        {copiedField === 'link' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Reset Link Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Direct Reset Link</span>
                          </>
                        )}
                      </button>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Expires {new Date(issuedCodeInfo.expiresAt).toLocaleString()}.
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => void handleGenerateResetCode()}
                      className="w-full min-h-[44px] rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {isResetting ? 'Generating...' : 'Generate One-Time Reset Code'}
                    </button>
                  )}
                </div>
              ) : (
                <form onSubmit={handleDirectPasswordReset} className="space-y-3.5">
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Immediately replace the password for @{resetTarget.username} and sign out any
                    existing sessions on other devices.
                  </p>
                  <div>
                    <label
                      htmlFor="admin-direct-pw"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      New Password
                    </label>
                    <input
                      id="admin-direct-pw"
                      type="password"
                      required
                      minLength={6}
                      value={directPassword}
                      onChange={(e) => setDirectPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="admin-direct-pw-confirm"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Confirm New Password
                    </label>
                    <input
                      id="admin-direct-pw-confirm"
                      type="password"
                      required
                      minLength={6}
                      value={directPasswordConfirm}
                      onChange={(e) => setDirectPasswordConfirm(e.target.value)}
                      className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isResetting}
                    className="w-full min-h-[44px] rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isResetting ? 'Updating Password...' : 'Set Temporary Password'}
                  </button>
                </form>
              )}

              {resetError && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300"
                >
                  {resetError}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={pendingDeleteUser !== null}
        title={pendingDeleteUser ? `Delete @${pendingDeleteUser.username}?` : 'Delete Account?'}
        description={
          pendingDeleteUser
            ? `This will permanently delete @${pendingDeleteUser.username}, all ${pendingDeleteUser.ownedPatternCount} owned pattern(s), and their saved counters and margin notes.`
            : ''
        }
        confirmLabel="Delete Account"
        isBusy={pendingDeleteUser !== null && busyUserId === pendingDeleteUser.id}
        error={deleteUserError}
        onConfirm={async () => {
          if (pendingDeleteUser) {
            await handleDeleteUser(pendingDeleteUser);
          }
        }}
        onCancel={() => {
          setDeleteUserError(null);
          setPendingDeleteUser(null);
        }}
      />
    </div>
  );
};
