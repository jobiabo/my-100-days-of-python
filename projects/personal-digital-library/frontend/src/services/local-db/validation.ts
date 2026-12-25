import {
  DOCUMENT_FORMATS,
  type DocumentFormat,
  type DocumentPatch,
  type LocalAvailability,
  type NewDocumentInput,
} from '../../types/document';
import { ValidationError } from './errors';

export const LIMITS = {
  title: 500,
  author: 300,
  fileName: 255,
  description: 5000,
} as const;

const HASH_RE = /^[0-9a-f]{64}$/;

function optionalText(field: keyof typeof LIMITS, value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ValidationError(field, `${field} must be text.`);
  const trimmed = value.trim();
  if (trimmed === '') return null;
  if (trimmed.length > LIMITS[field]) {
    throw new ValidationError(field, `${field} must be at most ${LIMITS[field]} characters.`);
  }
  return trimmed;
}

export function validateTitle(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ValidationError('title', 'Title is required.');
  }
  const title = value.trim();
  if (title.length > LIMITS.title) {
    throw new ValidationError('title', `Title must be at most ${LIMITS.title} characters.`);
  }
  return title;
}

export function validateFormat(value: unknown): DocumentFormat {
  if (!DOCUMENT_FORMATS.includes(value as DocumentFormat)) {
    throw new ValidationError('format', 'Format must be PDF, DOCX or TXT.');
  }
  return value as DocumentFormat;
}

function validateNonNegativeInt(field: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(field, `${field} must be a whole number of 0 or more.`);
  }
  return value;
}

/** The editable fields of a document after validation and normalisation. */
export interface DocumentFields {
  source?: 'platform';
  platformBookId?: string;
  platformVersion?: number;
  title: string;
  format: DocumentFormat;
  author: string | null;
  fileName: string | null;
  fileSize: number;
  contentHash: string | null;
  pageCount: number | null;
  description: string | null;
  localAvailability: LocalAvailability;
}

export function normaliseDocumentFields(input: NewDocumentInput): DocumentFields {
  const contentHash = input.contentHash ?? null;
  if (contentHash !== null && !HASH_RE.test(contentHash)) {
    throw new ValidationError('contentHash', 'Content hash must be 64 lowercase hex characters (SHA-256).');
  }
  const pageCount = input.pageCount ?? null;
  if (pageCount !== null) validateNonNegativeInt('pageCount', pageCount);
  const availability = input.localAvailability ?? 'missing';
  if (availability !== 'available' && availability !== 'missing') {
    throw new ValidationError('localAvailability', 'Invalid availability.');
  }
  if (input.source === 'platform' && (!input.platformBookId || !/^[0-9a-f-]{36}$/i.test(input.platformBookId) || !Number.isSafeInteger(input.platformVersion) || input.platformVersion! < 1)) {
    throw new ValidationError('source', 'Invalid platform book reference.');
  }
  return {
    ...(input.source === 'platform' ? { source: input.source, platformBookId: input.platformBookId, platformVersion: input.platformVersion } : {}),
    title: validateTitle(input.title),
    format: validateFormat(input.format),
    author: optionalText('author', input.author),
    fileName: optionalText('fileName', input.fileName),
    fileSize: validateNonNegativeInt('fileSize', input.fileSize ?? 0),
    contentHash,
    pageCount,
    description: optionalText('description', input.description),
    localAvailability: availability,
  };
}

/** Applies a patch on top of an existing record's editable fields and re-validates the result. */
export function applyPatch(current: DocumentFields, patch: DocumentPatch): DocumentFields {
  return normaliseDocumentFields({ ...current, ...patch });
}
