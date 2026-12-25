export const DOCUMENT_FORMATS = ['pdf', 'docx', 'txt'] as const;
export type DocumentFormat = (typeof DOCUMENT_FORMATS)[number];

/** Whether the document's bytes are stored on this device. */
export type LocalAvailability = 'available' | 'missing';

/** Fields every synchronisable entity carries (ADR-001, sync rule 2). */
export interface SyncFields {
  /** ISO-8601 UTC timestamps. */
  createdAt: string;
  updatedAt: string;
  /** Monotonic revision, starts at 1 and increments on every local mutation. */
  version: number;
  /** Tombstone: non-null means deleted. Kept until the server acknowledges (FR-24). */
  deletedAt: string | null;
}

export interface DocumentRecord extends SyncFields {
  /** Client-generated UUID so records can exist offline before any upload. */
  id: string;
  /** Platform catalogue records use the server book UUID and a versioned local file. */
  source?: 'platform';
  platformBookId?: string;
  platformVersion?: number;
  title: string;
  author: string | null;
  format: DocumentFormat;
  fileName: string | null;
  /** Size in bytes. 0 for metadata-only records. */
  fileSize: number;
  /** SHA-256 hex of the file bytes; null until a file is imported (Milestone 2). */
  contentHash: string | null;
  pageCount: number | null;
  description: string | null;
  localAvailability: LocalAvailability;
  importedAt: string;
}

export interface NewDocumentInput {
  /** Optional client-chosen id (the importer needs it to name the stored file before the record exists). */
  id?: string;
  /** Platform catalogue records use the server book UUID and a versioned local file. */
  source?: 'platform';
  platformBookId?: string;
  platformVersion?: number;
  title: string;
  format: DocumentFormat;
  author?: string | null;
  fileName?: string | null;
  fileSize?: number;
  contentHash?: string | null;
  pageCount?: number | null;
  description?: string | null;
  localAvailability?: LocalAvailability;
}

export type DocumentPatch = Partial<NewDocumentInput>;
