import React from 'react';
import { LayoutGrid, SlidersHorizontal } from 'lucide-react';
import { PatternProject } from '../types/pattern';
import { PatternThumbnail } from './PatternThumbnail';

export interface QuickSwitchPinnedItem {
  key: string;
  patternId: string;
  pageNumber: number | null;
  project: PatternProject;
  thumbnailUrl: string | null;
}

interface QuickSwitchToolbarProps {
  pinnedItems: QuickSwitchPinnedItem[];
  activeProjectId: string;
  activePageNumber: number;
  onSelectPinnedItem: (patternId: string, pageNumber: number | null) => void;
  onOpenLibrary: () => void;
}

export const QuickSwitchToolbar: React.FC<QuickSwitchToolbarProps> = ({
  pinnedItems,
  activeProjectId,
  activePageNumber,
  onSelectPinnedItem,
  onOpenLibrary,
}) => {
  if (pinnedItems.length === 0) {
    return (
      <div
        role="region"
        aria-label="Quick pattern switcher"
        className="hidden sm:flex h-9 px-3 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 items-center justify-between gap-4 shrink-0"
      >
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
          <LayoutGrid className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          <span className="truncate">
            Quick-Switch Bar: pin patterns or individual PDF pages for one-click switching.
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenLibrary}
          className="text-xs font-semibold text-[#0F5C6E] dark:text-sky-400 hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Select Patterns
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Quick pattern switcher"
      className="h-11 px-2.5 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 flex items-center justify-between gap-2 sm:gap-4 shrink-0"
    >
      <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto min-w-0 flex-1 py-1">
        <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 pr-1">
          <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Quick Switch</span>
        </span>

        {pinnedItems.map((item) => {
          const isActive =
            item.project.id === activeProjectId &&
            (item.pageNumber === null || item.pageNumber === activePageNumber);
          const pageSuffix = item.pageNumber !== null ? ` · P${item.pageNumber}` : '';

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelectPinnedItem(item.patternId, item.pageNumber)}
              aria-current={isActive ? 'true' : undefined}
              title={`Switch to ${item.project.name}${
                item.pageNumber !== null ? ` (Page ${item.pageNumber})` : ''
              }`}
              className={`h-8 sm:h-9 px-2 rounded-lg border inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'border-[#0F5C6E] dark:border-sky-400 bg-white dark:bg-slate-800 text-[#0F5C6E] dark:text-sky-300 font-semibold shadow-xs'
                  : 'border-slate-200/80 dark:border-slate-800 bg-white/60 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="relative shrink-0">
                <PatternThumbnail
                  name={item.project.name}
                  sourceType={item.project.sourceType}
                  thumbnailDataUrl={item.thumbnailUrl}
                  className="w-6 h-6 rounded-md"
                  iconClassName="w-3.5 h-3.5"
                />
                {item.pageNumber !== null && (
                  <span className="absolute -bottom-1 -right-1 px-1 rounded bg-slate-900 dark:bg-sky-400 text-white dark:text-slate-950 font-mono-tabular text-[8px] font-bold leading-tight">
                    P{item.pageNumber}
                  </span>
                )}
              </div>
              <span className="text-xs truncate max-w-[112px] sm:max-w-[156px]">
                {item.project.name}
                {pageSuffix}
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onOpenLibrary}
        title="Choose patterns and thumbnails for the Quick-Switch Bar"
        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F5C6E] dark:hover:border-sky-400 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Customize</span>
      </button>
    </div>
  );
};
