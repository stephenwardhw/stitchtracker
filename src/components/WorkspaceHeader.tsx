import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  ChevronDown,
  FileDown,
  FolderOpen,
  Grid,
  Maximize2,
  Menu,
  Minimize2,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Type,
  Upload,
  User,
} from 'lucide-react';
import { AuthUser } from '../types/pattern';
import { getFormattedBuildInfo } from '../utils/buildInfo';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderActionItem {
  id: 'import' | 'grid' | 'tutorial' | 'theme' | 'scale' | 'preferences' | 'focus' | 'admin' | 'account';
  label: string;
  title?: string;
  icon: React.ReactNode;
  onClick: () => void;
}

interface WorkspaceHeaderProps {
  activeProjectName: string;
  activeKnittingProjectName?: string | null;
  currentUser: AuthUser;
  theme: 'light' | 'dark';
  uiScale: number;
  focusMode: boolean;
  isExporting: boolean;
  onChangeUiScale: (nextScale: number) => void;
  onToggleFocusMode: () => void;
  onOpenProjects?: () => void;
  onOpenLibrary: () => void;
  onImportFile: () => void;
  onOpenGridBuilder: () => void;
  onOpenTutorial: () => void;
  onToggleTheme: () => void;
  onOpenAdmin: () => void;
  onOpenAccount: () => void;
  onOpenPreferences: () => void;
  onExportPdf: () => void;
}

