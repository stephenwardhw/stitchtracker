import { PDFDocument, PDFPage, StandardFonts, rgb, PDFFont, degrees } from 'pdf-lib';
import { PatternNote, PatternProject } from '../types/pattern';

const MARGIN_WIDTH = 232;
const MARGIN_PAD_X = 16;
const MARGIN_PAD_TOP = 28;
const MARGIN_PAD_BOTTOM = 24;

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

async function imageBufferToPngBytes(buffer: ArrayBuffer, mimeType: string): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const blob = new Blob([buffer], { type: mimeType || 'image/png' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode pattern image for PDF export.'));
      el.src = url;
    });

    const width = img.naturalWidth || img.width || 1000;
    const height = img.naturalHeight || img.height || 1000;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode image as PNG'))), 'image/png');
    });
    const pngBuf = await pngBlob.arrayBuffer();
    return { bytes: new Uint8Array(pngBuf), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface MarginRenderContext {
  pdfDoc: PDFDocument;
  fontRegular: PDFFont;
  fontBold: PDFFont;
  project: PatternProject;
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
  const { pdfDoc, fontRegular, fontBold, project } = ctx;
  const marginX = originX + contentWidth;
  const pageTopY = originY + contentHeight;

  // Margin background panel
  page.drawRectangle({
    x: marginX,
    y: originY,
    width: MARGIN_WIDTH,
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
    x: marginX + MARGIN_PAD_X,
    y: headerTopY,
    size: 8.5,
    font: fontBold,
    color: rgb(0.06, 0.36, 0.43),
  });

  const subHeader =
    pageNumber === 1
      ? `${project.name} · Row ${project.counters.rowCount} · St ${project.counters.stitchCount}`
      : `Page ${pageNumber} of ${totalPages}`;
  const subLines = wrapText(subHeader, fontRegular, 8, MARGIN_WIDTH - MARGIN_PAD_X * 2);
  let cursorTopY = headerTopY - 12;
  for (const line of subLines.slice(0, 2)) {
    page.drawText(line, {
      x: marginX + MARGIN_PAD_X,
      y: cursorTopY,
      size: 8,
      font: fontRegular,
      color: rgb(0.39, 0.45, 0.54),
    });
    cursorTopY -= 10;
  }

  page.drawLine({
    start: { x: marginX + MARGIN_PAD_X, y: cursorTopY - 2 },
    end: { x: marginX + MARGIN_WIDTH - MARGIN_PAD_X, y: cursorTopY - 2 },
    thickness: 0.75,
    color: rgb(0.85, 0.88, 0.91),
  });

  const usableTopY = cursorTopY - 14;
  const usableBottomY = originY + MARGIN_PAD_BOTTOM;

  if (pageNotes.length === 0) {
    page.drawText('No notes recorded for this page.', {
      x: marginX + MARGIN_PAD_X,
      y: usableTopY - 8,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.58, 0.63, 0.7),
    });
    return 0;
  }

  const sorted = [...pageNotes].sort((a, b) => a.yPercent - b.yPercent);
  const textMaxW = MARGIN_WIDTH - MARGIN_PAD_X * 2 - 16;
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

    const cardX = marginX + MARGIN_PAD_X;
    const cardW = MARGIN_WIDTH - MARGIN_PAD_X * 2;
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
    const contW = Math.max(595, contentWidth + MARGIN_WIDTH);
    const contH = Math.max(792, contentHeight);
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
  panelBinaries?: Record<string, ArrayBuffer>
): Promise<string> {
  let pdfDoc: PDFDocument;

  if (project.sourceType === 'composite') {
    pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const ctx: MarginRenderContext = { pdfDoc, fontRegular, fontBold, project };

    const panels = project.counters.panels || [];
    const pad = 24;
    let maxRight = 960;
    let maxBottom = 640;

    type DrawnPanel =
      | { kind: 'image'; x: number; yTop: number; w: number; h: number; png: Awaited<ReturnType<typeof pdfDoc.embedPng>> }
      | { kind: 'pdf'; x: number; yTop: number; w: number; h: number; embedded: Awaited<ReturnType<typeof pdfDoc.embedPage>> };

    const drawn: DrawnPanel[] = [];
    for (const panel of panels) {
      const bin = panelBinaries?.[panel.patternId];
      if (!bin || bin.byteLength === 0) continue;
      if (panel.sourceType === 'image') {
        const { bytes, width: imgW, height: imgH } = await imageBufferToPngBytes(
          bin.slice(0),
          panel.mimeType
        );
        const png = await pdfDoc.embedPng(bytes);
        const h = (panel.width / imgW) * imgH;
        drawn.push({ kind: 'image', x: panel.x, yTop: panel.y, w: panel.width, h, png });
        maxRight = Math.max(maxRight, panel.x + panel.width + pad);
        maxBottom = Math.max(maxBottom, panel.y + h + pad);
      } else {
        const srcDoc = await PDFDocument.load(bin.slice(0), { ignoreEncryption: true });
        const pages = srcDoc.getPages();
        const pageIdx = Math.max(0, Math.min(pages.length - 1, (panel.pageNumber || 1) - 1));
        const embedded = await pdfDoc.embedPage(pages[pageIdx]);
        const h = (panel.width / embedded.width) * embedded.height;
        drawn.push({ kind: 'pdf', x: panel.x, yTop: panel.y, w: panel.width, h, embedded });
        maxRight = Math.max(maxRight, panel.x + panel.width + pad);
        maxBottom = Math.max(maxBottom, panel.y + h + pad);
      }
    }

    const contentWidth = Math.max(600, maxRight);
    const contentHeight = Math.max(700, maxBottom);
    const page = pdfDoc.addPage([contentWidth + MARGIN_WIDTH, contentHeight]);
    page.drawRectangle({
      x: 0,
      y: 0,
      width: contentWidth,
      height: contentHeight,
      color: rgb(1, 1, 1),
    });

    for (const item of drawn) {
      const pdfY = contentHeight - item.yTop - item.h;
      if (item.kind === 'image') {
        page.drawImage(item.png, { x: item.x, y: pdfY, width: item.w, height: item.h });
      } else {
        page.drawPage(item.embedded, { x: item.x, y: pdfY, width: item.w, height: item.h });
      }
    }

    drawMarginForPage(page, 0, 0, contentWidth, contentHeight, 1, 1, project.notes, ctx);
  } else if (project.sourceType === 'pdf') {
    const srcDoc = await PDFDocument.load(project.fileData.slice(0), { ignoreEncryption: true });
    pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const srcPages = srcDoc.getPages();
    const totalOrigPages = srcPages.length;
    const ctx: MarginRenderContext = { pdfDoc, fontRegular, fontBold, project };

    // Copy original pages first, or embed rotated pages upright
    for (let i = 0; i < totalOrigPages; i++) {
      const srcPage = srcPages[i];
      const rotation = ((srcPage.getRotation().angle % 360) + 360) % 360;
      const pageNotes = project.notes.filter((n) => n.pageNumber === i + 1);

      if (rotation === 0) {
        const [copied] = await pdfDoc.copyPages(srcDoc, [i]);
        pdfDoc.addPage(copied);
        const mb = copied.getMediaBox();
        const cb = copied.getCropBox();
        const activeX = cb ? cb.x : mb.x;
        const activeY = cb ? cb.y : mb.y;
        const activeW = cb ? cb.width : mb.width;
        const activeH = cb ? cb.height : mb.height;

        copied.setMediaBox(activeX, activeY, activeW + MARGIN_WIDTH, activeH);
        copied.setCropBox(activeX, activeY, activeW + MARGIN_WIDTH, activeH);

        drawMarginForPage(copied, activeX, activeY, activeW, activeH, i + 1, totalOrigPages, pageNotes, ctx);
      } else {
        // Embed rotated page onto upright page so margin stays cleanly on the right
        const embedded = await pdfDoc.embedPage(srcPage);
        const { width: rawW, height: rawH } = embedded;
        const visualW = rotation === 90 || rotation === 270 ? rawH : rawW;
        const visualH = rotation === 90 || rotation === 270 ? rawW : rawH;

        const outPage = pdfDoc.addPage([visualW + MARGIN_WIDTH, visualH]);
        if (rotation === 90) {
          outPage.drawPage(embedded, { x: visualW, y: 0, rotate: degrees(90) });
        } else if (rotation === 180) {
          outPage.drawPage(embedded, { x: visualW, y: visualH, rotate: degrees(180) });
        } else if (rotation === 270) {
          outPage.drawPage(embedded, { x: 0, y: visualH, rotate: degrees(270) });
        } else {
          outPage.drawPage(embedded, { x: 0, y: 0 });
        }

        drawMarginForPage(outPage, 0, 0, visualW, visualH, i + 1, totalOrigPages, pageNotes, ctx);
      }
    }
  } else {
    pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const ctx: MarginRenderContext = { pdfDoc, fontRegular, fontBold, project };

    const { bytes, width: imgW, height: imgH } = await imageBufferToPngBytes(
      project.fileData.slice(0),
      project.mimeType
    );
    const embeddedImg = await pdfDoc.embedPng(bytes);

    const targetImgWidth = 560;
    const pad = 28;
    const scale = targetImgWidth / imgW;
    const scaledH = imgH * scale;

    const contentWidth = targetImgWidth + pad * 2;
    const contentHeight = Math.max(760, scaledH + pad * 2);

    const page = pdfDoc.addPage([contentWidth + MARGIN_WIDTH, contentHeight]);
    // White sheet background for pattern area
    page.drawRectangle({
      x: 0,
      y: 0,
      width: contentWidth,
      height: contentHeight,
      color: rgb(1, 1, 1),
    });

    // Draw pattern image anchored from top-left padding
    const imgY = contentHeight - pad - scaledH;
    page.drawImage(embeddedImg, {
      x: pad,
      y: imgY,
      width: targetImgWidth,
      height: scaledH,
    });

    // Map note yPercent relative to image bounds on the page
    const mappedNotes = project.notes.map((n) => {
      const noteYFromTopOnImg = (n.yPercent / 100) * scaledH;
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
