import React, { useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Grid,
  Hash,
  MessageSquareText,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';

interface TutorialModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface TutorialStep {
  id: string;
  title: string;
  summary: string;
  icon: React.ReactNode;
  points: Array<{ heading: string; detail: string }>;
  tip: string;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'patterns',
    title: '1. Importing & Managing Patterns',
    summary: 'Import PDF patterns or image charts, switch projects, and keep each pattern synced.',
    icon: <FolderOpen className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400" />,
    points: [
      {
        heading: 'Pattern Library, Search & Public Patterns',
        detail:
          'Click your active pattern name in the top bar to open the Pattern Library. Search across all available patterns by pattern name or user (@username or display name), switch between My Patterns and Shared & Public, and toggle any pattern you own between Private and Public.',
      },
      {
        heading: 'Create & Edit Custom Grid Patterns',
        detail:
          'Click Create Grid to build a custom stitch grid, upload knitting images or pick symbols, paint cells by clicking or dragging, and choose Private or Public visibility. Any custom grid pattern you own can be reopened and modified later with Edit Grid in the Pattern Library or canvas toolbar.',
      },
      {
        heading: 'Crop, Capture, Straighten & Pick Thumbnails (Images & PDFs)',
        detail:
          'On uploaded images or PDFs, click Crop in the canvas toolbar (or Crop Borders / Crop Pages in the Pattern Library) to trim margins and borders on individual pages—or switch to Straighten Line and draw a line along a tilted chart edge to level it horizontally. Click Capture (or Capture Clip) to select any portion of the current image or PDF page and save it as a brand-new pattern entry, or click Thumb to pick a square pattern thumbnail.',
      },
      {
        heading: 'Responsive Top Bar Menu',
        detail:
          'On narrower screens, any top bar buttons (Import File, Create Grid, Tutorial, Low Light, Admin, or Account) that do not fit automatically move into the Menu dropdown.',
      },
      {
        heading: 'Zoom, Navigate Pages & Lock Cursors',
        detail:
          'Use the canvas toolbar to zoom in or out, page through multi-page PDFs, drag anywhere along the horizontal row line or vertical stitch line to reposition them, and toggle Lock whenever you want to keep cursor lines safely in place.',
      },
    ],
    tip: 'Click your current pattern name in the top bar anytime to search the Pattern Library, crop or straighten images, toggle Public/Private visibility, or edit saved grid patterns.',
  },
  {
    id: 'counters',
    title: '2. Row, Stitch, Repeat & Extra Counters',
    summary: 'Track your current row, stitch column, cable repeats, and up to 5 custom extra counters.',
    icon: <Hash className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400" />,
    points: [
      {
        heading: 'Row & Stitch Tracking',
        detail:
          'Tap + / - (or use keyboard Arrow Up/Down for rows and Left/Right to nudge the stitch line). Drag anywhere along the row or stitch line on the chart, or toggle Move Row Line / Link line to advance cursors automatically.',
      },
      {
        heading: 'Bottom → Top vs Top → Bottom',
        detail:
          'Switch row direction to Bottom → Top for traditional charted motifs or Top → Bottom for written PDF instructions.',
      },
      {
        heading: 'Up to 5 Extra Color-Coded Counters',
        detail:
          'In the Extra Counters section, add up to 5 additional counters (for raglan increases, neckline shaping, or sleeve stripes). Pick a color swatch, add a title and description note, and use +, -, target, and reset.',
      },
    ],
    tip: 'Deleting or resetting non-empty counters, notes, or patterns always opens a confirmation prompt first so progress is never lost by accident.',
  },
  {
    id: 'calibration',
    title: '3. Grid Box Calibration & Manual Tuning',
    summary: 'Measure exact stitch and row distances straight off your chart with one box.',
    icon: <Grid className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400" />,
    points: [
      {
        heading: 'Draw Grid Box Calibration',
        detail:
          'Open Tune in the Counter Panel and click Grid Box Calibrate (or Calibrate Grid in the canvas toolbar). Drag a rectangle over a grid area of your chart, then type the number of Rows and Columns inside that box.',
      },
      {
        heading: 'Auto-Calculated Step & Band Sizes',
        detail:
          'Rowline shows live preview grid lines inside your box so you can verify alignment, then divides box height by rows and box width by columns to set Row Step %, Stitch Step %, Highlight Band Height %, and Stitch Indicator Width %.',
      },
      {
        heading: 'Manual Typing & Calibration Lock',
        detail:
          'Fine-tune any percentage using either the sliders or by typing exact decimal numbers (e.g. 2.45%). When everything lines up perfectly, click the Lock icon in the Tune header to lock calibration settings.',
      },
    ],
    tip: 'Both the horizontal Row indicator and vertical Stitch indicator include tinted bands with crisp borders whose thickness can be tuned independently.',
  },
  {
    id: 'notes',
    title: '4. Margin Notes & Annotated PDF Export',
    summary: 'Pin notes right onto chart stitches or rows and view them directly beside the pattern.',
    icon: <MessageSquareText className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400" />,
    points: [
      {
        heading: 'Pinning Notes to Your Cursor',
        detail:
          'Place the crosshair over a cable crossing or yarn change (drag anywhere along the row/stitch lines, drag the crosshair, or enable Tap to Place), write your note, and click Add Note. Notes appear directly to the right of your pattern image.',
      },
      {
        heading: 'Jumping Between Pattern & Notes',
        detail:
          'Click any numbered marker on the pattern to highlight that note and focus it in the Pattern Notes panel, or click the crosshair icon on a note card to jump the cursor straight back to that spot.',
      },
      {
        heading: 'Export PDF with Custom Filename',
        detail:
          'Click Export PDF to choose a custom output filename and generate a PDF that places a dedicated Pattern Notes margin column right beside your pattern pages.',
      },
    ],
    tip: 'Toggle Markers off on the toolbar anytime you want an unobstructed view of dense symbols.',
  },
  {
    id: 'sync',
    title: '5. Cross-Device Auto-Save, Sharing & Offline',
    summary: 'Keep progress synced across desktop, tablet, and phone, even when yarn spots go offline.',
    icon: <Users className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400" />,
    points: [
      {
        heading: 'Automatic Idle Sync & Local Offline Cache',
        detail:
          'Changes automatically cache locally on your device immediately and sync to the MySQL server about 2.5 seconds after you pause. If you lose Wi-Fi, Rowline keeps working offline and syncs once you reconnect.',
      },
      {
        heading: 'Share Patterns & Public Library',
        detail:
          'Open the Pattern Library to make a pattern Public for everyone or Share a private pattern with specific collaborators by username. Every knitter keeps their own independent row/stitch counts, cursor alignment, and margin notes.',
      },
      {
        heading: 'Install App & Account Security',
        detail:
          'Install Rowline onto your home screen or desktop using the Install button, manage your password via your username button (or inside the top Menu on smaller screens), and manage accounts/password resets on /admin (for Administrators).',
      },
    ],
    tip: 'On desktop browsers, the split workspace layout stays active all the way down to narrow 400px windows before switching to the compact mobile bar.',
  },
];

