import type { SyncFields } from './document';

/** Base of every synchronisable user entity (ADR-001 sync rule 2). */
export interface Entity extends SyncFields {
  id: string;
}

/** One row per document; `id` equals the document id. */
export interface ReadingState extends Entity {
  documentId: string;
  favorite: boolean;
  lastOpenedAt: string | null;
  /** 1-based page for PDFs; null for text documents. */
  page: number | null;
  /** 0–1 scroll position for TXT/DOCX documents. */
  position: number | null;
  /** 0–1 overall progress. */
  progress: number | null;
}

export interface Collection extends Entity {
  name: string;
  description: string | null;
}

export interface CollectionDocument extends Entity {
  collectionId: string;
  documentId: string;
  addedAt: string;
}

export interface Bookmark extends Entity {
  documentId: string;
  label: string;
  page: number | null;
  position: number | null;
}

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

/** A rectangle as fractions (0–1) of the page box, so it stays correct at every zoom level. */
export interface HighlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Highlight extends Entity {
  documentId: string;
  page: number;
  selectedText: string;
  rects: HighlightRect[];
  color: HighlightColor;
  note: string | null;
}

export interface Note extends Entity {
  documentId: string | null;
  highlightId: string | null;
  page: number | null;
  title: string;
  body: string;
}

export interface ReadingSession extends Entity {
  documentId: string;
  startedAt: string;
  endedAt: string;
  startPage: number | null;
  endPage: number | null;
  maxPage: number | null;
  durationSeconds: number;
}

export interface ReadingGoal {
  dailyMinutes: number;
  weeklyMinutes: number;
}

/** Extracted text per page (a single entry for TXT/DOCX). Derived data used only for search. */
export interface DocumentText {
  documentId: string;
  pages: string[];
  truncated: boolean;
}
