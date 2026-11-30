import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Eye,
  EyeOff,
  FileDown,
  Minus,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Type,
  X,
} from 'lucide-react';
import {
  CounterBgOpacity,
  CounterSurfaceColor,
  CursorColor,
  DEFAULT_USER_PREFERENCES,
  DefaultRowDirectionOption,
  PdfExportMarginPref,
  PdfExportPageSizePref,
  UserPreferences,
} from '../types/pattern';
import { COUNTER_OPACITY_OPTIONS, COUNTER_SURFACE_STYLES } from './CounterPanel';

interface PreferencesModalProps {
  isOpen: boolean;
  preferences: UserPreferences;
  activePatternName?: string | null;
  onChangePreferences: (patch: Partial<UserPreferences>) => void;
  onApplyDefaultsToActivePattern: () => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

const SURFACE_COLORS: CounterSurfaceColor[] = [
  'slate',
  'teal',
  'amber',
  'sky',
  'rose',
  'violet',
  'emerald',
];

const CURSOR_COLOR_OPTIONS: Array<{ id: CursorColor; label: string; dotClass: string }> = [
  { id: 'amber', label: 'Amber', dotClass: 'bg-amber-500' },
  { id: 'sky', label: 'Sky', dotClass: 'bg-sky-500' },
  { id: 'teal', label: 'Teal', dotClass: 'bg-[#0F5C6E]' },
  { id: 'rose', label: 'Rose', dotClass: 'bg-rose-500' },
];

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  isOpen,
  preferences,
  activePatternName,
  onChangePreferences,
  onApplyDefaultsToActivePattern,
  onResetDefaults,
  onClose,
}) => {
  const [appliedFlash, setAppliedFlash] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setAppliedFlash(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const scalePct = Math.round((preferences.uiScale || 1) * 100);

  const handleApplyToActive = () => {
    onApplyDefaultsToActivePattern();
    setAppliedFlash(true);
    window.setTimeout(() => setAppliedFlash(false), 2000);
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-50 h-full w-full flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preferences-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[min(90dvh,100%)] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal
              className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2
                id="preferences-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                Preferences &amp; Defaults
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Saved to your account across sessions and devices
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferences"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {/* Section 1: Stitch Visibility */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                Stitch Tracking &amp; Counter Layout
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Turn off stitch tools when tracking only rows and repeats. Turning off the Stitch
                Counter promotes your Repeat counter to full width.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={preferences.showStitchCounter}
                onClick={() =>
                  onChangePreferences({ showStitchCounter: !preferences.showStitchCounter })
                }
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                  preferences.showStitchCounter
                    ? 'border-[#0F5C6E]/35 bg-white dark:bg-slate-900'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-900/40'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Stitch Counter
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {preferences.showStitchCounter
                      ? 'Shown next to Repeat counter'
                      : 'Hidden · Repeat promoted full-width'}
                  </p>
                </div>
                <span
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                    preferences.showStitchCounter
                      ? 'bg-[#0F5C6E] text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {preferences.showStitchCounter ? 'On' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={preferences.showStitchLine}
                onClick={() =>
                  onChangePreferences({ showStitchLine: !preferences.showStitchLine })
                }
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                  preferences.showStitchLine
                    ? 'border-[#0F5C6E]/35 bg-white dark:bg-slate-900'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-900/40'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Stitch Guide Line
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {preferences.showStitchLine
                      ? 'Vertical stitch marker enabled'
                      : 'Vertical stitch line hidden'}
                  </p>
                </div>
                <span
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                    preferences.showStitchLine
                      ? 'bg-[#0F5C6E] text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {preferences.showStitchLine ? 'On' : 'Off'}
                </span>
              </button>
            </div>
          </section>

          {/* Section 2: Counter Defaults */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3.5">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#0F5C6E] dark:text-sky-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                Counter Defaults
              </h3>
            </div>

            {/* Default Counter Background Opacity */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Default Counter Background Opacity
                </span>
                <span className="text-xs font-mono-tabular font-bold text-[#0F5C6E] dark:text-sky-400">
                  {preferences.defaultCounterBgOpacity}%
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1">
                {COUNTER_OPACITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={preferences.defaultCounterBgOpacity === opt.value}
                    onClick={() =>
                      onChangePreferences({
                        defaultCounterBgOpacity: opt.value as CounterBgOpacity,
                      })
                    }
                    className={`py-1.5 rounded-lg text-xs font-mono-tabular font-semibold cursor-pointer transition-colors ${
                      preferences.defaultCounterBgOpacity === opt.value
                        ? 'bg-[#0F5C6E] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Used for Row, Stitch, Repeat, and new Extra Counters on new patterns.
              </p>
            </div>

            {/* Default Counter Colors */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              {(
                [
                  { key: 'defaultRowColor', label: 'Row Color', val: preferences.defaultRowColor },
                  ...(preferences.showStitchCounter
                    ? [
                        {
                          key: 'defaultStitchColor' as const,
                          label: 'Stitch Color',
                          val: preferences.defaultStitchColor,
                        },
                      ]
                    : []),
                  {
                    key: 'defaultRepeatColor',
                    label: 'Repeat Color',
                    val: preferences.defaultRepeatColor,
                  },
                ] as Array<{
                  key: 'defaultRowColor' | 'defaultStitchColor' | 'defaultRepeatColor';
                  label: string;
                  val: CounterSurfaceColor;
                }>
              ).map((row) => (
                <div
                  key={row.key}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-2"
                >
                  <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {row.label}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SURFACE_COLORS.map((cid) => {
                      const swatch = COUNTER_SURFACE_STYLES[cid];
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => onChangePreferences({ [row.key]: cid })}
                          aria-label={`Set ${row.label} to ${swatch.label}`}
                          aria-pressed={row.val === cid}
                          title={swatch.label}
                          className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer ${
                            row.val === cid
                              ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-1 dark:ring-offset-slate-900'
                              : 'opacity-75 hover:opacity-100'
                          }`}
                        >
                          <span className={`w-3.5 h-3.5 rounded-full ${swatch.dotClass}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Default Collapsed Tap Direction */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Default Collapsed Counter Tap
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Direction when tapping collapsed or Focus Mode counter tiles
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => onChangePreferences({ defaultTapDirection: 'up' })}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    preferences.defaultTapDirection !== 'down'
                      ? 'bg-[#0F5C6E] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  +1 Up
                </button>
                <button
                  type="button"
                  onClick={() => onChangePreferences({ defaultTapDirection: 'down' })}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    preferences.defaultTapDirection === 'down'
                      ? 'bg-[#0F5C6E] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  -1 Down
                </button>
              </div>
            </div>
          </section>

          {/* Section 3: Cursor, Display & PDF Export Defaults */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
              Cursor, Interface &amp; Export Defaults
            </h3>

            {/* Theme & Margin Note Markers */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Appearance
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onChangePreferences({ theme: 'light' })}
                    className={`px-2 py-1 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      preferences.theme === 'light'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Sun className="w-3 h-3" />
                    <span>Daylight</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangePreferences({ theme: 'dark' })}
                    className={`px-2 py-1 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      preferences.theme === 'dark'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Moon className="w-3 h-3" />
                    <span>Low Light</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={preferences.showNoteMarkers}
                onClick={() =>
                  onChangePreferences({ showNoteMarkers: !preferences.showNoteMarkers })
                }
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Show Note Pins on Pattern
                </span>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                    preferences.showNoteMarkers
                      ? 'bg-[#0F5C6E] text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {preferences.showNoteMarkers ? 'On' : 'Off'}
                </span>
              </button>
            </div>

            {/* UI Scale */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Type className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                  <span>UI Display Size</span>
                </div>
                <span className="text-xs font-mono-tabular font-bold text-[#0F5C6E] dark:text-sky-400">
                  {scalePct}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onChangePreferences({
                      uiScale: Math.max(0.75, Number((preferences.uiScale - 0.05).toFixed(2))),
                    })
                  }
                  aria-label="Decrease UI size"
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={preferences.uiScale}
                  onChange={(e) => onChangePreferences({ uiScale: parseFloat(e.target.value) })}
                  aria-label="UI display size"
                  className="flex-1 accent-[#0F5C6E]"
                />
                <button
                  type="button"
                  onClick={() =>
                    onChangePreferences({
                      uiScale: Math.min(1.35, Number((preferences.uiScale + 0.05).toFixed(2))),
                    })
                  }
                  aria-label="Increase UI size"
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Cursor Defaults */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Default Cursor Color
                </span>
                <div className="flex items-center gap-2">
                  {CURSOR_COLOR_OPTIONS.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => onChangePreferences({ defaultCursorColor: swatch.id })}
                      aria-label={`Default cursor color ${swatch.label}`}
                      aria-pressed={preferences.defaultCursorColor === swatch.id}
                      title={swatch.label}
                      className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer border-2 ${
                        preferences.defaultCursorColor === swatch.id
                          ? 'border-slate-900 dark:border-white scale-110'
                          : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full ${swatch.dotClass}`} />
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Default Center Line
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangePreferences({
                        defaultShowCenterLine: !preferences.defaultShowCenterLine,
                      })
                    }
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                      preferences.defaultShowCenterLine
                        ? 'border-[#0F5C6E]/35 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/35 dark:bg-sky-400/15 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {preferences.defaultShowCenterLine ? (
                      <Eye className="w-3 h-3" />
                    ) : (
                      <EyeOff className="w-3 h-3" />
                    )}
                    <span>
                      {preferences.defaultShowCenterLine ? 'Line + Highlight' : 'Highlight Only'}
                    </span>
                  </button>
                </div>
                <div className={!preferences.defaultShowCenterLine ? 'opacity-50' : ''}>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Line Opacity</span>
                    <span className="font-mono-tabular font-semibold">
                      {preferences.defaultLineOpacity}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={!preferences.defaultShowCenterLine}
                    value={preferences.defaultLineOpacity}
                    onChange={(e) =>
                      onChangePreferences({ defaultLineOpacity: parseInt(e.target.value, 10) })
                    }
                    aria-label="Default cursor line opacity"
                    className="w-full accent-[#0F5C6E]"
                  />
                </div>
              </div>
            </div>

            {/* Row Progression & Link Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pref-row-dir"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Default Row Direction
                </label>
                <select
                  id="pref-row-dir"
                  value={preferences.defaultRowDirection}
                  onChange={(e) =>
                    onChangePreferences({
                      defaultRowDirection: e.target.value as DefaultRowDirectionOption,
                    })
                  }
                  className="mt-1 w-full h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E] cursor-pointer"
                >
                  <option value="auto">Auto (PDF Top→Bottom · Chart Bottom→Top)</option>
                  <option value="bottom-up">Always Bottom → Top</option>
                  <option value="top-down">Always Top → Bottom</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences.defaultLinkRowToCursor}
                  onClick={() =>
                    onChangePreferences({
                      defaultLinkRowToCursor: !preferences.defaultLinkRowToCursor,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 text-xs cursor-pointer"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    Auto-Link Row Line on New Patterns
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
                      preferences.defaultLinkRowToCursor
                        ? 'bg-[#0F5C6E] text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {preferences.defaultLinkRowToCursor ? 'On' : 'Off'}
                  </span>
                </button>
              </div>
            </div>

            {/* PDF Export Defaults */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label
                  htmlFor="pref-pdf-size"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1"
                >
                  <FileDown className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                  <span>Default PDF Page Size</span>
                </label>
                <select
                  id="pref-pdf-size"
                  value={preferences.defaultPdfPageSize}
                  onChange={(e) =>
                    onChangePreferences({
                      defaultPdfPageSize: e.target.value as PdfExportPageSizePref,
                    })
                  }
                  className="mt-1 w-full h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E] cursor-pointer"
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
                  htmlFor="pref-pdf-margin"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Default PDF Notes Margin
                </label>
                <select
                  id="pref-pdf-margin"
                  value={preferences.defaultPdfMarginWidth}
                  onChange={(e) =>
                    onChangePreferences({
                      defaultPdfMarginWidth: e.target.value as PdfExportMarginPref,
                    })
                  }
                  className="mt-1 w-full h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E] cursor-pointer"
                >
                  <option value="narrow">Narrow (2.4 in)</option>
                  <option value="standard">Standard (3.2 in)</option>
                  <option value="wide">Wide (4.1 in)</option>
                </select>
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetDefaults}
            disabled={
              JSON.stringify(preferences) === JSON.stringify(DEFAULT_USER_PREFERENCES)
            }
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Defaults</span>
          </button>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {activePatternName && (
              <button
                type="button"
                onClick={handleApplyToActive}
                title={`Apply opacity, colors, tap direction, and cursor defaults to "${activePatternName}"`}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-[#0F5C6E]/35 bg-[#0F5C6E]/10 hover:bg-[#0F5C6E]/15 text-[#0F5C6E] dark:border-sky-400/35 dark:bg-sky-400/15 dark:text-sky-200 text-xs font-semibold cursor-pointer"
              >
                {appliedFlash ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Applied to Pattern</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Apply to Current Pattern</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-5 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
