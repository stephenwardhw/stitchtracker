export type PatternSourceType = 'pdf' | 'image';
export type RowDirection = 'bottom-up' | 'top-down';
export type CursorColor = 'amber' | 'sky' | 'teal' | 'rose';
export type ExtraCounterColor = 'teal' | 'amber' | 'sky' | 'rose' | 'violet' | 'emerald';
export type CounterSurfaceColor = ExtraCounterColor | 'slate';
export type CounterBgOpacity = 15 | 35 | 65 | 90;
export type TapCountDirection = 'up' | 'down';

export interface BookDewarpPoint {
  x: number;
  y: number;
}

export interface BookDewarpConfig {
  tl: BookDewarpPoint;
  tr: BookDewarpPoint;
  br: BookDewarpPoint;
  bl: BookDewarpPoint;
  topCurve: number;
  bottomCurve: number;
  leftCurve: number;
  rightCurve: number;
}

export type QuarterTurnRotation = 0 | 90 | 180 | 270;

export interface ImageCropRect {
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  rotationDeg?: number;
  rotate90?: QuarterTurnRotation;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  dewarp?: BookDewarpConfig | null;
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
  bgOpacity?: CounterBgOpacity;
  showDescription?: boolean;
  tapDirection?: TapCountDirection;
}

export interface CounterState {
  rowCount: number;
  targetRows: number | null;
  rowTapDirection?: TapCountDirection;
  rowColor?: CounterSurfaceColor;
  rowBgOpacity?: CounterBgOpacity;
  stitchCount: number;
  targetStitches: number | null;
  stitchTapDirection?: TapCountDirection;
  stitchColor?: CounterSurfaceColor;
  stitchBgOpacity?: CounterBgOpacity;
  repeatCount: number;
  repeatLabel: string;
  repeatTarget: number | null;
  repeatTapDirection?: TapCountDirection;
  repeatColor?: CounterSurfaceColor;
  repeatBgOpacity?: CounterBgOpacity;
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
export type RightRailPreference = 'split' | 'counters' | 'notes';
export type DefaultRowDirectionOption = 'auto' | RowDirection;
export type PdfExportPageSizePref = 'auto' | 'letter' | 'a4' | 'legal' | 'tabloid';
export type PdfExportMarginPref = 'narrow' | 'standard' | 'wide';

export interface UserPreferences {
  theme: 'light' | 'dark';
  uiScale: number;
  rightRailMode: RightRailPreference;
  countersCollapsed: boolean;
  notesCollapsed: boolean;
  showCursorTuning: boolean;
  showNoteMarkers: boolean;
  focusMode?: boolean;
  showStitchCounter: boolean;
  showStitchLine: boolean;
  defaultCounterBgOpacity: CounterBgOpacity;
  defaultRowColor: CounterSurfaceColor;
  defaultStitchColor: CounterSurfaceColor;
  defaultRepeatColor: CounterSurfaceColor;
  defaultTapDirection: TapCountDirection;
  defaultCursorColor: CursorColor;
  defaultLineOpacity: number;
  defaultShowCenterLine: boolean;
  defaultRowDirection: DefaultRowDirectionOption;
  defaultLinkRowToCursor: boolean;
  defaultPdfPageSize: PdfExportPageSizePref;
  defaultPdfMarginWidth: PdfExportMarginPref;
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
  showStitchCounter: true,
  showStitchLine: true,
  defaultCounterBgOpacity: 15,
  defaultRowColor: 'teal',
  defaultStitchColor: 'slate',
  defaultRepeatColor: 'slate',
  defaultTapDirection: 'up',
  defaultCursorColor: 'amber',
  defaultLineOpacity: 90,
  defaultShowCenterLine: true,
  defaultRowDirection: 'auto',
  defaultLinkRowToCursor: true,
  defaultPdfPageSize: 'auto',
  defaultPdfMarginWidth: 'standard',
};

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  lastActivePatternId: string | null;
  lastActiveProjectId?: string | null;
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

export interface LibraryFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectPatternStateSnapshot {
  currentPage: number;
  cursor: CursorState;
  counters: CounterState;
  notes: PatternNote[];
  updatedAt: number;
}

export interface KnittingProject {
  id: string;
  name: string;
  patternIds: string[];
  activePatternId: string | null;
  pinnedPatternIds: string[];
  patternStates: Record<string, ProjectPatternStateSnapshot>;
  createdAt: number;
  updatedAt: number;
}

export interface CopiedPatternClip {
  id: string;
  sourcePatternId: string;
  sourcePatternName: string;
  sourcePageNumber: number;
  mimeType: string;
  fileData: ArrayBuffer;
  previewUrl: string;
  width: number;
  height: number;
  createdAt: number;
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
  folderId?: string | null;
  createdAt?: number;
  updatedAt: number;
  lastAccessedAt?: number;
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
  rowColor: 'teal',
  rowBgOpacity: 15,
  stitchCount: 1,
  targetStitches: 16,
  stitchTapDirection: 'up',
  stitchColor: 'slate',
  stitchBgOpacity: 15,
  repeatCount: 1,
  repeatLabel: 'Cable Repeat',
  repeatTarget: 8,
  repeatTapDirection: 'up',
  repeatColor: 'slate',
  repeatBgOpacity: 15,
  extraCounters: [],
};
