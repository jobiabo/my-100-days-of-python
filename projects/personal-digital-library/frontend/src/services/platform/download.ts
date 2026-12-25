import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { Services } from '../../app/services';
import { platformUrl, type Book } from './client';
import { newId } from '../local-db/ids';
import { installDownload } from './local';

export type DownloadStatus =
  'idle' | 'downloading' | 'paused' | 'verifying' | 'complete' | 'failed' | 'cancelled';
export interface DownloadSnapshot {
  status: DownloadStatus;
  received: number;
  total: number;
  error?: string;
}

/** Foreground resumable transfer; verified before any existing download can be replaced. */
export class BookDownload {
  private controller: AbortController | null = null;
  private chunks: Uint8Array<ArrayBuffer>[] = [];
  private digest = sha256.create();
  private received = 0;
  private status: DownloadStatus = 'idle';
  private running = false;
  private readonly temporaryKey = 'download-' + newId();
  private stop: 'paused' | 'cancelled' | null = null;
  constructor(
    private services: Services,
    private book: Book,
    private emit: (state: DownloadSnapshot) => void,
    private request: typeof fetch = fetch,
  ) {}
  private report(status: DownloadStatus, error?: string) {
    this.status = status;
    this.emit({ status, received: this.received, total: this.book.fileSize, error });
  }
  private discard() {
    this.chunks = [];
    this.received = 0;
    this.digest = sha256.create();
  }
  pause() {
    if (this.status === 'downloading') {
      this.stop = 'paused';
      this.controller?.abort();
    }
  }
  cancel() {
    if (this.status === 'verifying' || this.status === 'complete') return;
    this.stop = 'cancelled';
    this.controller?.abort();
    if (!this.running) {
      this.discard();
      void this.services.files.delete(this.temporaryKey).catch(() => undefined);
      this.report('cancelled');
    }
  }
  async start() {
    if (this.running || this.status === 'complete' || this.status === 'verifying') return;
    this.running = true;
    this.stop = null;
    if (this.status !== 'paused') this.discard();
    this.controller = new AbortController();
    const signal = this.controller.signal;
    this.report('downloading');
    let writer: FileSystemWritableFileStream | undefined;
    try {
      const session = await this.services.auth.getSession(signal);
      if (!session.authenticated || session.user.id !== this.services.identity)
        throw new Error('Sign in again to download.');
      const headers: Record<string, string> = {};
      if (this.received) {
        headers.Range = `bytes=${this.received}-`;
        headers['If-Range'] = `"${this.book.contentHash}"`;
      }
      const response = await this.request(platformUrl(`/books/${this.book.id}/file`), {
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
        headers,
      });
      if (!response.ok) throw new Error(`Download failed (${response.status}).`);
      if (
        response.headers.get('X-PDL-SHA256') !== this.book.contentHash ||
        Number(response.headers.get('X-PDL-Version')) !== this.book.fileVersion
      )
        throw new Error('The book was updated. Refresh its details before downloading.');
      if (response.status === 206) {
        const range = response.headers.get('Content-Range');
        if (
          !range?.startsWith(`bytes ${this.received}-`) ||
          !range.endsWith(`/${this.book.fileSize}`)
        )
          throw new Error('Invalid resume response.');
      } else if (this.received) {
        this.discard();
      }
      if (!response.body) throw new Error('Streaming downloads are unavailable in this browser.');
      if (this.services.files.openWriter)
        writer = await this.services.files.openWriter(this.temporaryKey, this.received);
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (signal.aborted) throw new DOMException('Transfer stopped', 'AbortError');
          if (done) break;
          if (this.received + value.byteLength > this.book.fileSize)
            throw new Error('Download is larger than its declared size.');
          const chunk = new Uint8Array(value);
          if (writer) await writer.write(chunk);
          else this.chunks.push(chunk);
          this.received += chunk.byteLength;
          this.digest.update(chunk);
          this.report('downloading');
        }
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
      if (signal.aborted) throw new DOMException('Transfer stopped', 'AbortError');
      if (writer) {
        await writer.close();
        writer = undefined;
      }
      this.report('verifying');
      if (
        this.received !== this.book.fileSize ||
        bytesToHex(this.digest.digest()) !== this.book.contentHash
      )
        throw new Error('Integrity check failed. Retry the download.');
      const blob = this.services.files.openWriter
        ? await this.services.files.get(this.temporaryKey)
        : new Blob(this.chunks, { type: 'application/pdf' });
      if (!blob || blob.size !== this.book.fileSize)
        throw new Error('Staged file is incomplete. Retry the download.');
      if (this.services.files.openWriter) {
        const verify = sha256.create(),
          staged = blob.stream().getReader();
        try {
          while (true) {
            const { done, value } = await staged.read();
            if (done) break;
            verify.update(value);
          }
        } finally {
          staged.releaseLock();
        }
        if (bytesToHex(verify.digest()) !== this.book.contentHash)
          throw new Error('Stored file integrity check failed. Retry the download.');
      }
      await navigator.storage?.persist?.().catch(() => false);
      await installDownload(this.services, this.book, blob);
      this.chunks = [];
      await this.services.files.delete(this.temporaryKey).catch(() => undefined);
      this.report('complete');
    } catch (e) {
      if ((this.stop as string | null) === 'paused' && signal.aborted) {
        // Commit the partial staging file, not the playable copy, to allow Range resume.
        try {
          if (writer) {
            await writer.close();
            writer = undefined;
          }
          this.report('paused');
        } catch {
          this.discard();
          await this.services.files.delete(this.temporaryKey).catch(() => undefined);
          this.report('failed', 'Could not store the paused transfer.');
        }
      } else {
        if (writer) await writer.abort().catch(() => undefined);
        this.discard();
        await this.services.files.delete(this.temporaryKey).catch(() => undefined);
        this.report(
          (this.stop as string | null) === 'cancelled' ? 'cancelled' : 'failed',
          (this.stop as string | null) === 'cancelled'
            ? undefined
            : e instanceof Error
              ? e.message
              : 'Download failed.',
        );
      }
    } finally {
      this.running = false;
      this.controller = null;
    }
  }
}
