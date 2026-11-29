export type PatternSourceType = 'pdf' | 'image';
export type RowDirection = 'bottom-up' | 'top-down';
export type CursorColor = 'amber' | 'sky' | 'teal' | 'rose';
export type ExtraCounterColor = 'teal' | 'amber' | 'sky' | 'rose' | 'violet' | 'emerald';
export type TapCountDirection = 'up' | 'down';

export interface ImageCropRect {
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  rotationDeg?: number;
}

export interface PlacePinState {
  xPercent: number;
  yPercent: number;
  visible: boolean;
}

export interface DrawingStroke {
  id: string;
  pageNumber: number;
  color: string;
  widthPercent: number;
  points: Array<{ x: number; y: number }>;
}

export interface CursorState {
  xPercent: number;
  yPercent: number;
  showHorizontal: boolean;
  showVertical: boolean;
  lineOpacity?: number;
  showCenterLine?: boolean;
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
  imageCrop?: ImageCropRect | null;
  pageCrops?: Record<string, ImageCropRect> | null;
  pageThumbnails?: Record<string, string> | null;
  pin?: PlacePinState | null;
  zoom?: number;
  drawings?: DrawingStroke[];
}

export interface ExtraCounterItem {
  id: string;
  label: string;
  description: string;
  count: number;
  target: number | null;
  color: ExtraCounterColor;
  showDescription?: boolean;
  tapDirection?: TapCountDirection;
}

export interface CounterState {
  rowCount: number;
  targetRows: number | null;
  rowTapDirection?: TapCountDirection;
  stitchCount: number;
  targetStitches: number | null;
  stitchTapDirection?: TapCountDirection;
  repeatCount: number;
  repeatLabel: string;
  repeatTarget: number | null;
  repeatTapDirection?: TapCountDirection;
  extraCounters: ExtraCounterItem[];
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

export interface UserPreferences {
  theme: 'light' | 'dark';
  uiScale: number;
  rightRailMode: 'counters' | 'notes';
  countersCollapsed: boolean;
  notesCollapsed: boolean;
  showCursorTuning: boolean;
  showNoteMarkers: boolean;
  focusMode?: boolean;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'light',
  uiScale: 1,
  rightRailMode: 'counters',
  countersCollapsed: false,
  notesCollapsed: false,
  showCursorTuning: false,
  showNoteMarkers: true,
  focusMode: false,
};

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  lastActivePatternId: string | null;
  pinnedPatternIds?: string[];
  preferences?: UserPreferences;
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

export interface CustomGridStampData {
  id: string;
  name: string;
  dataUrl: string;
  isBuiltin?: boolean;
}

export interface CustomGridData {
  version: 1;
  rows: number;
  cols: number;
  showNumbers: boolean;
  cells: Record<string, string>;
  customStamps: CustomGridStampData[];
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
  thumbnailDataUrl?: string | null;
  updatedAt: number;
  isSample?: boolean;
  isPublic?: boolean;
  isOwner?: boolean;
  ownerUsername?: string;
  ownerDisplayName?: string;
  sharedWithUsernames?: string[];
  hasGridData?: boolean;
  gridData?: CustomGridData | null;
}

export const DEFAULT_CURSOR_STATE: CursorState = {
  xPercent: 48,
  yPercent: 68,
  showHorizontal: true,
  showVertical: true,
  lineOpacity: 90,
  showCenterLine: true,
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
  imageCrop: null,
  pageCrops: null,
  pageThumbnails: null,
  pin: null,
  zoom: 1,
  drawings: [],
};

export const DEFAULT_COUNTER_STATE: CounterState = {
  rowCount: 1,
  targetRows: 20,
  rowTapDirection: 'up',
  stitchCount: 1,
  targetStitches: 16,
  stitchTapDirection: 'up',
  repeatCount: 1,
  repeatLabel: 'Cable Repeat',
  repeatTarget: 8,
  repeatTapDirection: 'up',
  extraCounters: [],
};
