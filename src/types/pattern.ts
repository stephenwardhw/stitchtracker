export type PatternSourceType = 'pdf' | 'image' | 'composite';
export type RowDirection = 'bottom-up' | 'top-down';
export type CursorColor = 'amber' | 'sky' | 'teal' | 'rose';
export type ExtraCounterColor = 'teal' | 'amber' | 'sky' | 'rose' | 'violet' | 'emerald';

export interface CursorState {
  xPercent: number;
  yPercent: number;
  showHorizontal: boolean;
  showVertical: boolean;
  locked: boolean;
  tuningLocked: boolean;
  stepYPercent: number;
  stepXPercent: number;
  bandHeightPercent: number;
  bandWidthPercent: number;
  linkRowToCursor: boolean;
  linkStitchToCursor: boolean;
  rowDirection: RowDirection;
  color: CursorColor;
}

export interface ExtraCounterItem {
  id: string;
  label: string;
  description: string;
  count: number;
  target: number | null;
  color: ExtraCounterColor;
}

export interface CompositePanelLayout {
  id: string;
  patternId: string;
  patternName: string;
  sourceType: 'pdf' | 'image';
  mimeType: string;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
}

export interface CounterState {
  rowCount: number;
  targetRows: number | null;
  stitchCount: number;
  targetStitches: number | null;
  repeatCount: number;
  repeatLabel: string;
  repeatTarget: number | null;
  extraCounters: ExtraCounterItem[];
  panels?: CompositePanelLayout[];
}

export interface PatternNote {
  id: string;
  pageNumber: number;
  yPercent: number;
  xPercent: number;
  rowNumber: number | null;
  stitchNumber: number | null;
  text: string;
  createdAt: number;
  updatedAt: number;
}

export type UserRole = 'admin' | 'user';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  lastActivePatternId: string | null;
  createdAt?: number;
}

export interface AdminUserSummary {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  createdAt: number;
  lastActivePatternId: string | null;
  ownedPatternCount: number;
  sharedPatternCount: number;
  hasActiveResetCode: boolean;
  resetTokenExpiresAt: number | null;
}

export interface PatternProject {
  id: string;
  name: string;
  sourceType: PatternSourceType;
  mimeType: string;
  fileData: ArrayBuffer;
  pageCount: number;
  currentPage: number;
  cursor: CursorState;
  counters: CounterState;
  notes: PatternNote[];
  updatedAt: number;
  isSample?: boolean;
  isOwner?: boolean;
  ownerUsername?: string;
  sharedWithUsernames?: string[];
}

export const DEFAULT_CURSOR_STATE: CursorState = {
  xPercent: 48,
  yPercent: 68,
  showHorizontal: true,
  showVertical: true,
  locked: false,
  tuningLocked: false,
  stepYPercent: 3.1,
  stepXPercent: 4.0,
  bandHeightPercent: 2.6,
  bandWidthPercent: 2.4,
  linkRowToCursor: true,
  linkStitchToCursor: false,
  rowDirection: 'bottom-up',
  color: 'amber',
};

export const DEFAULT_COUNTER_STATE: CounterState = {
  rowCount: 1,
  targetRows: 20,
  stitchCount: 1,
  targetStitches: 16,
  repeatCount: 1,
  repeatLabel: 'Cable Repeat',
  repeatTarget: 8,
  extraCounters: [],
};
