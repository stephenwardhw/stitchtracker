import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Link2,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { CounterState, CursorColor, CursorState } from '../types/pattern';

interface CounterPanelProps {
  counters: CounterState;
  cursor: CursorState;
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

export const CounterPanel: React.FC<CounterPanelProps> = ({
  counters,
  cursor,
  onStepRow,
  onStepStitch,
  onCountersChange,
  onCursorChange,
  onNudgeCursor,
}) => {
  const [showCursorTuning, setShowCursorTuning] = useState(false);

  const rowProgress =
    counters.targetRows && counters.targetRows > 0
      ? Math.min(100, Math.round((counters.rowCount / counters.targetRows) * 100))
      : null;

  return (
    <div className="divide-y divide-slate-200 dark:divide-slate-800">
      {/* Primary Row Counter */}
      <section className="p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Row Counter</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {counters.targetRows ? `Target ${counters.targetRows} rows · ${rowProgress}%` : 'Open count'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <label className="sr-only" htmlFor="target-rows-input">
              Target rows
            </label>
            <input
              id="target-rows-input"
              type="number"
              min={1}
              placeholder="Goal"
              value={counters.targetRows ?? ''}
              onChange={(e) => {
                const val = e.target.value ? Math.max(1, parseInt(e.target.value, 10) || 1) : null;
                onCountersChange({ targetRows: val });
              }}
              className="w-16 h-9 px-2 text-xs font-mono-tabular text-right rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F5C6E]"
              title="Optional target rows"
            />
            <button
              type="button"
              onClick={() => onCountersChange({ rowCount: 1 })}
              aria-label="Reset row counter to 1"
              title="Reset row counter to 1"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onStepRow(-1)}
            aria-label="Decrease row count"
            className="min-w-[52px] min-h-[52px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 active:scale-[0.97] transition cursor-pointer"
          >
            <Minus className="w-5 h-5" />
          </button>

          <div className="flex-1 flex flex-col items-center justify-center py-1">
            <input
              type="number"
              min={0}
              aria-label="Current row number"
              value={counters.rowCount}
              onChange={(e) => onCountersChange({ rowCount: Math.max(0, parseInt(e.target.value, 10) || 0) })}
              className="w-full text-center text-4xl font-bold font-mono-tabular text-slate-900 dark:text-white bg-transparent focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => onStepRow(1)}
            aria-label="Increase row count"
            className="min-w-[68px] min-h-[52px] px-4 flex items-center justify-center rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white font-semibold active:scale-[0.97] transition cursor-pointer shadow-xs"
          >
            <Plus className="w-6 h-6" />
          </button>
        </div>

        {rowProgress !== null && (
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#0F5C6E] dark:bg-sky-400 transition-all duration-150"
              style={{ width: `${rowProgress}%` }}
            />
          </div>
        )}

        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onCursorChange({ linkRowToCursor: !cursor.linkRowToCursor })}
            aria-pressed={cursor.linkRowToCursor}
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              cursor.linkRowToCursor
                ? 'border-[#0F5C6E]/30 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Move Row Line</span>
          </button>

          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70">
            <button
              type="button"
              onClick={() => onCursorChange({ rowDirection: 'bottom-up' })}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                cursor.rowDirection === 'bottom-up'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              title="Advance horizontal cursor upward (standard knitting charts)"
            >
              Bottom → Top
            </button>
            <button
              type="button"
              onClick={() => onCursorChange({ rowDirection: 'top-down' })}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                cursor.rowDirection === 'top-down'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              title="Advance horizontal cursor downward (written line-by-line patterns)"
            >
              Top → Bottom
            </button>
          </div>
        </div>
      </section>

