import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Eye,
  EyeOff,
  FileText,
  Grid,
  Link2,
  Lock,
  Minus,
  MoreVertical,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  CounterState,
  CursorColor,
  CursorState,
  ExtraCounterColor,
  ExtraCounterItem,
  TapCountDirection,
} from '../types/pattern';
import { ConfirmModal } from './ConfirmModal';

interface CounterPanelProps {
  counters: CounterState;
  cursor: CursorState;
  isCalibratingBox: boolean;
  showCursorTuning?: boolean;
  onToggleCursorTuning?: () => void;
  onStartBoxCalibration: () => void;
  onStepRow: (delta: number) => void;
  onStepStitch: (delta: number) => void;
  onCountersChange: (patch: Partial<CounterState>) => void;
  onCursorChange: (patch: Partial<CursorState>) => void;
  onNudgeCursor: (dx: number, dy: number) => void;
}

const COLOR_SWATCHES: Array<{ id: CursorColor; label: string; dotClass: string }> = [
  { id: 'amber', label: 'Amber', dotClass: 'bg-amber-500' },
  { id: 'sky', label: 'Sky', dotClass: 'bg-sky-500' },
  { id: 'teal', label: 'Teal', dotClass: 'bg-[#0F5C6E]' },
  { id: 'rose', label: 'Rose', dotClass: 'bg-rose-500' },
];

export const EXTRA_COUNTER_COLORS: Array<{
  id: ExtraCounterColor;
  label: string;
  dotClass: string;
  surfaceClass: string;
  accentTextClass: string;
  plusBtnClass: string;
}> = [
  {
    id: 'teal',
    label: 'Teal',
    dotClass: 'bg-[#0F5C6E]',
    surfaceClass: 'border-teal-200 dark:border-teal-900/60 bg-teal-50/40 dark:bg-teal-950/20',
    accentTextClass: 'text-[#0F5C6E] dark:text-teal-300',
    plusBtnClass: 'bg-[#0F5C6E] hover:bg-[#0D4B59] text-white',
  },
  {
    id: 'amber',
    label: 'Amber',
    dotClass: 'bg-amber-500',
    surfaceClass: 'border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20',
    accentTextClass: 'text-amber-700 dark:text-amber-300',
    plusBtnClass: 'bg-amber-600 hover:bg-amber-700 text-white',
  },
  {
    id: 'sky',
    label: 'Sky',
    dotClass: 'bg-sky-500',
    surfaceClass: 'border-sky-200 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20',
    accentTextClass: 'text-sky-700 dark:text-sky-300',
    plusBtnClass: 'bg-sky-600 hover:bg-sky-700 text-white',
  },
  {
    id: 'rose',
    label: 'Rose',
    dotClass: 'bg-rose-500',
    surfaceClass: 'border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20',
    accentTextClass: 'text-rose-700 dark:text-rose-300',
    plusBtnClass: 'bg-rose-600 hover:bg-rose-700 text-white',
  },
  {
    id: 'violet',
    label: 'Violet',
    dotClass: 'bg-violet-500',
    surfaceClass: 'border-violet-200 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/20',
    accentTextClass: 'text-violet-700 dark:text-violet-300',
    plusBtnClass: 'bg-violet-600 hover:bg-violet-700 text-white',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    dotClass: 'bg-emerald-600',
    surfaceClass: 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20',
    accentTextClass: 'text-emerald-700 dark:text-emerald-300',
    plusBtnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  },
];

type PendingConfirm =
  | { kind: 'reset-row' }
  | { kind: 'reset-stitch' }
  | { kind: 'reset-repeat' }
  | { kind: 'reset-extra'; id: string; label: string; count: number }
  | { kind: 'delete-extra'; id: string; label: string };

function createCounterId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function clampTunePercent(raw: number, min: number, max: number): number {
  if (!Number.isFinite(raw)) return min;
  return Math.max(min, Math.min(max, Number(raw.toFixed(2))));
}

interface CounterMenuButtonProps {
  menuId: string;
  label: string;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  tapDirection: TapCountDirection;
  onChangeTapDirection: (dir: TapCountDirection) => void;
  onReset: () => void;
  extraContent?: React.ReactNode;
  onDelete?: () => void;
}

