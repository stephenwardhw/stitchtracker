import { PDFDocument, PDFPage, StandardFonts, rgb, PDFFont, degrees } from 'pdf-lib';
import { DrawingStroke, PatternNote, PatternProject } from '../types/pattern';
import { cropImageBufferToPngBytes, isCropActive } from './thumbnail';
import { renderPdfPageToPngBuffer } from './pdfRender';

export type PdfPageSizeOption = 'auto' | 'letter' | 'a4' | 'legal' | 'tabloid';
export type PdfMarginWidthOption = 'narrow' | 'standard' | 'wide';

export interface PdfExportOptions {
  pageSize: PdfPageSizeOption;
  marginWidth: PdfMarginWidthOption;
}

export const DEFAULT_PDF_EXPORT_OPTIONS: PdfExportOptions = {
  pageSize: 'auto',
  marginWidth: 'standard',
};

const PAGE_DIMENSIONS_PT: Record<Exclude<PdfPageSizeOption, 'auto'>, [number, number]> = {
  letter: [612, 792],
  a4: [595.28, 841.89],
  legal: [612, 1008],
  tabloid: [792, 1224],
};

const MARGIN_WIDTH_PT: Record<PdfMarginWidthOption, number> = {
  narrow: 170,
  standard: 232,
  wide: 296,
};

const MARGIN_PAD_TOP = 28;
const MARGIN_PAD_BOTTOM = 24;

export interface FirstPagePreviewLayout {
  sheetWidthPt: number;
  sheetHeightPt: number;
  contentWidthPt: number;
  contentHeightPt: number;
  marginWidthPt: number;
  imgXPt: number;
  imgYFromTopPt: number;
  imgWidthPt: number;
  imgHeightPt: number;
  mappedNotes: Array<{
    id: string;
    yPercent: number;
    text: string;
    rowNumber?: number | null;
    stitchNumber?: number | null;
  }>;
}

export function computeFirstPagePreviewLayout(params: {
  sourceType: 'pdf' | 'image';
  imgWidthPx: number;
  imgHeightPx: number;
  hasActiveCrop: boolean;
  pdfBaseWidthPt?: number;
  pdfBaseHeightPt?: number;
  page1Notes: PatternNote[];
  options: PdfExportOptions;
}): FirstPagePreviewLayout {
  const {
    sourceType,
    imgWidthPx,
    imgHeightPx,
    hasActiveCrop,
    pdfBaseWidthPt,
    pdfBaseHeightPt,
    page1Notes,
    options,
  } = params;

  const safeImgW = Math.max(1, imgWidthPx);
  const safeImgH = Math.max(1, imgHeightPx);
  const marginWidthPt = MARGIN_WIDTH_PT[options.marginWidth] ?? MARGIN_WIDTH_PT.standard;
  const fixedSheetSize =
    options.pageSize !== 'auto' ? PAGE_DIMENSIONS_PT[options.pageSize] : undefined;

  if (fixedSheetSize) {
    const [sheetWidthPt, sheetHeightPt] = fixedSheetSize;
    const contentWidthPt = Math.max(160, sheetWidthPt - marginWidthPt);
    const contentHeightPt = sheetHeightPt;
    const pad = sourceType === 'pdf' ? (hasActiveCrop ? 18 : 16) : 20;
    const maxImgW = Math.max(80, contentWidthPt - pad * 2);
    const maxImgH = Math.max(120, contentHeightPt - pad * 2);
    const fitScale = Math.min(maxImgW / safeImgW, maxImgH / safeImgH);
    const imgWidthPt = safeImgW * fitScale;
    const imgHeightPt = safeImgH * fitScale;
    const imgXPt = (contentWidthPt - imgWidthPt) / 2;
    const imgYFromTopPt = pad;

    const mappedNotes = page1Notes.map((n) => {
      const noteYFromTop = pad + (n.yPercent / 100) * imgHeightPt;
      return {
        id: n.id,
        yPercent: Math.max(2, Math.min(98, (noteYFromTop / contentHeightPt) * 100)),
        text: n.text,
        rowNumber: n.rowNumber,
        stitchNumber: n.stitchNumber,
      };
    });

    return {
      sheetWidthPt,
      sheetHeightPt,
      contentWidthPt,
      contentHeightPt,
      marginWidthPt,
      imgXPt,
      imgYFromTopPt,
      imgWidthPt,
      imgHeightPt,
      mappedNotes,
    };
  }

  if (sourceType === 'pdf') {
    const baseW = Math.max(1, pdfBaseWidthPt || safeImgW);
    const baseH = Math.max(1, pdfBaseHeightPt || safeImgH);
    const contentWidthPt = hasActiveCrop ? Math.max(400, baseW) : baseW;
    const contentHeightPt = hasActiveCrop
      ? Math.max(200, contentWidthPt * (safeImgH / safeImgW))
      : baseH;

    return {
      sheetWidthPt: contentWidthPt + marginWidthPt,
      sheetHeightPt: contentHeightPt,
      contentWidthPt,
      contentHeightPt,
      marginWidthPt,
      imgXPt: 0,
      imgYFromTopPt: 0,
      imgWidthPt: contentWidthPt,
      imgHeightPt: contentHeightPt,
      mappedNotes: page1Notes.map((n) => ({
        id: n.id,
        yPercent: n.yPercent,
        text: n.text,
        rowNumber: n.rowNumber,
        stitchNumber: n.stitchNumber,
      })),
    };
  }

  const targetImgWidth = 560;
  const pad = 28;
  const scale = targetImgWidth / safeImgW;
  const imgWidthPt = targetImgWidth;
  const imgHeightPt = safeImgH * scale;
  const contentWidthPt = targetImgWidth + pad * 2;
  const contentHeightPt = Math.max(760, imgHeightPt + pad * 2);

  const mappedNotes = page1Notes.map((n) => {
    const noteYFromTopOnPage = pad + (n.yPercent / 100) * imgHeightPt;
    return {
      id: n.id,
      yPercent: Math.max(2, Math.min(98, (noteYFromTopOnPage / contentHeightPt) * 100)),
      text: n.text,
      rowNumber: n.rowNumber,
      stitchNumber: n.stitchNumber,
    };
  });

  return {
    sheetWidthPt: contentWidthPt + marginWidthPt,
    sheetHeightPt: contentHeightPt,
    contentWidthPt,
    contentHeightPt,
    marginWidthPt,
    imgXPt: pad,
    imgYFromTopPt: pad,
    imgWidthPt,
    imgHeightPt,
    mappedNotes,
  };
}

