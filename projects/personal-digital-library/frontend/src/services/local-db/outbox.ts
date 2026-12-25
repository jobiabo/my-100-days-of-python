import { STORES } from './schema';
import { promisifyRequest } from './idb';
import { newId, nowIso } from './ids';

export type OutboxEntityType =
  | 'document'
  | 'reading_state'
  | 'collection'
  | 'collection_document'
  | 'bookmark'
  | 'highlight'
  | 'note'
  | 'reading_session';
export type OutboxOperationKind = 'upsert' | 'delete';
export type OutboxStatus = 'pending' | 'in_flight' | 'done' | 'failed';

/**
 * A durable record of "something changed locally and still has to reach the server".
 * `operationId` makes delivery idempotent: the server remembers IDs it has applied, so a
 * retry after a dropped connection can never apply the same change twice (ADR-001 rule 4).
 * The payload shape is provisional until Milestone 9 defines the sync protocol.
 */
export interface OutboxOperation {
  /** Assigned by IndexedDB on insert; strictly increasing. Defines replay order. */
  seq?: number;
  operationId: string;
  entityType: OutboxEntityType;
  entityId: string;
  operation: OutboxOperationKind;
  /** Version the change was made against (null for creations). Used for conflict detection. */
  baseVersion: number | null;
  payload: unknown;
  createdAt: string;
  retryCount: number;
  status: OutboxStatus;
}

export type OutboxDraft = Pick<
  OutboxOperation,
  'entityType' | 'entityId' | 'operation' | 'baseVersion' | 'payload'
>;

/** Appends an operation inside the caller's transaction so data change and queue entry commit atomically. */
export async function appendOutbox(tx: IDBTransaction, draft: OutboxDraft): Promise<OutboxOperation> {
  const outbox = tx.objectStore(STORES.syncOutbox);
  if (draft.operation === 'upsert' && ['reading_state','reading_session'].includes(draft.entityType)) {
    const prior = await promisifyRequest<OutboxOperation[]>(outbox.index('by_entity').getAll([draft.entityType,draft.entityId]));
    for (const old of prior) if (old.operation === 'upsert' && old.status === 'pending' && old.seq !== undefined) {
      draft = { ...draft, baseVersion: old.baseVersion };
      await promisifyRequest(outbox.delete(old.seq));
    }
  }
  const op: OutboxOperation = {
    ...draft,
    operationId: newId(),
    createdAt: nowIso(),
    retryCount: 0,
    status: 'pending',
  };
  await promisifyRequest(outbox.add(op));
  return op;
}