const CounterMenuButton: React.FC<CounterMenuButtonProps> = ({
  menuId,
  label,
  isOpen,
  onToggle,
  onClose,
  tapDirection,
  onChangeTapDirection,
  onReset,
  extraContent,
  onDelete,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && e.target instanceof Node && !wrapRef.current.contains(e.target)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls={`counter-menu-${menuId}`}
        aria-label={`${label} options`}
        title={`${label} options`}
        className={`w-6 h-6 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
          isOpen
            ? 'bg-[#0F5C6E]/12 text-[#0F5C6E] dark:bg-sky-400/15 dark:text-sky-300'
            : 'text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:hover:text-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <MoreVertical className="w-3.5 h-3.5" />
      </button>

      {isOpen && (
        <div
          id={`counter-menu-${menuId}`}
          role="menu"
          className="absolute right-0 top-full mt-1 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-40 text-xs"
        >
          {extraContent}

          <div className="px-3 py-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mb-1">
              Collapsed Tap
            </p>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => {
                  onChangeTapDirection('up');
                  onClose();
                }}
                className={`py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  tapDirection !== 'down'
                    ? 'bg-white dark:bg-slate-700 text-[#0F5C6E] dark:text-sky-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                +1 Up
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeTapDirection('down');
                  onClose();
                }}
                className={`py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  tapDirection === 'down'
                    ? 'bg-white dark:bg-slate-700 text-[#0F5C6E] dark:text-sky-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                -1 Down
              </button>
            </div>
          </div>

          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onReset();
            }}
            className="w-full px-3 py-1.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Reset Counter</span>
          </button>

          {onDelete && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onDelete();
              }}
              className="w-full px-3 py-1.5 text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete Counter</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export interface CollapsedCountersStripProps {
  counters: CounterState;
  layout?: 'vertical' | 'horizontal';
  onStepRow: (delta: number) => void;
  onStepStitch: (delta: number) => void;
  onCountersChange: (patch: Partial<CounterState>) => void;
}

export const CollapsedCountersStrip: React.FC<CollapsedCountersStripProps> = ({
  counters,
  layout = 'vertical',
  onStepRow,
  onStepStitch,
  onCountersChange,
}) => {
  const rowDir = counters.rowTapDirection === 'down' ? -1 : 1;
  const stitchDir = counters.stitchTapDirection === 'down' ? -1 : 1;
  const repeatDir = counters.repeatTapDirection === 'down' ? -1 : 1;
  const extraCounters = counters.extraCounters || [];

  const handleTapRepeat = () => {
    onCountersChange({ repeatCount: Math.max(0, counters.repeatCount + repeatDir) });
  };

  const handleTapExtra = (ec: ExtraCounterItem) => {
    const dir = ec.tapDirection === 'down' ? -1 : 1;
    onCountersChange({
      extraCounters: extraCounters.map((item) =>
        item.id === ec.id ? { ...item, count: Math.max(0, item.count + dir) } : item
      ),
    });
  };

  return (
    <div
      className={
        layout === 'horizontal'
          ? 'flex flex-wrap items-stretch gap-1.5 p-2'
          : 'flex flex-col items-stretch gap-1.5 p-1.5'
      }
    >
      <button
        type="button"
        onClick={() => onStepRow(rowDir)}
        title={`Row — click to ${rowDir > 0 ? 'add 1' : 'subtract 1'}`}
        className={`rounded-xl border border-[#0F5C6E]/35 bg-[#0F5C6E]/8 hover:bg-[#0F5C6E]/15 dark:border-sky-400/35 dark:bg-sky-400/12 dark:hover:bg-sky-400/20 px-2 py-2 flex flex-col items-center justify-center transition active:scale-[0.97] cursor-pointer ${
          layout === 'horizontal' ? 'min-w-[58px] flex-1' : 'w-full'
        }`}
      >
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#0F5C6E] dark:text-sky-300 leading-none">
          Row {rowDir > 0 ? '↑' : '↓'}
        </span>
        <span className="mt-1 text-xl font-bold font-mono-tabular text-slate-900 dark:text-white leading-none">
          {counters.rowCount}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onStepStitch(stitchDir)}
        title={`Stitch — click to ${stitchDir > 0 ? 'add 1' : 'subtract 1'}`}
        className={`rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 px-2 py-1.5 flex flex-col items-center justify-center transition active:scale-[0.97] cursor-pointer ${
          layout === 'horizontal' ? 'min-w-[54px] flex-1' : 'w-full'
        }`}
      >
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 leading-none">
          St {stitchDir > 0 ? '↑' : '↓'}
        </span>
        <span className="mt-1 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white leading-none">
          {counters.stitchCount}
        </span>
      </button>

      <button
        type="button"
        onClick={handleTapRepeat}
        title={`${counters.repeatLabel || 'Repeat'} — click to ${repeatDir > 0 ? 'add 1' : 'subtract 1'}`}
        className={`rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 px-2 py-1.5 flex flex-col items-center justify-center transition active:scale-[0.97] cursor-pointer ${
          layout === 'horizontal' ? 'min-w-[54px] flex-1' : 'w-full'
        }`}
      >
        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 leading-none truncate max-w-full">
          {(counters.repeatLabel || 'Rep').slice(0, 6)} {repeatDir > 0 ? '↑' : '↓'}
        </span>
        <span className="mt-1 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white leading-none">
          {counters.repeatCount}
        </span>
      </button>

      {extraCounters.map((ec) => {
        const themeStyle =
          EXTRA_COUNTER_COLORS.find((c) => c.id === ec.color) || EXTRA_COUNTER_COLORS[0];
        const dir = ec.tapDirection === 'down' ? -1 : 1;
        return (
          <button
            key={ec.id}
            type="button"
            onClick={() => handleTapExtra(ec)}
            title={`${ec.label || 'Counter'} — click to ${dir > 0 ? 'add 1' : 'subtract 1'}`}
            className={`rounded-xl border px-2 py-1.5 flex flex-col items-center justify-center transition active:scale-[0.97] cursor-pointer ${themeStyle.surfaceClass} ${
              layout === 'horizontal' ? 'min-w-[54px] flex-1' : 'w-full'
            }`}
          >
            <span
              className={`text-[10px] font-semibold leading-none truncate max-w-full ${themeStyle.accentTextClass}`}
            >
              {(ec.label || 'Ext').slice(0, 6)} {dir > 0 ? '↑' : '↓'}
            </span>
            <span className="mt-1 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white leading-none">
              {ec.count}
            </span>
          </button>
        );
      })}
    </div>
  );
};

export const CounterPanel: React.FC<CounterPanelProps> = ({
  counters,
  cursor,
  isCalibratingBox,
  showCursorTuning: controlledShowTuning,
  onToggleCursorTuning,
  onStartBoxCalibration,
  onStepRow,
  onStepStitch,
  onCountersChange,
  onCursorChange,
  onNudgeCursor,
}) => {
  const [internalShowTuning, setInternalShowTuning] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const tuneSectionRef = useRef<HTMLDivElement>(null);

  const showCursorTuning =
    controlledShowTuning !== undefined ? controlledShowTuning : internalShowTuning;
  const toggleCursorTuning = () => {
    if (onToggleCursorTuning) {
      onToggleCursorTuning();
    } else {
      setInternalShowTuning((v) => !v);
    }
  };

  useEffect(() => {
    if (!showCursorTuning) return;
    const raf = window.requestAnimationFrame(() => {
      tuneSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [showCursorTuning]);

  const extraCounters = counters.extraCounters || [];
  const tuningLocked = Boolean(cursor.tuningLocked);
  const bandWidthPercent = cursor.bandWidthPercent ?? 2.4;
  const showCenterLine = cursor.showCenterLine !== false;
  const lineOpacity = Math.max(0, Math.min(100, cursor.lineOpacity ?? 90));

  const rowProgress =
    counters.targetRows && counters.targetRows > 0
      ? Math.min(100, Math.round((counters.rowCount / counters.targetRows) * 100))
      : null;

  const handleAddExtraCounter = () => {
    if (extraCounters.length >= 5) return;
    const defaultColors: ExtraCounterColor[] = ['teal', 'amber', 'violet', 'sky', 'rose'];
    const used = new Set(extraCounters.map((c) => c.color));
    const nextColor =
      defaultColors.find((c) => !used.has(c)) ||
      EXTRA_COUNTER_COLORS[extraCounters.length % EXTRA_COUNTER_COLORS.length].id;

    const newItem: ExtraCounterItem = {
      id: createCounterId(),
      label: `Extra ${extraCounters.length + 1}`,
      description: '',
      count: 0,
      target: null,
      color: nextColor,
      showDescription: false,
      tapDirection: 'up',
    };
    onCountersChange({ extraCounters: [...extraCounters, newItem] });
  };

  const updateExtraCounter = (id: string, patch: Partial<ExtraCounterItem>) => {
    onCountersChange({
      extraCounters: extraCounters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const removeExtraCounter = (id: string) => {
    onCountersChange({
      extraCounters: extraCounters.filter((c) => c.id !== id),
    });
  };

  const executePendingConfirm = () => {
    if (!pendingConfirm) return;
    switch (pendingConfirm.kind) {
      case 'reset-row':
        onCountersChange({ rowCount: 1 });
        break;
      case 'reset-stitch':
        onCountersChange({ stitchCount: 1 });
        break;
      case 'reset-repeat':
        onCountersChange({ repeatCount: 1 });
        break;
      case 'reset-extra':
        updateExtraCounter(pendingConfirm.id, { count: 0 });
        break;
      case 'delete-extra':
        removeExtraCounter(pendingConfirm.id);
        break;
    }
    setPendingConfirm(null);
  };

  const confirmCopy = (() => {
    if (!pendingConfirm) return null;
    switch (pendingConfirm.kind) {
      case 'reset-row':
        return {
          title: 'Reset Row Counter?',
          description: `This will reset your row counter from Row ${counters.rowCount} back to 1.`,
          confirmLabel: 'Reset Row',
          tone: 'warning' as const,
        };
      case 'reset-stitch':
        return {
          title: 'Reset Stitch Counter?',
          description: `This will reset your stitch counter from Stitch ${counters.stitchCount} back to 1.`,
          confirmLabel: 'Reset Stitch',
          tone: 'warning' as const,
        };
      case 'reset-repeat':
        return {
          title: `Reset ${counters.repeatLabel || 'Repeat'}?`,
          description: `This will reset "${counters.repeatLabel || 'Repeat'}" from ${counters.repeatCount} back to 1.`,
          confirmLabel: 'Reset Counter',
          tone: 'warning' as const,
        };
      case 'reset-extra':
        return {
          title: `Reset "${pendingConfirm.label}"?`,
          description: `This will reset "${pendingConfirm.label}" from ${pendingConfirm.count} back to 0.`,
          confirmLabel: 'Reset Counter',
          tone: 'warning' as const,
        };
      case 'delete-extra':
        return {
          title: `Delete "${pendingConfirm.label}"?`,
          description: `This will permanently delete the "${pendingConfirm.label}" extra counter, its count, and its notes.`,
          confirmLabel: 'Delete Counter',
          tone: 'danger' as const,
        };
    }
  })();

  return (
    <div className="@container divide-y divide-slate-200 dark:divide-slate-800">
      {/* Primary Row Counter */}
      <section className="p-2 @[260px]:p-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 shrink-0">Row</h2>
            <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
              {counters.targetRows ? `/ ${counters.targetRows} · ${rowProgress}%` : 'Open'}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <label className="sr-only" htmlFor="target-rows-input">
              Target rows
            </label>
            <input
              id="target-rows-input"
              type="number"
              inputMode="numeric"
              min={1}
              placeholder="Goal"
              value={counters.targetRows ?? ''}
              onChange={(e) => {
                const val = e.target.value ? Math.max(1, parseInt(e.target.value, 10) || 1) : null;
                onCountersChange({ targetRows: val });
              }}
              className="no-spinners w-12 @[260px]:w-14 h-6 px-1.5 text-[11px] font-mono-tabular text-right rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F5C6E]"
              title="Optional target rows"
            />
            <CounterMenuButton
              menuId="row"
              label="Row counter"
              isOpen={openMenuId === 'row'}
              onToggle={() => setOpenMenuId((cur) => (cur === 'row' ? null : 'row'))}
              onClose={() => setOpenMenuId(null)}
              tapDirection={counters.rowTapDirection ?? 'up'}
              onChangeTapDirection={(dir) => onCountersChange({ rowTapDirection: dir })}
              onReset={() => {
                if (counters.rowCount !== 1) {
                  setPendingConfirm({ kind: 'reset-row' });
                }
              }}
            />
          </div>
        </div>

        <div className="mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStepRow(-1)}
            aria-label="Decrease row count"
            className="w-8 @[260px]:w-9 h-8 @[260px]:h-9 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 active:scale-[0.97] transition cursor-pointer shrink-0"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <div className="flex-1 flex items-center justify-center min-w-0">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              aria-label="Current row number"
              value={counters.rowCount}
              onChange={(e) => onCountersChange({ rowCount: Math.max(0, parseInt(e.target.value, 10) || 0) })}
              className="no-spinners w-full text-center text-2xl @[260px]:text-3xl leading-none font-bold font-mono-tabular text-slate-900 dark:text-white bg-transparent focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => onStepRow(1)}
            aria-label="Increase row count"
            className="min-w-[54px] @[260px]:min-w-[74px] h-10 @[260px]:h-11 px-3 flex items-center justify-center rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white font-semibold active:scale-[0.97] transition cursor-pointer shadow-xs shrink-0"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        {rowProgress !== null && (
          <div className="mt-1.5 h-1 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#0F5C6E] dark:bg-sky-400 transition-all duration-150"
              style={{ width: `${rowProgress}%` }}
            />
          </div>
        )}

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onCursorChange({ linkRowToCursor: !cursor.linkRowToCursor })}
            aria-pressed={cursor.linkRowToCursor}
            className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              cursor.linkRowToCursor
                ? 'border-[#0F5C6E]/30 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="hidden @[235px]:inline">Move Row Line</span>
            <span className="@[235px]:hidden">Row Line</span>
          </button>

          <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70">
            <button
              type="button"
              onClick={() => onCursorChange({ rowDirection: 'bottom-up' })}
              className={`px-1.5 py-0.5 text-[10px] @[250px]:text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                cursor.rowDirection === 'bottom-up'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              title="Advance horizontal cursor upward (standard knitting charts)"
            >
              <span className="hidden @[250px]:inline">Bottom → Top</span>
              <span className="@[250px]:hidden">Up</span>
            </button>
            <button
              type="button"
              onClick={() => onCursorChange({ rowDirection: 'top-down' })}
              className={`px-1.5 py-0.5 text-[10px] @[250px]:text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                cursor.rowDirection === 'top-down'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              title="Advance horizontal cursor downward (written line-by-line patterns)"
            >
              <span className="hidden @[250px]:inline">Top → Bottom</span>
              <span className="@[250px]:hidden">Down</span>
            </button>
          </div>
        </div>
      </section>

      {/* Stitch & Repeat Counters — 2-up compact grid with larger + buttons */}
      <section className="p-2 @[260px]:p-2.5 grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">
              Stitch
            </span>
            <CounterMenuButton
              menuId="stitch"
              label="Stitch counter"
              isOpen={openMenuId === 'stitch'}
              onToggle={() => setOpenMenuId((cur) => (cur === 'stitch' ? null : 'stitch'))}
              onClose={() => setOpenMenuId(null)}
              tapDirection={counters.stitchTapDirection ?? 'up'}
              onChangeTapDirection={(dir) => onCountersChange({ stitchTapDirection: dir })}
              onReset={() => {
                if (counters.stitchCount !== 1) {
                  setPendingConfirm({ kind: 'reset-stitch' });
                }
              }}
            />
          </div>
          <div className="mt-1 flex items-center gap-1">
            <button
              type="button"
              onClick={() => onStepStitch(-1)}
              aria-label="Decrease stitch count"
              className="w-6 @[230px]:w-7 h-7 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer shrink-0"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="flex-1 min-w-0 text-center text-base @[230px]:text-lg font-bold font-mono-tabular text-slate-900 dark:text-white truncate">
              {counters.stitchCount}
            </span>
            <button
              type="button"
              onClick={() => onStepStitch(1)}
              aria-label="Increase stitch count"
              className="w-9 @[230px]:w-11 h-9 flex items-center justify-center rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => onCursorChange({ linkStitchToCursor: !cursor.linkStitchToCursor })}
            aria-pressed={cursor.linkStitchToCursor}
            className={`mt-1.5 w-full h-6 px-1.5 rounded text-[10px] font-medium border transition-colors cursor-pointer truncate ${
              cursor.linkStitchToCursor
                ? 'border-[#0F5C6E]/30 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {cursor.linkStitchToCursor ? 'Line linked' : 'Link line'}
          </button>
        </div>

        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1">
            <input
              type="text"
              aria-label="Repeat counter label"
              value={counters.repeatLabel}
              onChange={(e) => onCountersChange({ repeatLabel: e.target.value })}
              className="w-full min-w-0 text-[11px] font-semibold text-slate-700 dark:text-slate-300 bg-transparent border-b border-transparent focus:border-slate-300 dark:focus:border-slate-600 focus:outline-none truncate"
            />
            <CounterMenuButton
              menuId="repeat"
              label="Repeat counter"
              isOpen={openMenuId === 'repeat'}
              onToggle={() => setOpenMenuId((cur) => (cur === 'repeat' ? null : 'repeat'))}
              onClose={() => setOpenMenuId(null)}
              tapDirection={counters.repeatTapDirection ?? 'up'}
              onChangeTapDirection={(dir) => onCountersChange({ repeatTapDirection: dir })}
              onReset={() => {
                if (counters.repeatCount !== 1) {
                  setPendingConfirm({ kind: 'reset-repeat' });
                }
              }}
            />
          </div>
          <div className="mt-1 flex items-center gap-1">
            <button
              type="button"
              onClick={() => onCountersChange({ repeatCount: Math.max(0, counters.repeatCount - 1) })}
              aria-label="Decrease repeat count"
              className="w-6 @[230px]:w-7 h-7 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer shrink-0"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="flex-1 min-w-0 text-center text-base @[230px]:text-lg font-bold font-mono-tabular text-slate-900 dark:text-white truncate">
              {counters.repeatCount}
            </span>
            <button
              type="button"
              onClick={() => onCountersChange({ repeatCount: counters.repeatCount + 1 })}
              aria-label="Increase repeat count"
              className="w-9 @[230px]:w-11 h-9 flex items-center justify-center rounded-md border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-1.5 h-6 flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
            <span>Target</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              placeholder="—"
              aria-label="Repeat target"
              value={counters.repeatTarget ?? ''}
              onChange={(e) =>
                onCountersChange({
                  repeatTarget: e.target.value ? Math.max(1, parseInt(e.target.value, 10) || 1) : null,
                })
              }
              className="no-spinners w-10 text-right font-mono-tabular bg-transparent border-b border-slate-200 dark:border-slate-700 focus:outline-none focus:border-[#0F5C6E]"
            />
          </div>
        </div>
      </section>

      {/* Extra Custom Counters (up to 5) — Condensed card + top-right dropdown menu */}
      <section className="p-2 @[260px]:p-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
              Extra Counters
            </h3>
            <span className="text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0">
              {extraCounters.length}/5
            </span>
          </div>
          <button
            type="button"
            disabled={extraCounters.length >= 5}
            onClick={handleAddExtraCounter}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F5C6E] hover:text-[#0F5C6E] dark:hover:border-sky-400 dark:hover:text-sky-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {extraCounters.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            Track up to 5 color-coded shaping, sleeve, or stripe intervals.
          </p>
        ) : (
          <div className="space-y-1.5">
            {extraCounters.map((ec) => {
              const themeStyle =
                EXTRA_COUNTER_COLORS.find((c) => c.id === ec.color) || EXTRA_COUNTER_COLORS[0];
              const isDescVisible = ec.showDescription ?? Boolean(ec.description);

              return (
                <div
                  key={ec.id}
                  className={`rounded-lg border px-2 py-1.5 space-y-1 ${themeStyle.surfaceClass}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${themeStyle.dotClass}`} aria-hidden="true" />
                    <input
                      type="text"
                      value={ec.label}
                      maxLength={48}
                      onChange={(e) => updateExtraCounter(ec.id, { label: e.target.value })}
                      placeholder="Counter title"
                      aria-label="Extra counter title"
                      className={`flex-1 min-w-0 text-xs font-bold bg-transparent border-b border-transparent focus:border-slate-300 dark:focus:border-slate-600 focus:outline-none truncate ${themeStyle.accentTextClass}`}
                    />
                    <CounterMenuButton
                      menuId={ec.id}
                      label={ec.label || 'Extra counter'}
                      isOpen={openMenuId === ec.id}
                      onToggle={() => setOpenMenuId((cur) => (cur === ec.id ? null : ec.id))}
                      onClose={() => setOpenMenuId(null)}
                      tapDirection={ec.tapDirection ?? 'up'}
                      onChangeTapDirection={(dir) => updateExtraCounter(ec.id, { tapDirection: dir })}
                      onReset={() => {
                        if (ec.count !== 0) {
                          setPendingConfirm({
                            kind: 'reset-extra',
                            id: ec.id,
                            label: ec.label || 'Counter',
                            count: ec.count,
                          });
                        }
                      }}
                      onDelete={() =>
                        setPendingConfirm({
                          kind: 'delete-extra',
                          id: ec.id,
                          label: ec.label || 'Counter',
                        })
                      }
                      extraContent={
                        <>
                          <div className="px-3 py-1.5">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 mb-1.5">
                              Color
                            </p>
                            <div className="flex items-center gap-1.5">
                              {EXTRA_COUNTER_COLORS.map((swatch) => (
                                <button
                                  key={swatch.id}
                                  type="button"
                                  onClick={() => updateExtraCounter(ec.id, { color: swatch.id })}
                                  aria-label={`Set ${ec.label} color to ${swatch.label}`}
                                  aria-pressed={ec.color === swatch.id}
                                  className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer ${
                                    ec.color === swatch.id
                                      ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-1 dark:ring-offset-slate-900'
                                      : 'opacity-75 hover:opacity-100'
                                  }`}
                                >
                                  <span className={`w-3.5 h-3.5 rounded-full ${swatch.dotClass}`} />
                                </button>
                              ))}
                            </div>
                          </div>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              updateExtraCounter(ec.id, { showDescription: !isDescVisible });
                              setOpenMenuId(null);
                            }}
                            className="w-full px-3 py-1.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                            <span>{isDescVisible ? 'Hide Description' : 'Show Description'}</span>
                          </button>

                          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                        </>
                      }
                    />
                  </div>

                  {isDescVisible && (
                    <input
                      type="text"
                      value={ec.description}
                      maxLength={160}
                      onChange={(e) => updateExtraCounter(ec.id, { description: e.target.value })}
                      placeholder="Notes (e.g. Dec every 4th row)"
                      aria-label="Extra counter description"
                      className="w-full h-6 px-2 rounded-md border border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-slate-900/70 text-[11px] text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-[#0F5C6E]"
                    />
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateExtraCounter(ec.id, { count: Math.max(0, ec.count - 1) })}
                      aria-label={`Decrease ${ec.label}`}
                      className="w-7 h-7 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer shrink-0"
                    >
                      <Minus className="w-3 h-3" />
                    </button>

                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={ec.count}
                      onChange={(e) =>
                        updateExtraCounter(ec.id, {
                          count: Math.max(0, parseInt(e.target.value, 10) || 0),
                        })
                      }
                      aria-label={`${ec.label} value`}
                      className="no-spinners w-10 flex-1 min-w-0 text-center text-lg font-bold font-mono-tabular text-slate-900 dark:text-white bg-transparent focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() => updateExtraCounter(ec.id, { count: ec.count + 1 })}
                      aria-label={`Increase ${ec.label}`}
                      className={`w-12 @[260px]:w-16 h-9 flex items-center justify-center rounded-md font-semibold cursor-pointer shrink-0 ${themeStyle.plusBtnClass}`}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Cursor Fine Nudge & Appearance */}
      <section className="p-2 @[260px]:p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
              Cursor
            </h3>
            <span className="text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
              X {Math.round(cursor.xPercent)}% · Y {Math.round(cursor.yPercent)}%
            </span>
          </div>

          <button
            type="button"
            onClick={toggleCursorTuning}
            aria-expanded={showCursorTuning}
            className={`inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-medium border transition-colors cursor-pointer shrink-0 ${
              showCursorTuning
                ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>Tune</span>
          </button>
        </div>

        {/* Directional Nudge Buttons */}
        <div className="mt-1.5 grid grid-cols-4 gap-1.5">
          <button
            type="button"
            disabled={cursor.locked}
            onClick={() => onNudgeCursor(-cursor.stepXPercent, 0)}
            aria-label="Nudge vertical cursor left"
            className="h-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={cursor.locked}
            onClick={() => onNudgeCursor(0, -cursor.stepYPercent)}
            aria-label="Nudge horizontal cursor up"
            className="h-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={cursor.locked}
            onClick={() => onNudgeCursor(0, cursor.stepYPercent)}
            aria-label="Nudge horizontal cursor down"
            className="h-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={cursor.locked}
            onClick={() => onNudgeCursor(cursor.stepXPercent, 0)}
            aria-label="Nudge vertical cursor right"
            className="h-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {showCursorTuning && (
          <div
            ref={tuneSectionRef}
            className="mt-2.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5"
          >
            {/* Calibration Box & Tuning Lock Header */}
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                disabled={tuningLocked}
                onClick={onStartBoxCalibration}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  isCalibratingBox
                    ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0F5C6E]'
                }`}
                title="Draw a box over the pattern grid to auto-calculate row & stitch distances"
              >
                <Grid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{isCalibratingBox ? 'Drawing Box...' : 'Grid Box Calibrate'}</span>
              </button>

              <button
                type="button"
                onClick={() => onCursorChange({ tuningLocked: !tuningLocked })}
                aria-pressed={tuningLocked}
                aria-label={tuningLocked ? 'Unlock calibration tuning' : 'Lock calibration tuning'}
                title={
                  tuningLocked
                    ? 'Calibration locked — click to unlock manual tuning'
                    : 'Lock spacing & band calibration once accurate'
                }
                className={`w-8 h-8 inline-flex items-center justify-center rounded-md border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                  tuningLocked
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                {tuningLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">Color</span>
              <div className="flex items-center gap-1.5">
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => onCursorChange({ color: swatch.id })}
                    aria-label={`Set cursor color to ${swatch.label}`}
                    aria-pressed={cursor.color === swatch.id}
                    className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer border-2 ${
                      cursor.color === swatch.id
                        ? 'border-slate-900 dark:border-white scale-110'
                        : 'border-transparent'
                    }`}
                  >
                    <span className={`w-3.5 h-3.5 rounded-full ${swatch.dotClass}`} />
                  </button>
                ))}
              </div>
            </div>

            {/* Center Line Visibility & Opacity */}
            <div className="space-y-1.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600 dark:text-slate-400">Center Line</span>
                <button
                  type="button"
                  onClick={() => onCursorChange({ showCenterLine: !showCenterLine })}
                  aria-pressed={showCenterLine}
                  className={`inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium cursor-pointer ${
                    showCenterLine
                      ? 'border-[#0F5C6E]/35 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/35 dark:bg-sky-400/15 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {showCenterLine ? (
                    <Eye className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <EyeOff className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{showCenterLine ? 'Line + Highlight' : 'Highlight Only'}</span>
                </button>
              </div>

              <div className={!showCenterLine ? 'opacity-50' : ''}>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                  <label htmlFor="tune-line-opacity">Line Opacity</label>
                  <span className="font-mono-tabular text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    {lineOpacity}%
                  </span>
                </div>
                <input
                  id="tune-line-opacity"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={!showCenterLine}
                  value={lineOpacity}
                  onChange={(e) => onCursorChange({ lineOpacity: parseInt(e.target.value, 10) })}
                  className="mt-0.5 w-full accent-[#0F5C6E] disabled:cursor-not-allowed"
                />
              </div>
            </div>

            {/* Row Step Distance (%) */}
            <div className={tuningLocked ? 'opacity-55' : ''}>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <label htmlFor="tune-step-y">Row Step</label>
                <div className="inline-flex items-center gap-1">
                  <input
                    id="tune-step-y"
                    type="number"
                    min={0.1}
                    max={50}
                    step={0.05}
                    disabled={tuningLocked}
                    value={cursor.stepYPercent}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) {
                        onCursorChange({ stepYPercent: clampTunePercent(val, 0.1, 50) });
                      }
                    }}
                    className="no-spinners w-14 h-6 px-1 text-right text-[11px] font-mono-tabular rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                  />
                  <span className="font-mono-tabular text-[10px]">%</span>
                </div>
              </div>
              <input
                type="range"
                min={0.2}
                max={15}
                step={0.05}
                disabled={tuningLocked}
                value={Math.min(15, cursor.stepYPercent)}
                onChange={(e) => onCursorChange({ stepYPercent: parseFloat(e.target.value) })}
                className="mt-0.5 w-full accent-[#0F5C6E] disabled:cursor-not-allowed"
              />
            </div>

            {/* Stitch Step Distance (%) */}
            <div className={tuningLocked ? 'opacity-55' : ''}>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <label htmlFor="tune-step-x">Stitch Step</label>
                <div className="inline-flex items-center gap-1">
                  <input
                    id="tune-step-x"
                    type="number"
                    min={0.1}
                    max={50}
                    step={0.05}
                    disabled={tuningLocked}
                    value={cursor.stepXPercent}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) {
                        onCursorChange({ stepXPercent: clampTunePercent(val, 0.1, 50) });
                      }
                    }}
                    className="no-spinners w-14 h-6 px-1 text-right text-[11px] font-mono-tabular rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                  />
                  <span className="font-mono-tabular text-[10px]">%</span>
                </div>
              </div>
              <input
                type="range"
                min={0.2}
                max={15}
                step={0.05}
                disabled={tuningLocked}
                value={Math.min(15, cursor.stepXPercent)}
                onChange={(e) => onCursorChange({ stepXPercent: parseFloat(e.target.value) })}
                className="mt-0.5 w-full accent-[#0F5C6E] disabled:cursor-not-allowed"
              />
            </div>

            {/* Row Indicator Band Height (%) */}
            <div className={tuningLocked ? 'opacity-55' : ''}>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <label htmlFor="tune-band-h">Row Band</label>
                <div className="inline-flex items-center gap-1">
                  <input
                    id="tune-band-h"
                    type="number"
                    min={0.2}
                    max={25}
                    step={0.05}
                    disabled={tuningLocked}
                    value={cursor.bandHeightPercent}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) {
                        onCursorChange({ bandHeightPercent: clampTunePercent(val, 0.2, 25) });
                      }
                    }}
                    className="no-spinners w-14 h-6 px-1 text-right text-[11px] font-mono-tabular rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                  />
                  <span className="font-mono-tabular text-[10px]">%</span>
                </div>
              </div>
              <input
                type="range"
                min={0.4}
                max={12}
                step={0.05}
                disabled={tuningLocked}
                value={Math.min(12, cursor.bandHeightPercent)}
                onChange={(e) => onCursorChange({ bandHeightPercent: parseFloat(e.target.value) })}
                className="mt-0.5 w-full accent-[#0F5C6E] disabled:cursor-not-allowed"
              />
            </div>

            {/* Stitch Indicator Band Width (%) */}
            <div className={tuningLocked ? 'opacity-55' : ''}>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <label htmlFor="tune-band-w">Stitch Band</label>
                <div className="inline-flex items-center gap-1">
                  <input
                    id="tune-band-w"
                    type="number"
                    min={0.2}
                    max={25}
                    step={0.05}
                    disabled={tuningLocked}
                    value={bandWidthPercent}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) {
                        onCursorChange({ bandWidthPercent: clampTunePercent(val, 0.2, 25) });
                      }
                    }}
                    className="no-spinners w-14 h-6 px-1 text-right text-[11px] font-mono-tabular rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F5C6E]"
                  />
                  <span className="font-mono-tabular text-[10px]">%</span>
                </div>
              </div>
              <input
                type="range"
                min={0.4}
                max={12}
                step={0.05}
                disabled={tuningLocked}
                value={Math.min(12, bandWidthPercent)}
                onChange={(e) => onCursorChange({ bandWidthPercent: parseFloat(e.target.value) })}
                className="mt-0.5 w-full accent-[#0F5C6E] disabled:cursor-not-allowed"
              />
            </div>
          </div>
        )}
      </section>

      <ConfirmModal
        isOpen={pendingConfirm !== null}
        title={confirmCopy?.title || 'Confirm Action'}
        description={confirmCopy?.description || ''}
        confirmLabel={confirmCopy?.confirmLabel || 'Confirm'}
        tone={confirmCopy?.tone || 'warning'}
        onConfirm={executePendingConfirm}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
};
