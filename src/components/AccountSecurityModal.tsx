import React, { useState } from 'react';
import { KeyRound, LogOut, Minus, Plus, ShieldCheck, SlidersHorizontal, Type, User, X } from 'lucide-react';
import { AuthUser } from '../types/pattern';
import { changeOwnPassword } from '../utils/api';

interface AccountSecurityModalProps {
  isOpen: boolean;
  currentUser: AuthUser;
  hasAdmin: boolean;
  adminNetworkAllowed?: boolean;
  uiScale?: number;
  onChangeUiScale?: (nextScale: number) => void;
  onOpenPreferences?: () => void;
  onClose: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onOpenAdmin: () => void;
  onLogout: () => Promise<void>;
}

export const AccountSecurityModal: React.FC<AccountSecurityModalProps> = ({
  isOpen,
  currentUser,
  hasAdmin,
  adminNetworkAllowed = false,
  uiScale = 1,
  onChangeUiScale,
  onOpenPreferences,
  onClose,
  onUserUpdated,
  onOpenAdmin,
  onLogout,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  if (!isOpen) return null;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await changeOwnPassword(currentPassword, newPassword);
      onUserUpdated(updated);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Password updated. Other active sessions have been signed out.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <User className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="account-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                Account &amp; Password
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
            aria-label="Close account settings"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {onChangeUiScale && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <Type className="w-4 h-4 text-[#0F5C6E] dark:text-sky-400" aria-hidden="true" />
                  <span>UI Display Size</span>
                </div>
                <span className="text-xs font-mono-tabular font-bold text-[#0F5C6E] dark:text-sky-400">
                  {Math.round(uiScale * 100)}%
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Scale buttons, counters, and labels up or down to match your screen size.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChangeUiScale(Math.max(0.75, Number((uiScale - 0.05).toFixed(2))))}
                  aria-label="Decrease UI size"
                  className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={uiScale}
                  onChange={(e) => onChangeUiScale(parseFloat(e.target.value))}
                  aria-label="UI display size scale"
                  className="flex-1 accent-[#0F5C6E]"
                />
                <button
                  type="button"
                  onClick={() => onChangeUiScale(Math.min(1.35, Number((uiScale + 0.05).toFixed(2))))}
                  aria-label="Increase UI size"
                  className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                {[0.8, 0.9, 1.0, 1.15, 1.3].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChangeUiScale(preset)}
                    className={`flex-1 py-1 rounded-lg text-[11px] font-mono-tabular font-semibold cursor-pointer ${
                      Math.abs(uiScale - preset) < 0.02
                        ? 'bg-[#0F5C6E] text-white'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {Math.round(preset * 100)}%
                  </button>
                ))}
              </div>
            </div>
          )}

          {onOpenPreferences && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Preferences &amp; Defaults
                </p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  Toggle stitch counter &amp; guide line, default counter opacity, colors, and PDF export settings.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPreferences();
                }}
                className="shrink-0 min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Preferences</span>
              </button>
            </div>
          )}

          {adminNetworkAllowed && (currentUser.role === 'admin' || !hasAdmin) && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  {currentUser.role === 'admin'
                    ? 'User Management'
                    : 'Administrator Setup Needed'}
                </p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  {currentUser.role === 'admin'
                    ? 'Manage accounts, roles, and password resets at /admin.'
                    : 'No administrator exists yet. Open /admin to claim initial access.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdmin();
                }}
                className="shrink-0 min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open /admin</span>
              </button>
            </div>
          )}

          <form onSubmit={handleChangePassword} className="space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <KeyRound className="w-4 h-4 text-[#0F5C6E] dark:text-sky-400" aria-hidden="true" />
              <span>Change Your Password</span>
            </div>

            <div>
              <label
                htmlFor="acct-current-pw"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Current Password
              </label>
              <input
                id="acct-current-pw"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
              />
            </div>

            <div>
              <label
                htmlFor="acct-new-pw"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                New Password
              </label>
              <input
                id="acct-new-pw"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
              />
            </div>

            <div>
              <label
                htmlFor="acct-confirm-pw"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Confirm New Password
              </label>
              <input
                id="acct-confirm-pw"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {error}
              </p>
            )}

            {success && (
              <p
                role="status"
                className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300"
              >
                {success}
              </p>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[44px] rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSaving ? 'Updating Password...' : 'Update Password'}
            </button>
          </form>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {currentUser.displayName}
          </span>
          <button
            type="button"
            onClick={async () => {
              await onLogout();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