/**
 * Standard Helvetica uses WinAnsi encoding; normalize common typography and strip unsupported glyphs
 * so pdf-lib never throws during export.
 */
function sanitizeWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, '--')
    .replace(/\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2191/g, '^')
    .replace(/\u2193/g, 'v')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '·')
    .replace(/[^\x0A\x20-\x7E\xA0-\xFF]/g, '');
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const sanitized = sanitizeWinAnsi(text);
  const paragraphs = sanitized.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
        }
        // Handle single very long word
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          currentLine = chunk;
        } else {
          currentLine = word;
        }
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines.length > 0 ? lines : [''];
}

function parseHexColorToRgb(hex: string) {
  const match = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex.trim());
  if (!match) {
    return rgb(0.93, 0.27, 0.27);
  }
  return rgb(
    parseInt(match[1], 16) / 255,
    parseInt(match[2], 16) / 255,
    parseInt(match[3], 16) / 255
  );
}

function drawStrokesOnPdfArea(
  page: PDFPage,
  areaX: number,
  areaY: number,
  areaWidth: number,
  areaHeight: number,
  strokes: DrawingStroke[]
): void {
  if (!strokes || strokes.length === 0) return;

  for (const stroke of strokes) {
    if (!stroke.points || stroke.points.length === 0) continue;
    const color = parseHexColorToRgb(stroke.color);
    const thickness = Math.max(0.8, (stroke.widthPercent / 100) * areaWidth);

    if (stroke.points.length === 1) {
      const pt = stroke.points[0];
      page.drawCircle({
        x: areaX + (pt.x / 100) * areaWidth,
        y: areaY + (1 - pt.y / 100) * areaHeight,
        size: thickness / 2,
        color,
      });
      continue;
    }

    for (let i = 0; i < stroke.points.length - 1; i++) {
      const a = stroke.points[i];
      const b = stroke.points[i + 1];
      const ax = areaX + (a.x / 100) * areaWidth;
      const ay = areaY + (1 - a.y / 100) * areaHeight;
      const bx = areaX + (b.x / 100) * areaWidth;
      const by = areaY + (1 - b.y / 100) * areaHeight;
      page.drawLine({
        start: { x: ax, y: ay },
        end: { x: bx, y: by },
        thickness,
        color,
      });
      page.drawCircle({
        x: ax,
        y: ay,
        size: thickness / 2,
        color,
      });
    }
    const last = stroke.points[stroke.points.length - 1];
    page.drawCircle({
      x: areaX + (last.x / 100) * areaWidth,
      y: areaY + (1 - last.y / 100) * areaHeight,
      size: thickness / 2,
      color,
    });
  }
}