export const TutorialModal: React.FC<TutorialModalProps> = ({ isOpen, onClose }) => {
  const [stepIndex, setStepIndex] = useState(0);

  if (!isOpen) return null;

  const step = TUTORIAL_STEPS[stepIndex];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutorial-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="w-5 h-5 text-[#0F5C6E] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="tutorial-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                Rowline User Guide
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Step {stepIndex + 1} of {TUTORIAL_STEPS.length} · Knitting Pattern Studio
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tutorial"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section Selector Strip */}
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center gap-1.5 overflow-x-auto">
          {TUTORIAL_STEPS.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStepIndex(idx)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                idx === stepIndex
                  ? 'bg-[#0F5C6E] text-white'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-[#0F5C6E]'
              }`}
            >
              {idx + 1}. {s.id === 'patterns' ? 'Projects' : s.id === 'counters' ? 'Counters' : s.id === 'calibration' ? 'Calibration' : s.id === 'notes' ? 'Notes & PDF' : 'Sync & Share'}
            </button>
          ))}
        </div>

        {/* Active Tutorial Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0F5C6E]/10 dark:bg-sky-400/15 flex items-center justify-center shrink-0">
              {step.icon}
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">{step.title}</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {step.summary}
              </p>
            </div>
          </div>

          <div className="space-y-4">
            {step.points.map((pt) => (
              <div
                key={pt.heading}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-4"
              >
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {pt.heading}
                </h4>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {pt.detail}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 flex items-start gap-2.5">
            <SlidersHorizontal
              className="w-4 h-4 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <span className="font-semibold">Tip:</span> {step.tip}
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>

          <div className="flex items-center gap-2">
            {stepIndex < TUTORIAL_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.min(TUTORIAL_STEPS.length - 1, i + 1))}
                className="inline-flex items-center gap-1 min-h-[40px] px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer"
              >
                <span>Next Topic</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0D4B59] text-white text-xs font-semibold cursor-pointer"
              >
                Got It — Back to Pattern
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
