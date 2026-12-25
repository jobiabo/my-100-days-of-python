import type * as PdfJs from 'pdfjs-dist';

let loading: Promise<typeof PdfJs> | null = null;

/** Loads PDF.js (and its worker) on first use, so the main bundle stays small. */
export function loadPdfjs(): Promise<typeof PdfJs> {
  loading ??= (async () => {
    const lib = await import('pdfjs-dist');
    const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    lib.GlobalWorkerOptions.workerSrc = worker;
    return lib;
  })().catch((e: unknown) => {
    loading = null; // allow retry
    throw e;
  });
  return loading;
}

/** Font/CMap data copied to /pdfjs by `npm install` (scripts/copy-pdfjs-assets.mjs) for offline use. */
export function pdfDocumentOptions(data: Uint8Array) {
  const base = import.meta.env.BASE_URL;
  return {
    data,
    isEvalSupported: false,
    enableXfa: false,
    cMapUrl: `${base}pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}pdfjs/standard_fonts/`,
  };
}