interface MarginRenderContext {
  pdfDoc: PDFDocument;
  fontRegular: PDFFont;
  fontBold: PDFFont;
  project: PatternProject;
  marginWidth: number;
  contSize?: [number, number];
}

function drawMarginForPage(
  page: PDFPage,
  originX: number,
  originY: number,
  contentWidth: number,
  contentHeight: number,
  pageNumber: number,
  totalPages: number,
  pageNotes: PatternNote[],
  ctx: MarginRenderContext,
  insertAfterIndex?: number
): number {
  const { pdfDoc, fontRegular, fontBold, project, marginWidth, contSize } = ctx;
  const marginPadX = marginWidth <= 185 ? 12 : 16;
  const marginX = originX + contentWidth;
  const pageTopY = originY + contentHeight;

  // Margin background panel
  page.drawRectangle({
    x: marginX,
    y: originY,
    width: marginWidth,
    height: contentHeight,
    color: rgb(0.975, 0.98, 0.985),
  });

  // Vertical divider line
  page.drawLine({
    start: { x: marginX, y: originY },
    end: { x: marginX, y: pageTopY },
    thickness: 1,
    color: rgb(0.82, 0.85, 0.89),
  });

  // Margin Header
  const headerTopY = pageTopY - MARGIN_PAD_TOP;
  page.drawText(sanitizeWinAnsi('PATTERN NOTES'), {
    x: marginX + marginPadX,
    y: headerTopY,
    size: 8.5,
    font: fontBold,
    color: rgb(0.06, 0.36, 0.43),
  });

  const subHeader =
    pageNumber === 1
      ? `${project.name} · Row ${project.counters.rowCount} · St ${project.counters.stitchCount}`
      : `Page ${pageNumber} of ${totalPages}`;
  const subLines = wrapText(subHeader, fontRegular, 8, marginWidth - marginPadX * 2);
  let cursorTopY = headerTopY - 12;
  for (const line of subLines.slice(0, 2)) {
    page.drawText(line, {
      x: marginX + marginPadX,
      y: cursorTopY,
      size: 8,
      font: fontRegular,
      color: rgb(0.39, 0.45, 0.54),
    });
    cursorTopY -= 10;
  }

  page.drawLine({
    start: { x: marginX + marginPadX, y: cursorTopY - 2 },
    end: { x: marginX + marginWidth - marginPadX, y: cursorTopY - 2 },
    thickness: 0.75,
    color: rgb(0.85, 0.88, 0.91),
  });

  const usableTopY = cursorTopY - 14;
  const usableBottomY = originY + MARGIN_PAD_BOTTOM;

  if (pageNotes.length === 0) {
    page.drawText('No notes recorded for this page.', {
      x: marginX + marginPadX,
      y: usableTopY - 8,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.58, 0.63, 0.7),
    });
    return 0;
  }

  const sorted = [...pageNotes].sort((a, b) => a.yPercent - b.yPercent);
  const textMaxW = Math.max(60, marginWidth - marginPadX * 2 - 16);
  const fontSize = 9;
  const lineH = 12;

  let nextAvailableTopY = usableTopY;
  const overflowNotes: Array<{ note: PatternNote; lines: string[]; meta: string }> = [];

  for (const note of sorted) {
    const metaParts: string[] = [];
    if (note.rowNumber !== null && note.rowNumber !== undefined) {
      metaParts.push(`Row ${note.rowNumber}`);
    }
    if (note.stitchNumber !== null && note.stitchNumber !== undefined) {
      metaParts.push(`St ${note.stitchNumber}`);
    }
    metaParts.push(`${Math.round(note.yPercent)}%`);
    const meta = sanitizeWinAnsi(metaParts.join(' · '));

    const lines = wrapText(note.text, fontRegular, fontSize, textMaxW);
    const cardH = 14 + lines.length * lineH + 14;

    // Desired top position aligned with anchor point on pattern
    const anchorY = originY + contentHeight * (1 - note.yPercent / 100);
    let cardTopY = Math.min(nextAvailableTopY, anchorY + 10);
    cardTopY = Math.min(cardTopY, usableTopY);

    if (cardTopY - cardH < usableBottomY) {
      overflowNotes.push({ note, lines, meta });
      continue;
    }

    const cardX = marginX + marginPadX;
    const cardW = marginWidth - marginPadX * 2;
    const cardBottomY = cardTopY - cardH;

    // Connector tick from divider at anchorY (clamped into card span if close)
    const tickY = Math.max(usableBottomY, Math.min(usableTopY, anchorY));
    page.drawCircle({
      x: marginX,
      y: tickY,
      size: 2.5,
      color: rgb(0.85, 0.47, 0.02),
    });
    page.drawLine({
      start: { x: marginX, y: tickY },
      end: { x: cardX, y: cardTopY - 11 },
      thickness: 0.75,
      color: rgb(0.85, 0.47, 0.02),
    });

    // Note card background & border
    page.drawRectangle({
      x: cardX,
      y: cardBottomY,
      width: cardW,
      height: cardH,
      color: rgb(1, 1, 1),
      borderColor: rgb(0.84, 0.87, 0.91),
      borderWidth: 0.75,
    });

    // Meta row
    page.drawText(meta, {
      x: cardX + 8,
      y: cardTopY - 12,
      size: 7.5,
      font: fontBold,
      color: rgb(0.06, 0.36, 0.43),
    });

    // Note body lines
    let lineY = cardTopY - 25;
    for (const line of lines) {
      page.drawText(line, {
        x: cardX + 8,
        y: lineY,
        size: fontSize,
        font: fontRegular,
        color: rgb(0.12, 0.16, 0.22),
      });
      lineY -= lineH;
    }

    nextAvailableTopY = cardBottomY - 8;
  }

  // Render overflow notes on continuation page(s) so zero data is ever lost
  let addedPages = 0;
  if (overflowNotes.length > 0) {
    const contW = contSize ? contSize[0] : Math.max(595, contentWidth + marginWidth);
    const contH = contSize ? contSize[1] : Math.max(792, contentHeight);
    let contPage =
      insertAfterIndex !== undefined
        ? pdfDoc.insertPage(insertAfterIndex + 1 + addedPages, [contW, contH])
        : pdfDoc.addPage([contW, contH]);
    addedPages++;

    let yCursor = contH - 48;
    contPage.drawText(sanitizeWinAnsi(`${project.name} -- Additional Notes (Page ${pageNumber})`), {
      x: 42,
      y: yCursor,
      size: 13,
      font: fontBold,
      color: rgb(0.06, 0.36, 0.43),
    });
    yCursor -= 24;

    const fullTextW = contW - 108;
    for (const item of overflowNotes) {
      const wrapped = wrapText(item.note.text, fontRegular, 10, fullTextW);
      const boxH = 22 + wrapped.length * 14 + 10;
      if (yCursor - boxH < 42) {
        contPage =
          insertAfterIndex !== undefined
            ? pdfDoc.insertPage(insertAfterIndex + 1 + addedPages, [contW, contH])
            : pdfDoc.addPage([contW, contH]);
        addedPages++;
        yCursor = contH - 48;
      }

      contPage.drawRectangle({
        x: 42,
        y: yCursor - boxH,
        width: contW - 84,
        height: boxH,
        color: rgb(0.98, 0.99, 1),
        borderColor: rgb(0.84, 0.87, 0.91),
        borderWidth: 0.75,
      });

      contPage.drawText(item.meta, {
        x: 54,
        y: yCursor - 16,
        size: 8.5,
        font: fontBold,
        color: rgb(0.06, 0.36, 0.43),
      });

      let ty = yCursor - 32;
      for (const l of wrapped) {
        contPage.drawText(l, {
          x: 54,
          y: ty,
          size: 10,
          font: fontRegular,
          color: rgb(0.12, 0.16, 0.22),
        });
        ty -= 14;
      }

      yCursor -= boxH + 10;
    }
  }

  return addedPages;
}

