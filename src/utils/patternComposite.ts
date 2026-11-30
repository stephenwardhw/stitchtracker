import { PDFDocument, rgb } from 'pdf-lib';
import type {
  CopiedPatternClip,
  CursorState,
  DrawingStroke,
  ImageCropRect,
  PatternNote,
  PatternProject,
} from '../types/pattern';
import { renderPdfPageToPngBuffer } from './pdfRender';
import { cropImageBufferToCanvas, isCropActive } from './thumbnail';

export interface ClipPlacementRect {
  /** Normalized % in current displayed target page space (can be < 0 or > 100 to expand bounds) */
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
}

export interface CompositeClipResult {
  fileData: ArrayBuffer;
  mimeType: string;
  pageCount: number;
  expanded: boolean;
  transformedCursor: Partial<CursorState>;
  transformedNotes: PatternNote[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function decodeImageFromUrl(url: string, errMsg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(errMsg));
    img.src = url;
  });
}

function rescaleAnnotationsForExpansion(
  cursor: CursorState,
  notes: PatternNote[],
  pageNumber: number,
  sourceType: 'pdf' | 'image',
  minX: number,
  minY: number,
  spanX: number,
  spanY: number
): {
  transformedCursor: Partial<CursorState>;
  transformedNotes: PatternNote[];
} {
  const mapX = (x: number) => round2(clamp(((x - minX) / spanX) * 100, 0, 100));
  const mapY = (y: number) => round2(clamp(((y - minY) / spanY) * 100, 0, 100));
  const scaleX = 100 / spanX;
  const scaleY = 100 / spanY;

  const isTargetPage = (p: number) => sourceType === 'image' || p === pageNumber;

  const nextDrawings: DrawingStroke[] = (cursor.drawings ?? []).map((stroke) => {
    if (!isTargetPage(stroke.pageNumber)) return stroke;
    return {
      ...stroke,
      widthPercent: Number(clamp(stroke.widthPercent * scaleX, 0.15, 3).toFixed(2)),
      points: stroke.points.map((pt) => ({
        x: mapX(pt.x),
        y: mapY(pt.y),
      })),
    };
  });

  const nextNotes: PatternNote[] = notes.map((note) => {
    if (!isTargetPage(note.pageNumber)) return note;
    return {
      ...note,
      xPercent: mapX(note.xPercent),
      yPercent: mapY(note.yPercent),
    };
  });

  const transformedCursor: Partial<CursorState> = {
    xPercent: mapX(cursor.xPercent),
    yPercent: mapY(cursor.yPercent),
    stepXPercent: Number(clamp(cursor.stepXPercent * scaleX, 0.1, 50).toFixed(3)),
    stepYPercent: Number(clamp(cursor.stepYPercent * scaleY, 0.1, 50).toFixed(3)),
    bandWidthPercent: Number(clamp(cursor.bandWidthPercent * scaleX, 0.2, 25).toFixed(3)),
    bandHeightPercent: Number(clamp(cursor.bandHeightPercent * scaleY, 0.2, 25).toFixed(3)),
    pin: cursor.pin
      ? {
          ...cursor.pin,
          xPercent: mapX(cursor.pin.xPercent),
          yPercent: mapY(cursor.pin.yPercent),
        }
      : cursor.pin,
    drawings: nextDrawings,
  };

  if (sourceType === 'image') {
    transformedCursor.imageCrop = null;
  } else {
    const nextPageCrops: Record<string, ImageCropRect> = { ...(cursor.pageCrops ?? {}) };
    delete nextPageCrops[String(pageNumber)];
    transformedCursor.pageCrops =
      Object.keys(nextPageCrops).length > 0 ? nextPageCrops : null;
  }

  return { transformedCursor, transformedNotes: nextNotes };
}

