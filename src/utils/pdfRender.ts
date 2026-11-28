import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface RenderedPdfPageImage {
  buffer: ArrayBuffer;
  mimeType: 'image/png';
  width: number;
  height: number;
  pageCount: number;
}

export async function renderPdfPageToPngBuffer(
  pdfData: ArrayBuffer,
  pageNumber: number,
  targetWidth = 1600,
  maxDim = 2800
): Promise<RenderedPdfPageImage> {
  const loadingTask = pdfjsLib.getDocument({ data: pdfData.slice(0) });
  let doc: pdfjsLib.PDFDocumentProxy | null = null;
  try {
    doc = await loadingTask.promise;
    const totalPages = Math.max(1, doc.numPages || 1);
    const clampedPage = Math.max(1, Math.min(totalPages, Math.round(pageNumber) || 1));
    const page = await doc.getPage(clampedPage);
    const baseViewport = page.getViewport({ scale: 1 });

    const maxBaseDim = Math.max(1, baseViewport.width, baseViewport.height);
    const desiredScale = targetWidth / Math.max(1, baseViewport.width);
    const maxAllowedScale = maxDim / maxBaseDim;
    const scale = Math.max(0.5, Math.min(3.5, desiredScale, maxAllowedScale));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable for PDF rendering.');
    }

    // Paint solid white sheet background before PDF rendering so rotated edges stay clean
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode PDF page as image.'))),
        'image/png'
      );
    });
    const buffer = await blob.arrayBuffer();

    return {
      buffer,
      mimeType: 'image/png',
      width: canvas.width,
      height: canvas.height,
      pageCount: totalPages,
    };
  } finally {
    if (doc) {
      await doc.cleanup().catch(() => {});
    }
    await loadingTask.destroy().catch(() => {});
  }
}
