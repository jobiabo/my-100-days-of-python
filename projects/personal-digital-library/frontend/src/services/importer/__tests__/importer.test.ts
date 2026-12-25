import { describe, expect, it } from 'vitest';
import { freshDatabase } from '../../../test/helpers';
import { IdbFileStorage } from '../../file-storage/idbFileStorage';
import { fileKeyForDocument, type FileStorage } from '../../file-storage/types';
import { IndexedDbDocumentRepository } from '../../local-db/documentRepository';
import { createStores } from '../../local-db/stores';
import { createZip } from '../../zip/zip';
import { paragraphsFromDocumentXml } from '../docx';
import { createImporter, formatFromFileName, ImportError, MAX_IMPORT_BYTES, titleFromFileName, verifySignature } from '../importer';

function setup() {
  const { provider } = freshDatabase();
  const documents = new IndexedDbDocumentRepository(provider);
  const files = new IdbFileStorage(provider);
  const stores = createStores(provider);
  return { documents, files, stores, importer: createImporter({ documents, files, texts: stores.text }) };
}

const txt = (name: string, content: string) => new File([content], name, { type: 'text/plain' });

describe('importer — validation', () => {
  it('maps extensions to formats and rejects others', () => {
    expect(formatFromFileName('Book.PDF')).toBe('pdf');
    expect(formatFromFileName('notes.txt')).toBe('txt');
    expect(formatFromFileName('virus.exe')).toBeNull();
    expect(formatFromFileName('noextension')).toBeNull();
  });

  it('checks real file signatures, not just extensions', async () => {
    await expect(verifySignature(new Blob(['%PDF-1.7\n']), 'pdf')).resolves.toBeUndefined();
    await expect(verifySignature(new Blob(['MZ not a pdf']), 'pdf')).rejects.toBeInstanceOf(ImportError);
    await expect(verifySignature(new Blob(['plain text']), 'docx')).rejects.toBeInstanceOf(ImportError);
    await expect(verifySignature(new Blob([new Uint8Array([80, 75, 3, 4, 0])]), 'docx')).resolves.toBeUndefined();
    await expect(verifySignature(new Blob([new Uint8Array([72, 0, 73])]), 'txt')).rejects.toBeInstanceOf(ImportError);
  });

  it('derives readable titles from file names', () => {
    expect(titleFromFileName('the_go_programming_language.pdf')).toBe('the go programming language');
    expect(titleFromFileName('.pdf')).toBe('Untitled document');
  });

  it('refuses unsupported, empty, oversized and non-UTF-8 files before storing anything', async () => {
    const { importer, documents } = setup();
    await expect(importer.prepare(txt('a.exe', 'x'))).rejects.toThrow(/PDF, DOCX and TXT/);
    await expect(importer.prepare(txt('a.txt', ''))).rejects.toThrow(/empty/);
    const big = new File([new Uint8Array(1)], 'big.txt');
    Object.defineProperty(big, 'size', { value: MAX_IMPORT_BYTES + 1 });
    await expect(importer.prepare(big)).rejects.toThrow(/limit/);
    await expect(importer.prepare(new File([new Uint8Array([0xff, 0xfe, 0xfa, 0x41])], 'bad.txt'))).rejects.toThrow(/UTF-8/);
    expect(await documents.list()).toEqual([]);
  });
});

describe('importer — TXT end to end', () => {
  it('imports a text file: stores bytes, record, hash and searchable text', async () => {
    const { importer, documents, files, stores } = setup();
    const prepared = await importer.prepare(txt('my_notes.txt', 'Goroutines are cheap.'));
    expect(prepared).toMatchObject({ format: 'txt', title: 'my notes', pageCount: null, duplicates: [], scanned: false });
    expect(prepared.hash).toMatch(/^[0-9a-f]{64}$/);

    const doc = await importer.commit(prepared);
    expect(doc).toMatchObject({ title: 'my notes', format: 'txt', localAvailability: 'available', contentHash: prepared.hash });
    expect(await (await files.get(fileKeyForDocument(doc.id)))!.text()).toBe('Goroutines are cheap.');
    expect((await stores.text.get(doc.id))?.pages).toEqual(['Goroutines are cheap.']);
    expect((await documents.list()).map((d) => d.id)).toEqual([doc.id]);
  });

  it('detects duplicate content even under a different file name (FR-03)', async () => {
    const { importer } = setup();
    const first = await importer.commit(await importer.prepare(txt('one.txt', 'same bytes')));
    const second = await importer.prepare(txt('two.txt', 'same bytes'));
    expect(second.duplicates.map((d) => d.id)).toEqual([first.id]);
    const different = await importer.prepare(txt('three.txt', 'other bytes'));
    expect(different.duplicates).toEqual([]);
  });

  it('removes the stored file again if the record cannot be created', async () => {
    const { importer, files, documents } = setup();
    const prepared = await importer.prepare(txt('x.txt', 'hello'));
    const putKeys: string[] = [];
    const spyFiles: FileStorage = {
      kind: files.kind,
      put: (key, data) => (putKeys.push(key), files.put(key, data)),
      get: (key) => files.get(key),
      has: (key) => files.has(key),
      delete: (key) => files.delete(key),
    };
    const broken = createImporter({
      documents: Object.assign(Object.create(documents) as typeof documents, { create: () => Promise.reject(new Error('disk full')) }),
      files: spyFiles,
      texts: { put: () => Promise.resolve() },
    });
    await expect(broken.commit(prepared)).rejects.toThrow('disk full');
    expect(putKeys).toHaveLength(1);
    expect(await files.has(putKeys[0]!)).toBe(false); // no orphan file left behind
  });
});

describe('DOCX text extraction', () => {
  it('turns document.xml into clean paragraphs with entities decoded', () => {
    const xml =
      '<w:body><w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p><w:p/><w:p><w:r><w:t xml:space="preserve">A </w:t></w:r><w:r><w:t>B</w:t><w:tab/><w:t>C</w:t></w:r></w:p><w:p><w:pPr/></w:p></w:body>';
    expect(paragraphsFromDocumentXml(xml)).toEqual(['Hello & welcome', 'A B\tC']);
  });

  it('reads a real minimal DOCX container', async () => {
    const { extractDocx } = await import('../docx');
    const doc = await createZip([
      { name: 'word/document.xml', data: new TextEncoder().encode('<w:document><w:body><w:p><w:r><w:t>Chapter one</w:t></w:r></w:p></w:body></w:document>') },
      { name: 'docProps/core.xml', data: new TextEncoder().encode('<cp:coreProperties><dc:title>My Doc</dc:title><dc:creator>Ada</dc:creator></cp:coreProperties>') },
    ]);
    expect(await extractDocx(doc)).toEqual({ title: 'My Doc', author: 'Ada', paragraphs: ['Chapter one'] });
    await expect(extractDocx(await createZip([{ name: 'x', data: new Uint8Array([1]) }]))).rejects.toThrow(/Word document/);
  });
});