export async function compositeClipOntoPattern(
  targetProject: PatternProject,
  clip: CopiedPatternClip,
  placement: ClipPlacementRect
): Promise<CompositeClipResult> {
  const minX = Math.min(0, placement.xPercent);
  const minY = Math.min(0, placement.yPercent);
  const maxX = Math.max(100, placement.xPercent + placement.widthPercent);
  const maxY = Math.max(100, placement.yPercent + placement.heightPercent);
  const spanX = Math.max(10, maxX - minX);
  const spanY = Math.max(10, maxY - minY);
  const expanded = minX < -0.05 || minY < -0.05 || maxX > 100.05 || maxY > 100.05;

  const clipBlob = new Blob([clip.fileData], { type: clip.mimeType || 'image/png' });
  const clipUrl = URL.createObjectURL(clipBlob);

  try {
    const clipImg = await decodeImageFromUrl(clipUrl, 'Unable to read copied clip image.');

    if (targetProject.sourceType === 'image') {
      const activeCrop = isCropActive(targetProject.cursor.imageCrop)
        ? targetProject.cursor.imageCrop
        : null;
      const {
        canvas: baseCanvas,
        width: baseW,
        height: baseH,
      } = await cropImageBufferToCanvas(
        targetProject.fileData,
        targetProject.mimeType,
        activeCrop,
        3200
      );

      const rawOutW = (spanX / 100) * baseW;
      const rawOutH = (spanY / 100) * baseH;
      const maxDim = 4096;
      const limitScale = Math.min(1, maxDim / Math.max(rawOutW, rawOutH));
      const outW = Math.max(1, Math.round(rawOutW * limitScale));
      const outH = Math.max(1, Math.round(rawOutH * limitScale));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);

      const baseDrawX = ((0 - minX) / spanX) * outW;
      const baseDrawY = ((0 - minY) / spanY) * outH;
      const baseDrawW = (100 / spanX) * outW;
      const baseDrawH = (100 / spanY) * outH;
      ctx.drawImage(baseCanvas, baseDrawX, baseDrawY, baseDrawW, baseDrawH);

      const clipDrawX = ((placement.xPercent - minX) / spanX) * outW;
      const clipDrawY = ((placement.yPercent - minY) / spanY) * outH;
      const clipDrawW = (placement.widthPercent / spanX) * outW;
      const clipDrawH = (placement.heightPercent / spanY) * outH;
      ctx.drawImage(clipImg, clipDrawX, clipDrawY, clipDrawW, clipDrawH);

      const outBlob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to encode composited pattern PNG.'))),
          'image/png'
        );
      });
      const fileData = await outBlob.arrayBuffer();

      const { transformedCursor, transformedNotes } = rescaleAnnotationsForExpansion(
        targetProject.cursor,
        targetProject.notes,
        1,
        'image',
        minX,
        minY,
        spanX,
        spanY
      );

      return {
        fileData,
        mimeType: 'image/png',
        pageCount: 1,
        expanded,
        transformedCursor,
        transformedNotes,
      };
    }

    // PDF target: keep all other pages intact and update the active page cleanly
    const pdfDoc = await PDFDocument.load(targetProject.fileData);
    const totalPages = Math.max(1, pdfDoc.getPageCount());
    const targetPageNum = clamp(targetProject.currentPage || 1, 1, totalPages);
    const pageIndex = targetPageNum - 1;
    const page = pdfDoc.getPage(pageIndex);

    const activePageCrop = targetProject.cursor.pageCrops?.[String(targetPageNum)];
    const hasCustomPageCrop = isCropActive(activePageCrop);
    const rotationAngle = ((page.getRotation().angle % 360) + 360) % 360;

    // Ensure clip bytes are PNG for pdf-lib embedPng
    const clipPngBytes = new Uint8Array(clip.fileData);
    const embeddedClip = await pdfDoc.embedPng(clipPngBytes);

    if (!hasCustomPageCrop && rotationAngle === 0) {
      const box = page.getCropBox() || page.getMediaBox();
      const origX = box.x;
      const origY = box.y;
      const origW = Math.max(1, box.width);
      const origH = Math.max(1, box.height);

      const newX = origX + (minX / 100) * origW;
      const newY = origY - ((maxY - 100) / 100) * origH;
      const newW = (spanX / 100) * origW;
      const newH = (spanY / 100) * origH;

      page.setMediaBox(newX, newY, newW, newH);
      page.setCropBox(newX, newY, newW, newH);

      // Paint white strips in any newly added margin area so outer bleed stays clean
      if (minX < 0) {
        page.drawRectangle({
          x: newX,
          y: newY,
          width: origX - newX,
          height: newH,
          color: rgb(1, 1, 1),
        });
      }
      if (maxX > 100) {
        page.drawRectangle({
          x: origX + origW,
          y: newY,
          width: newX + newW - (origX + origW),
          height: newH,
          color: rgb(1, 1, 1),
        });
      }
      if (minY < 0) {
        page.drawRectangle({
          x: newX,
          y: origY + origH,
          width: newW,
          height: newY + newH - (origY + origH),
          color: rgb(1, 1, 1),
        });
      }
      if (maxY > 100) {
        page.drawRectangle({
          x: newX,
          y: newY,
          width: newW,
          height: origY - newY,
          color: rgb(1, 1, 1),
        });
      }

      const clipPdfX = origX + (placement.xPercent / 100) * origW;
      const clipPdfW = (placement.widthPercent / 100) * origW;
      const clipPdfH = (placement.heightPercent / 100) * origH;
      const clipPdfY = origY + origH - ((placement.yPercent + placement.heightPercent) / 100) * origH;

      page.drawImage(embeddedClip, {
        x: clipPdfX,
        y: clipPdfY,
        width: clipPdfW,
        height: clipPdfH,
      });
    } else {
      // Page had rotation or a display crop: flatten that single PDF page + clip cleanly onto a replacement page
      const rendered = await renderPdfPageToPngBuffer(
        targetProject.fileData,
        targetPageNum,
        1600,
        2800
      );
      const {
        canvas: baseCanvas,
        width: baseW,
        height: baseH,
      } = await cropImageBufferToCanvas(
        rendered.buffer,
        'image/png',
        hasCustomPageCrop ? activePageCrop : null,
        3200
      );

      const rawOutW = (spanX / 100) * baseW;
      const rawOutH = (spanY / 100) * baseH;
      const limitScale = Math.min(1, 3600 / Math.max(rawOutW, rawOutH));
      const outW = Math.max(1, Math.round(rawOutW * limitScale));
      const outH = Math.max(1, Math.round(rawOutH * limitScale));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);

      ctx.drawImage(
        baseCanvas,
        ((0 - minX) / spanX) * outW,
        ((0 - minY) / spanY) * outH,
        (100 / spanX) * outW,
        (100 / spanY) * outH
      );
      ctx.drawImage(
        clipImg,
        ((placement.xPercent - minX) / spanX) * outW,
        ((placement.yPercent - minY) / spanY) * outH,
        (placement.widthPercent / spanX) * outW,
        (placement.heightPercent / spanY) * outH
      );

      const pagePngBlob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to encode composited PDF page.'))),
          'image/png'
        );
      });
      const pagePngBytes = new Uint8Array(await pagePngBlob.arrayBuffer());
      const embeddedPageImg = await pdfDoc.embedPng(pagePngBytes);

      const box = page.getCropBox() || page.getMediaBox();
      const targetPtW = Math.max(72, (spanX / 100) * Math.max(1, box.width));
      const targetPtH = Math.max(72, (targetPtW * outH) / Math.max(1, outW));

      const newPage = pdfDoc.insertPage(pageIndex, [targetPtW, targetPtH]);
      newPage.drawImage(embeddedPageImg, {
        x: 0,
        y: 0,
        width: targetPtW,
        height: targetPtH,
      });
      pdfDoc.removePage(pageIndex + 1);
    }

    const pdfBytes = await pdfDoc.save();
    const fileData = pdfBytes.slice().buffer;

    const { transformedCursor, transformedNotes } = rescaleAnnotationsForExpansion(
      targetProject.cursor,
      targetProject.notes,
      targetPageNum,
      'pdf',
      minX,
      minY,
      spanX,
      spanY
    );

    return {
      fileData,
      mimeType: 'application/pdf',
      pageCount: totalPages,
      expanded,
      transformedCursor,
      transformedNotes,
    };
  } finally {
    URL.revokeObjectURL(clipUrl);
  }
}
