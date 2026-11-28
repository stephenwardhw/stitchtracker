import React, { useEffect, useRef, useState } from 'react';
import { Check, Crosshair, FileDown, Pencil, Plus, Trash2, X } from 'lucide-react';
import { PatternNote } from '../types/pattern';
import { ConfirmModal } from './ConfirmModal';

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
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Pattern Margin Notes
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            {notes.length} {notes.length === 1 ? 'note' : 'notes'} · Exported beside pattern
          </p>
        </div>

        {pageCount > 1 && (
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70">
            <button
              type="button"
              onClick={() => setScopeFilter('all')}
              className={`px-2 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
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
              className={`px-2 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                scopeFilter === 'page'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              P{currentPage}
            </button>
          </div>
        )}
      </div>

      {/* Add Note Composer */}
      <form onSubmit={handleSubmit} className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
        <label htmlFor="margin-note-input" className="sr-only">
          Add a margin note at current cursor position
        </label>
        <textarea
          id="margin-note-input"
          rows={2}
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          placeholder="Add a note for this section (e.g., Switch to 4mm needles after rib)..."
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0F5C6E] resize-none"
        />
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={stampRow}
              onChange={(e) => setStampRow(e.target.checked)}
              className="w-4 h-4 rounded accent-[#0F5C6E]"
            />
            <span className="font-mono-tabular">
              Tag Row {currentRow} · {Math.round(cursorYPercent)}%
            </span>
          </label>

          <button
            type="submit"
            disabled={!draftText.trim()}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0D4B59] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Note</span>
          </button>
        </div>
      </form>

      {/* Notes Feed */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
        {visibleNotes.length === 0 ? (
          <div className="p-6 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No margin notes yet</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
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
                className={`p-4 transition-colors ${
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
                        min={0}
                        value={editRowStr}
                        onChange={(e) => setEditRowStr(e.target.value)}
                        placeholder="Optional"
                        className="w-20 h-8 px-2 text-xs font-mono-tabular rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F5C6E]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => saveEdit(note.id)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-lg bg-[#0F5C6E] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-amber-700 dark:text-amber-400">#{pageMarkerNum}</span>
                        <span aria-hidden="true">·</span>
                        {pageCount > 1 && (
                          <>
                            <span>Page {note.pageNumber}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {note.rowNumber !== null && (
                          <>
                            <span className="font-semibold text-[#0F5C6E] dark:text-sky-400">
                              Row {note.rowNumber}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {note.stitchNumber !== null && (
                          <>
                            <span>St {note.stitchNumber}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{Math.round(note.yPercent)}%</span>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onJumpToNote(note)}
                          title="Move cursor to this note's spot"
                          aria-label="Move cursor to this note"
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-[#0F5C6E] hover:bg-slate-100 dark:text-slate-400 dark:hover:text-sky-400 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(note)}
                          title="Edit note"
                          aria-label="Edit note"
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteNote(note)}
                          title="Delete note"
                          aria-label="Delete note"
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-red-950/50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="mt-1.5 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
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
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <button
          type="button"
          onClick={onExportPdf}
          disabled={isExporting}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
        >
          <FileDown className="w-4 h-4" aria-hidden="true" />
          <span>{isExporting ? 'Building Annotated PDF...' : 'Save Pattern + Notes as PDF'}</span>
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