      {/* Stitch & Repeat Counters */}
      <section className="p-4 grid grid-cols-2 gap-3">
        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Stitch Count</span>
            <button
              type="button"
              onClick={() => onCountersChange({ stitchCount: 1 })}
              aria-label="Reset stitch counter"
              className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onStepStitch(-1)}
              aria-label="Decrease stitch count"
              className="min-w-[40px] min-h-[44px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="flex-1 text-center text-xl font-bold font-mono-tabular text-slate-900 dark:text-white">
              {counters.stitchCount}
            </span>
            <button
              type="button"
              onClick={() => onStepStitch(1)}
              aria-label="Increase stitch count"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => onCursorChange({ linkStitchToCursor: !cursor.linkStitchToCursor })}
            aria-pressed={cursor.linkStitchToCursor}
            className={`mt-2 w-full py-1 px-2 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
              cursor.linkStitchToCursor
                ? 'border-[#0F5C6E]/30 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {cursor.linkStitchToCursor ? 'Stitch line linked' : 'Link stitch line'}
          </button>
        </div>

        <div>
          <div className="flex items-center justify-between gap-1">
            <input
              type="text"
              aria-label="Repeat counter label"
              value={counters.repeatLabel}
              onChange={(e) => onCountersChange({ repeatLabel: e.target.value })}
              className="w-full text-xs font-semibold text-slate-700 dark:text-slate-300 bg-transparent border-b border-transparent focus:border-slate-300 dark:focus:border-slate-600 focus:outline-none truncate"
            />
            <button
              type="button"
              onClick={() => onCountersChange({ repeatCount: 1 })}
              aria-label="Reset repeat counter"
              className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onCountersChange({ repeatCount: Math.max(0, counters.repeatCount - 1) })}
              aria-label="Decrease repeat count"
              className="min-w-[40px] min-h-[44px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="flex-1 text-center text-xl font-bold font-mono-tabular text-slate-900 dark:text-white">
              {counters.repeatCount}
            </span>
            <button
              type="button"
              onClick={() => onCountersChange({ repeatCount: counters.repeatCount + 1 })}
              aria-label="Increase repeat count"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Target</span>
            <input
              type="number"
              min={1}
              placeholder="—"
              aria-label="Repeat target"
              value={counters.repeatTarget ?? ''}
              onChange={(e) =>
                onCountersChange({
                  repeatTarget: e.target.value ? Math.max(1, parseInt(e.target.value, 10) || 1) : null,
                })
              }
              className="w-12 text-right font-mono-tabular bg-transparent border-b border-slate-200 dark:border-slate-700 focus:outline-none focus:border-[#0F5C6E]"
            />
          </div>
        </div>
      </section>

      {/* Cursor Fine Nudge & Appearance */}
      <section className="p-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Cursor Position &amp; Nudge</h3>
            <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
              X {Math.round(cursor.xPercent)}% · Y {Math.round(cursor.yPercent)}%
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowCursorTuning((v) => !v)}
            aria-expanded={showCursorTuning}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tune</span>
          </button>
        </div>

        {/* Directional Nudge Buttons */}
        <div className="mt-3 grid grid-cols-4 gap-2">
          <button
            type="button"
            disabled={cursor.locked}
            onClick={() => onNudgeCursor(-cursor.stepXPercent, 0)}
            aria-label="Nudge vertical cursor left"
            className="min-h-[44px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={cursor.locked}
            onClick={() => onNudgeCursor(0, -cursor.stepYPercent)}
            aria-label="Nudge horizontal cursor up"
            className="min-h-[44px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={cursor.locked}
            onClick={() => onNudgeCursor(0, cursor.stepYPercent)}
            aria-label="Nudge horizontal cursor down"
            className="min-h-[44px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={cursor.locked}
            onClick={() => onNudgeCursor(cursor.stepXPercent, 0)}
            aria-label="Nudge vertical cursor right"
            className="min-h-[44px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {showCursorTuning && (
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600 dark:text-slate-400">Cursor Color</span>
              <div className="flex items-center gap-2">
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => onCursorChange({ color: swatch.id })}
                    aria-label={`Set cursor color to ${swatch.label}`}
                    aria-pressed={cursor.color === swatch.id}
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer border-2 ${
                      cursor.color === swatch.id
                        ? 'border-slate-900 dark:border-white scale-110'
                        : 'border-transparent'
                    }`}
                  >
                    <span className={`w-4 h-4 rounded-full ${swatch.dotClass}`} />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>Row Step Distance</span>
                <span className="font-mono-tabular">{cursor.stepYPercent.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={8}
                step={0.1}
                value={cursor.stepYPercent}
                onChange={(e) => onCursorChange({ stepYPercent: parseFloat(e.target.value) })}
                className="mt-1 w-full accent-[#0F5C6E]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>Stitch Step Distance</span>
                <span className="font-mono-tabular">{cursor.stepXPercent.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={8}
                step={0.1}
                value={cursor.stepXPercent}
                onChange={(e) => onCursorChange({ stepXPercent: parseFloat(e.target.value) })}
                className="mt-1 w-full accent-[#0F5C6E]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>Highlight Band Height</span>
                <span className="font-mono-tabular">{cursor.bandHeightPercent.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={1.2}
                max={6}
                step={0.2}
                value={cursor.bandHeightPercent}
                onChange={(e) => onCursorChange({ bandHeightPercent: parseFloat(e.target.value) })}
                className="mt-1 w-full accent-[#0F5C6E]"
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