export async function exportAnnotatedPdf(
  project: PatternProject,
  customFileName?: string,
  options?: Partial<PdfExportOptions>
): Promise<string> {
  const pageSizeOption: PdfPageSizeOption = options?.pageSize ?? DEFAULT_PDF_EXPORT_OPTIONS.pageSize;
  const marginWidthOption: PdfMarginWidthOption =
    options?.marginWidth ?? DEFAULT_PDF_EXPORT_OPTIONS.marginWidth;
  const marginWidthPt = MARGIN_WIDTH_PT[marginWidthOption] ?? MARGIN_WIDTH_PT.standard;
  const fixedSheetSize =
    pageSizeOption !== 'auto' ? PAGE_DIMENSIONS_PT[pageSizeOption] : undefined;

  let pdfDoc: PDFDocument;

  if (project.sourceType === 'pdf') {
    const srcDoc = await PDFDocument.load(project.fileData.slice(0), { ignoreEncryption: true });
    pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const srcPages = srcDoc.getPages();
    const totalOrigPages = srcPages.length;
    const ctx: MarginRenderContext = {
      pdfDoc,
      fontRegular,
      fontBold,
      project,
      marginWidth: marginWidthPt,
      contSize: fixedSheetSize,
    };

    // Copy original pages first, embed rotated pages upright, or rasterize cropped/straightened pages
    const allDrawings = project.cursor.drawings || [];
    for (let i = 0; i < totalOrigPages; i++) {
      const srcPage = srcPages[i];
      const pageNumber = i + 1;
      const pageNotes = project.notes.filter((n) => n.pageNumber === pageNumber);
      const pageDrawings = allDrawings.filter((d) => d.pageNumber === pageNumber);
      const pageCrop = project.cursor.pageCrops?.[String(pageNumber)];
      const rotation = ((srcPage.getRotation().angle % 360) + 360) % 360;

      if (isCropActive(pageCrop) && pageCrop) {
        const rendered = await renderPdfPageToPngBuffer(project.fileData, pageNumber, 1800, 3200);
        const { bytes, width: imgW, height: imgH } = await cropImageBufferToPngBytes(
          rendered.buffer,
          rendered.mimeType,
          pageCrop
        );
        const embeddedImg = await pdfDoc.embedPng(bytes);

        if (fixedSheetSize) {
          const [sheetW, sheetH] = fixedSheetSize;
          const contentWidth = Math.max(160, sheetW - marginWidthPt);
          const contentHeight = sheetH;
          const pad = 18;
          const maxImgW = Math.max(80, contentWidth - pad * 2);
          const maxImgH = Math.max(120, contentHeight - pad * 2);
          const fitScale = Math.min(maxImgW / Math.max(1, imgW), maxImgH / Math.max(1, imgH));
          const drawW = imgW * fitScale;
          const drawH = imgH * fitScale;
          const drawX = (contentWidth - drawW) / 2;
          const drawY = contentHeight - pad - drawH;

          const outPage = pdfDoc.addPage([sheetW, sheetH]);
          outPage.drawRectangle({
            x: 0,
            y: 0,
            width: contentWidth,
            height: contentHeight,
            color: rgb(1, 1, 1),
          });
          outPage.drawImage(embeddedImg, {
            x: drawX,
            y: drawY,
            width: drawW,
            height: drawH,
          });
          drawStrokesOnPdfArea(outPage, drawX, drawY, drawW, drawH, pageDrawings);

          const mappedNotes = pageNotes.map((n) => {
            const noteYFromTop = pad + (n.yPercent / 100) * drawH;
            return {
              ...n,
              yPercent: Math.max(2, Math.min(98, (noteYFromTop / contentHeight) * 100)),
            };
          });
          drawMarginForPage(
            outPage,
            0,
            0,
            contentWidth,
            contentHeight,
            pageNumber,
            totalOrigPages,
            mappedNotes,
            ctx
          );
          continue;
        }

        const srcMb = srcPage.getMediaBox();
        const srcCb = srcPage.getCropBox();
        const rawW = srcCb ? srcCb.width : srcMb.width;
        const rawH = srcCb ? srcCb.height : srcMb.height;
        const baseVisualW = rotation === 90 || rotation === 270 ? rawH : rawW;
        const contentWidth = Math.max(400, baseVisualW);
        const contentHeight = Math.max(200, contentWidth * (imgH / Math.max(1, imgW)));

        const outPage = pdfDoc.addPage([contentWidth + marginWidthPt, contentHeight]);
        outPage.drawRectangle({
          x: 0,
          y: 0,
          width: contentWidth,
          height: contentHeight,
          color: rgb(1, 1, 1),
        });
        outPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: contentWidth,
          height: contentHeight,
        });

        drawStrokesOnPdfArea(outPage, 0, 0, contentWidth, contentHeight, pageDrawings);
        drawMarginForPage(outPage, 0, 0, contentWidth, contentHeight, pageNumber, totalOrigPages, pageNotes, ctx);
        continue;
      }

      if (fixedSheetSize) {
        const [sheetW, sheetH] = fixedSheetSize;
        const contentWidth = Math.max(160, sheetW - marginWidthPt);
        const contentHeight = sheetH;
        const pad = 16;

        const embedded = await pdfDoc.embedPage(srcPage);
        const { width: rawW, height: rawH } = embedded;
        const visualW = rotation === 90 || rotation === 270 ? rawH : rawW;
        const visualH = rotation === 90 || rotation === 270 ? rawW : rawH;
        const fitScale = Math.min(
          Math.max(80, contentWidth - pad * 2) / Math.max(1, visualW),
          Math.max(120, contentHeight - pad * 2) / Math.max(1, visualH)
        );
        const drawW = visualW * fitScale;
        const drawH = visualH * fitScale;
        const drawX = (contentWidth - drawW) / 2;
        const drawY = contentHeight - pad - drawH;

        const outPage = pdfDoc.addPage([sheetW, sheetH]);
        outPage.drawRectangle({
          x: 0,
          y: 0,
          width: contentWidth,
          height: contentHeight,
          color: rgb(1, 1, 1),
        });

        if (rotation === 90) {
          outPage.drawPage(embedded, {
            x: drawX + drawW,
            y: drawY,
            xScale: fitScale,
            yScale: fitScale,
            rotate: degrees(90),
          });
        } else if (rotation === 180) {
          outPage.drawPage(embedded, {
            x: drawX + drawW,
            y: drawY + drawH,
            xScale: fitScale,
            yScale: fitScale,
            rotate: degrees(180),
          });
        } else if (rotation === 270) {
          outPage.drawPage(embedded, {
            x: drawX,
            y: drawY + drawH,
            xScale: fitScale,
            yScale: fitScale,
            rotate: degrees(270),
          });
        } else {
          outPage.drawPage(embedded, {
            x: drawX,
            y: drawY,
            xScale: fitScale,
            yScale: fitScale,
          });
        }

        drawStrokesOnPdfArea(outPage, drawX, drawY, drawW, drawH, pageDrawings);
        const mappedNotes = pageNotes.map((n) => {
          const noteYFromTop = pad + (n.yPercent / 100) * drawH;
          return {
            ...n,
            yPercent: Math.max(2, Math.min(98, (noteYFromTop / contentHeight) * 100)),
          };
        });
        drawMarginForPage(
          outPage,
          0,
          0,
          contentWidth,
          contentHeight,
          pageNumber,
          totalOrigPages,
          mappedNotes,
          ctx
        );
        continue;
      }

      if (rotation === 0) {
        const [copied] = await pdfDoc.copyPages(srcDoc, [i]);
        pdfDoc.addPage(copied);
        const mb = copied.getMediaBox();
        const cb = copied.getCropBox();
        const activeX = cb ? cb.x : mb.x;
        const activeY = cb ? cb.y : mb.y;
        const activeW = cb ? cb.width : mb.width;
        const activeH = cb ? cb.height : mb.height;

        copied.setMediaBox(activeX, activeY, activeW + marginWidthPt, activeH);
        copied.setCropBox(activeX, activeY, activeW + marginWidthPt, activeH);

        drawStrokesOnPdfArea(copied, activeX, activeY, activeW, activeH, pageDrawings);
        drawMarginForPage(copied, activeX, activeY, activeW, activeH, pageNumber, totalOrigPages, pageNotes, ctx);
      } else {
        // Embed rotated page onto upright page so margin stays cleanly on the right
        const embedded = await pdfDoc.embedPage(srcPage);
        const { width: rawW, height: rawH } = embedded;
        const visualW = rotation === 90 || rotation === 270 ? rawH : rawW;
        const visualH = rotation === 90 || rotation === 270 ? rawW : rawH;

        const outPage = pdfDoc.addPage([visualW + marginWidthPt, visualH]);
        if (rotation === 90) {
          outPage.drawPage(embedded, { x: visualW, y: 0, rotate: degrees(90) });
        } else if (rotation === 180) {
          outPage.drawPage(embedded, { x: visualW, y: visualH, rotate: degrees(180) });
        } else if (rotation === 270) {
          outPage.drawPage(embedded, { x: 0, y: visualH, rotate: degrees(270) });
        } else {
          outPage.drawPage(embedded, { x: 0, y: 0 });
        }

        drawStrokesOnPdfArea(outPage, 0, 0, visualW, visualH, pageDrawings);
        drawMarginForPage(outPage, 0, 0, visualW, visualH, pageNumber, totalOrigPages, pageNotes, ctx);
      }
    }
  } else {
    pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const ctx: MarginRenderContext = {
      pdfDoc,
      fontRegular,
      fontBold,
      project,
      marginWidth: marginWidthPt,
      contSize: fixedSheetSize,
    };

    const { bytes, width: imgW, height: imgH } = await cropImageBufferToPngBytes(
      project.fileData.slice(0),
      project.mimeType,
      project.cursor.imageCrop
    );
    const embeddedImg = await pdfDoc.embedPng(bytes);

    let contentWidth: number;
    let contentHeight: number;
    let imgX: number;
    let imgY: number;
    let drawW: number;
    let drawH: number;
    let pad: number;

    if (fixedSheetSize) {
      const [sheetW, sheetH] = fixedSheetSize;
      contentWidth = Math.max(160, sheetW - marginWidthPt);
      contentHeight = sheetH;
      pad = 20;
      const maxImgW = Math.max(80, contentWidth - pad * 2);
      const maxImgH = Math.max(120, contentHeight - pad * 2);
      const scale = Math.min(maxImgW / Math.max(1, imgW), maxImgH / Math.max(1, imgH));
      drawW = imgW * scale;
      drawH = imgH * scale;
      imgX = (contentWidth - drawW) / 2;
      imgY = contentHeight - pad - drawH;
    } else {
      const targetImgWidth = 560;
      pad = 28;
      const scale = targetImgWidth / Math.max(1, imgW);
      drawW = targetImgWidth;
      drawH = imgH * scale;
      contentWidth = targetImgWidth + pad * 2;
      contentHeight = Math.max(760, drawH + pad * 2);
      imgX = pad;
      imgY = contentHeight - pad - drawH;
    }

    const page = pdfDoc.addPage([contentWidth + marginWidthPt, contentHeight]);
    // White sheet background for pattern area
    page.drawRectangle({
      x: 0,
      y: 0,
      width: contentWidth,
      height: contentHeight,
      color: rgb(1, 1, 1),
    });

    // Draw pattern image anchored from top padding
    page.drawImage(embeddedImg, {
      x: imgX,
      y: imgY,
      width: drawW,
      height: drawH,
    });

    const imageDrawings = (project.cursor.drawings || []).filter((d) => d.pageNumber === 1);
    drawStrokesOnPdfArea(page, imgX, imgY, drawW, drawH, imageDrawings);

    // Map note yPercent relative to image bounds on the page
    const mappedNotes = project.notes.map((n) => {
      const noteYFromTopOnImg = (n.yPercent / 100) * drawH;
      const noteYFromTopOnPage = pad + noteYFromTopOnImg;
      return {
        ...n,
        yPercent: Math.max(2, Math.min(98, (noteYFromTopOnPage / contentHeight) * 100)),
      };
    });

    drawMarginForPage(page, 0, 0, contentWidth, contentHeight, 1, 1, mappedNotes, ctx);
  }

  const outBytes = await pdfDoc.save();
  const blob = new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  const fallbackBase =
    (project.name.replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'knitting-pattern') +
    '-annotated';
  const requestedBase = (customFileName || '')
    .trim()
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const finalFileName = `${requestedBase || fallbackBase}.pdf`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = finalFileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return finalFileName;
}
