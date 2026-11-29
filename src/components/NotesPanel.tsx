import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  FileDown,
  MessageSquareText,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { PatternNote } from '../types/pattern';
import { ConfirmModal } from './ConfirmModal';

export interface CollapsedNotesStripProps {
  notes: PatternNote[];
  currentPage: number;
  pageCount: number;
  activeNoteId: string | null;
  layout?: 'vertical' | 'horizontal';
  onJumpToNote: (note: PatternNote) => void;
  onExpand: () => void;
}

export const CollapsedNotesStrip: React.FC<CollapsedNotesStripProps> = ({
  notes,
  currentPage,
  pageCount,
  activeNoteId,
  layout = 'vertical',
  onJumpToNote,
  onExpand,
}) => {
  const [selectedPopupNoteId, setSelectedPopupNoteId] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  const sortedNotes = [...notes].sort((a, b) => {
    if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
    return a.yPercent - b.yPercent;
  });

  const inspectedNote = selectedPopupNoteId
    ? sortedNotes.find((n) => n.id === selectedPopupNoteId) || null
    : null;

  useEffect(() => {
    if (!selectedPopupNoteId) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (stripRef.current && e.target instanceof Node && !stripRef.current.contains(e.target)) {
        setSelectedPopupNoteId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedPopupNoteId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedPopupNoteId]);

  return (
    <div
      ref={stripRef}
      className={`relative flex ${
        layout === 'horizontal'
          ? 'flex-row items-center gap-1.5 px-2 py-1.5 overflow-x-auto'
          : 'flex-col items-center gap-1.5 py-2 px-1 h-full overflow-y-auto'
      }`}
    >
      <button
        type="button"
        onClick={onExpand}
        title="Expand Pattern Notes panel"
        aria-label="Expand Pattern Notes panel"
        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-[#0F5C6E] text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
      >
        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
      </button>

      {sortedNotes.length === 0 ? (
        <span
          title="No notes yet — click expand to add a note"
          className="text-[10px] font-mono-tabular text-slate-400 dark:text-slate-500 text-center px-1"
        >
          0
        </span>
      ) : (
        sortedNotes.map((note, idx) => {
          const isSelected = note.id === activeNoteId || note.id === selectedPopupNoteId;
          const isCurrentPage = note.pageNumber === currentPage;
          return (
            <button
              key={note.id}
              type="button"
              onClick={() => {
                setSelectedPopupNoteId((cur) => (cur === note.id ? null : note.id));
                onJumpToNote(note);
              }}
              aria-label={`View note ${idx + 1}${note.rowNumber !== null ? ` at Row ${note.rowNumber}` : ''}`}
              title={`#${idx + 1}${note.rowNumber !== null ? ` · Row ${note.rowNumber}` : ''}: ${note.text}`}
              className={`relative w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                isSelected
                  ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white dark:border-sky-400 dark:bg-sky-400 dark:text-slate-950'
                  : isCurrentPage
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-[#0F5C6E]'
              }`}
            >
              <MessageSquareText className="w-4 h-4" aria-hidden="true" />
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-mono-tabular text-[9px] font-bold flex items-center justify-center">
                {idx + 1}
              </span>
            </button>
          );
        })
      )}

      {inspectedNote && (
        <div
          role="dialog"
          aria-label="Note details"
          className={`fixed z-50 w-64 max-w-[85vw] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-3.5 text-left ${
            layout === 'horizontal' ? 'right-4 top-28' : 'right-20 top-28'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
              {pageCount > 1 && <span>P{inspectedNote.pageNumber} · </span>}
              {inspectedNote.rowNumber !== null && (
                <span className="font-semibold text-[#0F5C6E] dark:text-sky-400">
                  Row {inspectedNote.rowNumber} ·{' '}
                </span>
              )}
              <span>{Math.round(inspectedNote.yPercent)}%</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPopupNoteId(null)}
              aria-label="Close note popup"
              className="w-6 h-6 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="mt-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
            {inspectedNote.text}
          </p>
          <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onJumpToNote(inspectedNote)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5C6E] dark:text-sky-400 hover:underline cursor-pointer"
            >
              <Crosshair className="w-3 h-3" aria-hidden="true" />
              <span>Jump Cursor</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedPopupNoteId(null);
                onExpand();
              }}
              className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:underline cursor-pointer"
            >
              Open Full Notes
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

interface NotesPanelProps {
  notes: PatternNote[];
  currentPage: number;
  pageCount: number;
  currentRow: number;
  currentStitch: number;
  cursorXPercent: number;
  cursorYPercent: number;
  activeNoteId: string | null;
  isExporting: boolean;
  onAddNote: (note: Omit<PatternNote, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateNote: (id: string, text: string, rowNumber: number | null) => void;
  onDeleteNote: (id: string) => void;
  onJumpToNote: (note: PatternNote) => void;
  onExportPdf: () => void;
  onCollapse?: () => void;
}

export const NotesPanel: React.FC<NotesPanelProps> = ({
  notes,
  currentPage,
  pageCount,
  currentRow,
  currentStitch,
  cursorXPercent,
  cursorYPercent,
  activeNoteId,
  isExporting,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onJumpToNote,
  onExportPdf,
  onCollapse,
}) => {
  const [draftText, setDraftText] = useState('');
  const [stampRow, setStampRow] = useState(true);
  const [scopeFilter, setScopeFilter] = useState<'all' | 'page'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editRowStr, setEditRowStr] = useState('');
  const [pendingDeleteNote, setPendingDeleteNote] = useState<PatternNote | null>(null);
  const noteRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!activeNoteId) return;
    const el = noteRefs.current[activeNoteId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeNoteId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftText.trim();
    if (!cleaned) return;
    onAddNote({
      pageNumber: currentPage,
      yPercent: cursorYPercent,
      xPercent: cursorXPercent,
      rowNumber: stampRow ? currentRow : null,
      stitchNumber: stampRow ? currentStitch : null,
      text: cleaned,
    });
    setDraftText('');
  };

  const startEdit = (note: PatternNote) => {
    setEditingId(note.id);
    setEditText(note.text);
    setEditRowStr(note.rowNumber !== null ? String(note.rowNumber) : '');
  };

  const saveEdit = (id: string) => {
    const cleaned = editText.trim();
    if (!cleaned) return;
    const parsedRow = editRowStr.trim() ? parseInt(editRowStr.trim(), 10) : null;
    onUpdateNote(id, cleaned, Number.isNaN(parsedRow as number) ? null : parsedRow);
    setEditingId(null);
  };

  const visibleNotes = notes
    .filter((n) => (scopeFilter === 'page' ? n.pageNumber === currentPage : true))
    .sort((a, b) => {
      if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
      return a.yPercent - b.yPercent;
    });

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header & Filter */}
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            Pattern Notes
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular truncate">
            {notes.length} {notes.length === 1 ? 'note' : 'notes'} · Margin view
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {pageCount > 1 && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70 shrink-0">
              <button
                type="button"
                onClick={() => setScopeFilter('all')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-md cursor-pointer ${
                  scopeFilter === 'all'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter('page')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-md cursor-pointer ${
                  scopeFilter === 'page'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                P{currentPage}
              </button>
            </div>
          )}

          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Collapse Pattern Notes panel"
              aria-label="Collapse Pattern Notes panel"
              className="w-7 h-7 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:hover:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Add Note Composer */}
      <form onSubmit={handleSubmit} className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
        <label htmlFor="margin-note-input" className="sr-only">
          Add a margin note at current cursor position
        </label>
        <textarea
          id="margin-note-input"
          rows={2}
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          placeholder="Add a note for this row/section..."
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0F5C6E] resize-none"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer select-none min-w-0">
            <input
              type="checkbox"
              checked={stampRow}
              onChange={(e) => setStampRow(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-[#0F5C6E] shrink-0"
            />
            <span className="font-mono-tabular truncate">
              Row {currentRow} · {Math.round(cursorYPercent)}%
            </span>
          </label>

          <button
            type="submit"
            disabled={!draftText.trim()}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Note</span>
          </button>
        </div>
      </form>

      {/* Notes Feed */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
        {visibleNotes.length === 0 ? (
          <div className="p-4 text-center">
            <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">No margin notes yet</p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Position your horizontal cursor on the pattern and jot down yarn changes, stitch reminders, or sizing adjustments.
            </p>
          </div>
        ) : (
          visibleNotes.map((note) => {
            const isSelected = note.id === activeNoteId;
            const isEditing = editingId === note.id;
            const pageMarkerNum =
              notes
                .filter((n) => n.pageNumber === note.pageNumber)
                .sort((a, b) => a.yPercent - b.yPercent)
                .findIndex((n) => n.id === note.id) + 1;

            return (
              <div
                key={note.id}
                ref={(el) => {
                  noteRefs.current[note.id] = el;
                }}
                className={`p-3 transition-colors ${
                  isSelected
                    ? 'bg-[#0F5C6E]/8 dark:bg-sky-500/12 ring-1 ring-inset ring-[#0F5C6E]/35 dark:ring-sky-400/35'
                    : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-slate-500 dark:text-slate-400">Row:</label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={editRowStr}
                        onChange={(e) => setEditRowStr(e.target.value)}
                        placeholder="Optional"
                        className="no-spinners w-20 h-7 px-2 text-xs font-mono-tabular rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F5C6E]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => saveEdit(note.id)}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#0F5C6E] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 min-w-0">
                        <span className="font-semibold text-amber-700 dark:text-amber-400">#{pageMarkerNum}</span>
                        <span aria-hidden="true">·</span>
                        {pageCount > 1 && (
                          <>
                            <span>P{note.pageNumber}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {note.rowNumber !== null && (
                          <>
                            <span className="font-semibold text-[#0F5C6E] dark:text-sky-400">
                              R{note.rowNumber}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {note.stitchNumber !== null && (
                          <>
                            <span>St{note.stitchNumber}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{Math.round(note.yPercent)}%</span>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onJumpToNote(note)}
                          title="Move cursor to this note's spot"
                          aria-label="Move cursor to this note"
                          className="w-7 h-7 flex items-center justify-center rounded-md text-slate-500 hover:text-[#0F5C6E] hover:bg-slate-100 dark:text-slate-400 dark:hover:text-sky-400 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(note)}
                          title="Edit note"
                          aria-label="Edit note"
                          className="w-7 h-7 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteNote(note)}
                          title="Delete note"
                          aria-label="Delete note"
                          className="w-7 h-7 flex items-center justify-center rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-red-950/50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="mt-1 text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {note.text}
                    </p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Combined PDF Export CTA */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <button
          type="button"
          onClick={onExportPdf}
          disabled={isExporting}
          className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
        >
          <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="truncate">{isExporting ? 'Building PDF...' : 'Save Pattern + Notes PDF'}</span>
        </button>
      </div>

      <ConfirmModal
        isOpen={pendingDeleteNote !== null}
        title="Delete Margin Note?"
        description={
          pendingDeleteNote
            ? `Delete "${pendingDeleteNote.text.slice(0, 100)}${
                pendingDeleteNote.text.length > 100 ? '...' : ''
              }"? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Note"
        onConfirm={() => {
          if (pendingDeleteNote) {
            onDeleteNote(pendingDeleteNote.id);
          }
          setPendingDeleteNote(null);
        }}
        onCancel={() => setPendingDeleteNote(null)}
      />
    </div>
  );
};