export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  activeProjectName,
  activeKnittingProjectName = null,
  currentUser,
  theme,
  uiScale,
  focusMode,
  isExporting,
  onChangeUiScale,
  onToggleFocusMode,
  onOpenProjects,
  onOpenLibrary,
  onImportFile,
  onOpenGridBuilder,
  onOpenTutorial,
  onToggleTheme,
  onOpenAdmin,
  onOpenAccount,
  onOpenPreferences,
  onExportPdf,
}) => {
  const buildInfo = getFormattedBuildInfo();
  const [visibleCount, setVisibleCount] = useState<number>(9);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isScaleOpen, setIsScaleOpen] = useState(false);

  const navRef = useRef<HTMLElement>(null);
  const patternBtnRef = useRef<HTMLButtonElement>(null);
  const projectsBtnRef = useRef<HTMLButtonElement>(null);
  const menuWrapperRef = useRef<HTMLDivElement>(null);
  const scalePopoverRef = useRef<HTMLDivElement>(null);
  const measureItemRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const measureMenuBtnRef = useRef<HTMLSpanElement | null>(null);

  const scalePct = Math.round(uiScale * 100);

  const actionItems = useMemo<HeaderActionItem[]>(() => {
    const items: HeaderActionItem[] = [
      {
        id: 'import',
        label: 'Import File',
        title: 'Import PDF or image pattern',
        icon: <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        onClick: onImportFile,
      },
      {
        id: 'grid',
        label: 'Create Grid',
        title: 'Create a new grid pattern from knitting images or stitch symbols',
        icon: <Grid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        onClick: onOpenGridBuilder,
      },
      {
        id: 'tutorial',
        label: 'Tutorial',
        title: 'Open Rowline user guide',
        icon: <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        onClick: onOpenTutorial,
      },
      {
        id: 'theme',
        label: theme === 'light' ? 'Low Light' : 'Daylight',
        title: theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode',
        icon:
          theme === 'light' ? (
            <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Sun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ),
        onClick: onToggleTheme,
      },
      {
        id: 'scale',
        label: `Size ${scalePct}%`,
        title: 'Adjust UI size for your screen',
        icon: <Type className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        onClick: () => setIsScaleOpen((v) => !v),
      },
      {
        id: 'preferences',
        label: 'Preferences',
        title: 'Customize counters, stitch guide, and user defaults',
        icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        onClick: onOpenPreferences,
      },
      {
        id: 'focus',
        label: focusMode ? 'Exit Focus' : 'Focus Mode',
        title: focusMode
          ? 'Restore side panels and workspace controls'
          : 'Collapse side panels and secondary controls for distraction-free knitting',
        icon: focusMode ? (
          <Minimize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Maximize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ),
        onClick: onToggleFocusMode,
      },
    ];

    if (currentUser.role === 'admin') {
      items.push({
        id: 'admin',
        label: 'Admin',
        title: 'Open Admin dashboard',
        icon: <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        onClick: onOpenAdmin,
      });
    }

    items.push({
      id: 'account',
      label: `@${currentUser.username}`,
      title: `Account settings for @${currentUser.username}`,
      icon: <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      onClick: onOpenAccount,
    });

    return items;
  }, [
    currentUser.role,
    currentUser.username,
    focusMode,
    onImportFile,
    onOpenAccount,
    onOpenAdmin,
    onOpenGridBuilder,
    onOpenPreferences,
    onOpenTutorial,
    onToggleFocusMode,
    onToggleTheme,
    scalePct,
    theme,
  ]);

  const recalculateOverflow = useCallback(() => {
    const navEl = navRef.current;
    const patternEl = patternBtnRef.current;
    if (!navEl || !patternEl) return;

    const navWidth = navEl.clientWidth;
    const patternWidth = patternEl.getBoundingClientRect().width;
    const projectsWidth = projectsBtnRef.current
      ? projectsBtnRef.current.getBoundingClientRect().width
      : 0;
    const gapPx = 14;
    const fixedControlsWidth =
      patternWidth + (projectsWidth > 0 ? projectsWidth + gapPx : 0) + gapPx;
    const remaining = navWidth - fixedControlsWidth;

    const itemWidths = actionItems.map((item) => {
      const el = measureItemRefs.current[item.id];
      return el ? Math.ceil(el.getBoundingClientRect().width) : 88;
    });

    const totalAll =
      itemWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, itemWidths.length - 1) * gapPx;

    if (totalAll <= remaining) {
      setVisibleCount(actionItems.length);
      setIsMenuOpen(false);
      return;
    }

    const menuBtnWidth = measureMenuBtnRef.current
      ? Math.ceil(measureMenuBtnRef.current.getBoundingClientRect().width)
      : 78;

    const budgetWithMenu = remaining - menuBtnWidth - gapPx;
    let used = 0;
    let fit = 0;
    for (let i = 0; i < itemWidths.length; i++) {
      const nextUsed = used + (i > 0 ? gapPx : 0) + itemWidths[i];
      if (nextUsed <= budgetWithMenu) {
        used = nextUsed;
        fit++;
      } else {
        break;
      }
    }

    setVisibleCount(fit);
  }, [actionItems]);

  useLayoutEffect(() => {
    recalculateOverflow();
  }, [recalculateOverflow, activeProjectName, activeKnittingProjectName, uiScale]);

  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      recalculateOverflow();
    });
    observer.observe(navEl);
    window.addEventListener('resize', recalculateOverflow);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', recalculateOverflow);
    };
  }, [recalculateOverflow]);

  useEffect(() => {
    if (!isMenuOpen && !isScaleOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (isMenuOpen && menuWrapperRef.current && target && !menuWrapperRef.current.contains(target)) {
        setIsMenuOpen(false);
      }
      if (
        isScaleOpen &&
        scalePopoverRef.current &&
        target &&
        !scalePopoverRef.current.contains(target) &&
        !(menuWrapperRef.current && menuWrapperRef.current.contains(target))
      ) {
        setIsScaleOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
        setIsScaleOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMenuOpen, isScaleOpen]);

  const visibleItems = actionItems.slice(0, visibleCount);
  const overflowItems = actionItems.slice(visibleCount);

  return (
    <header className="relative h-12 sm:h-14 px-2.5 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 sm:gap-5 shrink-0">
      {/* Off-screen measurement strip matching nav typography for accurate ResizeObserver fitting */}
      <div
        aria-hidden="true"
        className="fixed -top-[9999px] left-0 pointer-events-none opacity-0 whitespace-nowrap flex items-center gap-4 text-xs sm:text-sm font-medium"
      >
        {actionItems.map((item) => (
          <span
            key={`measure-${item.id}`}
            ref={(el) => {
              measureItemRefs.current[item.id] = el;
            }}
            className="inline-flex items-center gap-1.5"
          >
            {item.icon}
            <span>{item.label}</span>
          </span>
        ))}
        <span
          ref={measureMenuBtnRef}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs sm:text-sm font-medium"
        >
          <Menu className="w-4 h-4" />
          <span>Menu</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </span>
      </div>

      {/* Zone 1: Single-line brand wordmark + build metadata */}
      <div className="flex items-baseline gap-2 min-w-0 shrink-0">
        <a
          href="/"
          onClick={(e) => e.preventDefault()}
          className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          Rowline
        </a>
        <span
          title={
            buildInfo.isoTime
              ? `Version ${buildInfo.buildLabel} · ${buildInfo.isoTime}`
              : `Version ${buildInfo.buildLabel}`
          }
          className="text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0"
        >
          {buildInfo.buildLabel}
          {buildInfo.formattedTime && (
            <span className="hidden md:inline"> · {buildInfo.formattedTime}</span>
          )}
        </span>
      </div>

      {/* Zone 2: Pattern & Project switchers + dynamically fitting action links + responsive overflow menu */}
      <nav
        ref={navRef}
        aria-label="Workspace actions"
        className="flex-1 min-w-0 flex items-center justify-center sm:justify-start gap-3 sm:gap-4 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300"
      >
        {onOpenProjects && (
          <button
            ref={projectsBtnRef}
            type="button"
            onClick={onOpenProjects}
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 cursor-pointer max-w-[100px] sm:max-w-[155px] transition-colors ${
              activeKnittingProjectName
                ? 'border-[#0F5C6E]/35 bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400/35 dark:bg-sky-400/15 dark:text-sky-300 font-semibold'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:border-[#0F5C6E]'
            }`}
            title={
              activeKnittingProjectName
                ? `Active Knitting Project: ${activeKnittingProjectName} (Click to switch or manage projects)`
                : 'Open Multi-Pattern Knitting Projects'
            }
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{activeKnittingProjectName || 'Projects'}</span>
          </button>
        )}

        <button
          ref={patternBtnRef}
          type="button"
          onClick={onOpenLibrary}
          className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer max-w-[104px] sm:max-w-[185px]"
          title={`Open Pattern Library (${activeProjectName})`}
        >
          <FolderOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{activeProjectName}</span>
        </button>

        {visibleItems.map((item) =>
          item.id === 'scale' ? (
            <div key={item.id} ref={scalePopoverRef} className="relative shrink-0">
              <button
                type="button"
                onClick={item.onClick}
                title={item.title}
                aria-expanded={isScaleOpen}
                className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
              {isScaleOpen && (
                <div
                  role="dialog"
                  aria-label="UI Display Scale"
                  className="absolute left-0 top-full mt-2 w-60 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3.5 z-50 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      UI Size
                    </span>
                    <span className="text-xs font-mono-tabular font-bold text-[#0F5C6E] dark:text-sky-400">
                      {scalePct}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeUiScale(Math.max(0.75, Number((uiScale - 0.05).toFixed(2))))}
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
                      value={uiScale}
                      onChange={(e) => onChangeUiScale(parseFloat(e.target.value))}
                      aria-label="UI display scale"
                      className="flex-1 accent-[#0F5C6E]"
                    />
                    <button
                      type="button"
                      onClick={() => onChangeUiScale(Math.min(1.35, Number((uiScale + 0.05).toFixed(2))))}
                      aria-label="Increase UI size"
                      className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    {[0.85, 1.0, 1.15, 1.3].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => onChangeUiScale(preset)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono-tabular font-semibold cursor-pointer ${
                          Math.abs(uiScale - preset) < 0.02
                            ? 'bg-[#0F5C6E] text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {Math.round(preset * 100)}%
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              title={item.title}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          )
        )}

        {overflowItems.length > 0 && (
          <div ref={menuWrapperRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsMenuOpen((v) => !v)}
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              aria-label="More workspace actions"
              className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer transition-colors ${
                isMenuOpen
                  ? 'border-[#0F5C6E] bg-[#0F5C6E]/10 text-[#0F5C6E] dark:border-sky-400 dark:bg-sky-400/15 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              <Menu className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Menu</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${isMenuOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {isMenuOpen && (
              <div
                role="menu"
                aria-label="Additional workspace actions"
                className="absolute right-0 sm:left-0 sm:right-auto top-full mt-1.5 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-50"
              >
                {overflowItems.map((item) =>
                  item.id === 'scale' ? (
                    <div
                      key={item.id}
                      className="px-3.5 py-2 border-y border-slate-100 dark:border-slate-800 my-1 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200">
                        <span className="inline-flex items-center gap-2">
                          <Type className="w-3.5 h-3.5 text-[#0F5C6E] dark:text-sky-400" />
                          <span>UI Size</span>
                        </span>
                        <span className="font-mono-tabular font-bold">{scalePct}%</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeUiScale(Math.max(0.75, Number((uiScale - 0.05).toFixed(2))))
                          }
                          aria-label="Decrease UI size"
                          className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeUiScale(1)}
                          className="flex-1 h-7 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeUiScale(Math.min(1.35, Number((uiScale + 0.05).toFixed(2))))
                          }
                          aria-label="Increase UI size"
                          className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMenuOpen(false);
                        item.onClick();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <span className="text-[#0F5C6E] dark:text-sky-400 shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* Zone 3: Install App + Primary Export CTA */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <PWAInstallButton />
        <button
          type="button"
          onClick={onExportPdf}
          disabled={isExporting}
          className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">{isExporting ? 'Exporting...' : 'Export PDF'}</span>
          <span className="sm:hidden">{isExporting ? '...' : 'PDF'}</span>
        </button>
      </div>
    </header>
  );
};
