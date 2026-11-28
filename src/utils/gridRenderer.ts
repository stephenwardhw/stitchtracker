import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface GridStamp {
  id: string;
  name: string;
  dataUrl: string;
  isBuiltin?: boolean;
}

export interface GridPatternDraft {
  title: string;
  rows: number;
  cols: number;
  cells: Record<string, string>; // key: `${row},${col}` (0-indexed from top-left)
  stampsById: Map<string, GridStamp>;
  showNumbers: boolean;
}

export interface RenderedGridPng {
  buffer: ArrayBuffer;
  width: number;
  height: number;
  stepXPercent: number;
  stepYPercent: number;
  startXPercent: number;
  startYPercent: number;
}

function svgToDataUrl(svgBody: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">${svgBody}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const BUILTIN_STITCH_STAMPS: GridStamp[] = [
  {
    id: 'builtin-knit',
    name: 'Knit (K)',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect width="64" height="64" fill="#FFFFFF"/><line x1="32" y1="14" x2="32" y2="50" stroke="#0F172A" stroke-width="5" stroke-linecap="round"/>'
    ),
  },
  {
    id: 'builtin-purl',
    name: 'Purl (P)',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect width="64" height="64" fill="#F8FAFC"/><circle cx="32" cy="32" r="8" fill="#0F172A"/>'
    ),
  },
  {
    id: 'builtin-yo',
    name: 'Yarn Over (YO)',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect width="64" height="64" fill="#FFFFFF"/><circle cx="32" cy="32" r="14" fill="none" stroke="#0F5C6E" stroke-width="5"/>'
    ),
  },
  {
    id: 'builtin-k2tog',
    name: 'K2tog (Right)',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect width="64" height="64" fill="#FFFFFF"/><line x1="16" y1="48" x2="48" y2="16" stroke="#0F172A" stroke-width="5" stroke-linecap="round"/>'
    ),
  },
  {
    id: 'builtin-ssk',
    name: 'SSK (Left)',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect width="64" height="64" fill="#FFFFFF"/><line x1="16" y1="16" x2="48" y2="48" stroke="#0F172A" stroke-width="5" stroke-linecap="round"/>'
    ),
  },
  {
    id: 'builtin-cable-r',
    name: 'Cable Right',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect width="64" height="64" fill="#FEF3C7"/><path d="M16 46 L48 18 M16 18 L27 28 M37 36 L48 46" stroke="#92400E" stroke-width="4.5" stroke-linecap="round"/>'
    ),
  },
  {
    id: 'builtin-cable-l',
    name: 'Cable Left',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect width="64" height="64" fill="#E0F2FE"/><path d="M16 18 L48 46 M48 18 L37 28 M27 36 L16 46" stroke="#075985" stroke-width="4.5" stroke-linecap="round"/>'
    ),
  },
  {
    id: 'builtin-color-teal',
    name: 'Color: Teal',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect x="4" y="4" width="56" height="56" rx="6" fill="#0F5C6E"/>'
    ),
  },
  {
    id: 'builtin-color-amber',
    name: 'Color: Amber',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect x="4" y="4" width="56" height="56" rx="6" fill="#D97706"/>'
    ),
  },
  {
    id: 'builtin-nostitch',
    name: 'No Stitch',
    isBuiltin: true,
    dataUrl: svgToDataUrl(
      '<rect width="64" height="64" fill="#334155"/><path d="M18 18 L46 46 M46 18 L18 46" stroke="#94A3B8" stroke-width="4" stroke-linecap="round"/>'
    ),
  },
];

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function fileToStampDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|svg)$/i.test(file.name)) {
      reject(new Error(`"${file.name}" is not a supported image file.`));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 160;
        const iw = Math.max(1, img.naturalWidth || img.width || maxDim);
        const ih = Math.max(1, img.naturalHeight || img.height || maxDim);
        const scale = Math.min(1, maxDim / Math.max(iw, ih));
        const w = Math.max(16, Math.round(iw * scale));
        const h = Math.max(16, Math.round(ih * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error(`Unable to process "${file.name}".`));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Unable to read "${file.name}".`));
    };
    img.src = objectUrl;
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode stamp image.'));
    img.src = src;
  });
}

async function stampDataUrlToPngBytes(dataUrl: string, sizePx = 96): Promise<Uint8Array> {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = sizePx;
  canvas.height = sizePx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.clearRect(0, 0, sizePx, sizePx);
  const iw = img.naturalWidth || sizePx;
  const ih = img.naturalHeight || sizePx;
  const scale = Math.min(sizePx / iw, sizePx / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (sizePx - dw) / 2;
  const dy = (sizePx - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode stamp PNG'))), 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

function sanitizeWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, '--')
    .replace(/\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x0A\x20-\x7E\xA0-\xFF]/g, '');
}

function collectUsedStamps(draft: GridPatternDraft): GridStamp[] {
  const seen = new Set<string>();
  const used: GridStamp[] = [];
  for (const stampId of Object.values(draft.cells)) {
    if (seen.has(stampId)) continue;
    const stamp = draft.stampsById.get(stampId);
    if (stamp) {
      seen.add(stampId);
      used.push(stamp);
    }
  }
  return used;
}

export async function renderGridPatternToPng(draft: GridPatternDraft): Promise<RenderedGridPng> {
  const { rows, cols, cells, stampsById, showNumbers } = draft;
  const title = draft.title.trim() || 'Custom Grid Pattern';

  const cellSize = Math.max(28, Math.min(64, Math.floor(1500 / Math.max(cols, rows, 12))));
  const padX = showNumbers ? 88 : 64;
  const headerH = 120;
  const numberMarginBottom = showNumbers ? 44 : 24;
  const usedStamps = collectUsedStamps(draft);
  const legendCols = Math.max(1, Math.min(3, usedStamps.length));
  const legendRows = usedStamps.length > 0 ? Math.ceil(usedStamps.length / legendCols) : 0;
  const legendH = usedStamps.length > 0 ? 54 + legendRows * 42 + 24 : 24;

  const gridW = cols * cellSize;
  const gridH = rows * cellSize;
  const canvasW = Math.max(760, gridW + padX * 2);
  const gridLeft = Math.round((canvasW - gridW) / 2);
  const gridTop = headerH;
  const canvasH = gridTop + gridH + numberMarginBottom + legendH;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas context.');

  // Crisp paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Header
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText(title, 48, 58);

  ctx.fillStyle = '#475569';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(`${cols} stitches × ${rows} rows · Worked bottom to top`, 48, 86);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(48, 102);
  ctx.lineTo(canvasW - 48, 102);
  ctx.stroke();

  // Preload used stamp images
  const loadedImages = new Map<string, HTMLImageElement>();
  await Promise.all(
    usedStamps.map(async (s) => {
      try {
        const img = await loadImage(s.dataUrl);
        loadedImages.set(s.id, img);
      } catch {
        // ignore broken stamp
      }
    })
  );

  // Draw cell contents
  const cellPad = Math.max(2, Math.round(cellSize * 0.06));
  for (let r = 0; r < rows; r++) {
    const y = gridTop + r * cellSize;
    for (let c = 0; c < cols; c++) {
      const x = gridLeft + c * cellSize;
      const stampId = cells[cellKey(r, c)];
      if (!stampId) continue;
      const img = loadedImages.get(stampId);
      if (!img) continue;

      const avail = cellSize - cellPad * 2;
      const iw = img.naturalWidth || avail;
      const ih = img.naturalHeight || avail;
      const scale = Math.min(avail / iw, avail / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = x + (cellSize - dw) / 2;
      const dy = y + (cellSize - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
    }
  }

  // Draw Grid Lines
  for (let c = 0; c <= cols; c++) {
    const x = gridLeft + c * cellSize;
    const isMajor = c === 0 || c === cols || (cols - c) % 5 === 0;
    ctx.strokeStyle = isMajor ? '#334155' : '#CBD5E1';
    ctx.lineWidth = c === 0 || c === cols ? 2 : isMajor ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, gridTop);
    ctx.lineTo(x, gridTop + gridH);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    const y = gridTop + r * cellSize;
    const isMajor = r === 0 || r === rows || (rows - r) % 5 === 0;
    ctx.strokeStyle = isMajor ? '#334155' : '#CBD5E1';
    ctx.lineWidth = r === 0 || r === rows ? 2 : isMajor ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(gridLeft, y);
    ctx.lineTo(gridLeft + gridW, y);
    ctx.stroke();
  }

  // Row & Column Numbers
  if (showNumbers) {
    const fontSize = Math.max(10, Math.min(14, Math.floor(cellSize * 0.36)));
    ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'middle';

    for (let r = 0; r < rows; r++) {
      const rowNum = rows - r;
      const cy = gridTop + r * cellSize + cellSize / 2;
      ctx.fillStyle = rowNum % 2 === 1 ? '#0F5C6E' : '#64748B';
      if (rowNum % 2 === 1) {
        ctx.textAlign = 'left';
        ctx.fillText(String(rowNum), gridLeft + gridW + 10, cy);
      } else {
        ctx.textAlign = 'right';
        ctx.fillText(String(rowNum), gridLeft - 10, cy);
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#475569';
    for (let c = 0; c < cols; c++) {
      const colNum = cols - c;
      if (cols > 32 && colNum % 2 === 1 && colNum !== 1 && colNum !== cols) continue;
      const cx = gridLeft + c * cellSize + cellSize / 2;
      ctx.fillText(String(colNum), cx, gridTop + gridH + 10);
    }
  }

  // Legend below grid
  if (usedStamps.length > 0) {
    const legendTop = gridTop + gridH + numberMarginBottom + 8;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Stitch & Image Key', 48, legendTop + 16);

    const colW = Math.floor((canvasW - 96) / legendCols);
    usedStamps.forEach((stamp, idx) => {
      const lc = idx % legendCols;
      const lr = Math.floor(idx / legendCols);
      const itemX = 48 + lc * colW;
      const itemY = legendTop + 34 + lr * 42;

      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(itemX, itemY, 28, 28);
      const img = loadedImages.get(stamp.id);
      if (img) {
        ctx.drawImage(img, itemX + 2, itemY + 2, 24, 24);
      }

      ctx.fillStyle = '#334155';
      ctx.font = '500 14px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(stamp.name.slice(0, 28), itemX + 38, itemY + 14);
    });
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode grid PNG'))), 'image/png');
  });

  const stepXPercent = Number(((cellSize / canvasW) * 100).toFixed(3));
  const stepYPercent = Number(((cellSize / canvasH) * 100).toFixed(3));
  const startXPercent = Number((((gridLeft + gridW - cellSize / 2) / canvasW) * 100).toFixed(2));
  const startYPercent = Number((((gridTop + gridH - cellSize / 2) / canvasH) * 100).toFixed(2));

  return {
    buffer: await blob.arrayBuffer(),
    width: canvasW,
    height: canvasH,
    stepXPercent,
    stepYPercent,
    startXPercent,
    startYPercent,
  };
}

export async function exportGridPatternPdf(
  draft: GridPatternDraft,
  customFileName?: string
): Promise<string> {
  const { rows, cols, cells, showNumbers } = draft;
  const title = draft.title.trim() || 'Custom Grid Pattern';
  const usedStamps = collectUsedStamps(draft);

  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Choose clean page dimensions with crisp vector grid
  const marginX = 48;
  const headerAreaH = 74;
  const bottomNumH = showNumbers ? 26 : 16;
  const legendCols = Math.max(1, Math.min(3, usedStamps.length));
  const legendRows = usedStamps.length > 0 ? Math.ceil(usedStamps.length / legendCols) : 0;
  const legendAreaH = usedStamps.length > 0 ? 34 + legendRows * 26 + 24 : 32;

  const cellPt = Math.max(12, Math.min(26, 480 / Math.max(cols, 12)));
  const gridW = cols * cellPt;
  const gridH = rows * cellPt;
  const numMarginSide = showNumbers ? 28 : 0;

  const pageW = Math.max(612, gridW + marginX * 2 + numMarginSide * 2);
  const pageH = Math.max(792, headerAreaH + gridH + bottomNumH + legendAreaH + 40);

  const page = pdfDoc.addPage([pageW, pageH]);
  page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(1, 1, 1) });

  // Title & subtitle
  const titleY = pageH - 44;
  page.drawText(sanitizeWinAnsi(title), {
    x: marginX,
    y: titleY,
    size: 18,
    font: fontBold,
    color: rgb(0.06, 0.09, 0.16),
  });

  page.drawText(sanitizeWinAnsi(`${cols} stitches x ${rows} rows · Worked bottom to top`), {
    x: marginX,
    y: titleY - 18,
    size: 10,
    font: fontRegular,
    color: rgb(0.35, 0.42, 0.51),
  });

  page.drawLine({
    start: { x: marginX, y: titleY - 28 },
    end: { x: pageW - marginX, y: titleY - 28 },
    thickness: 1,
    color: rgb(0.88, 0.91, 0.94),
  });

  const gridLeft = (pageW - gridW) / 2;
  const gridTopY = titleY - 46;
  const gridBottomY = gridTopY - gridH;

  // Embed each used stamp once
  const embeddedByStampId = new Map<string, Awaited<ReturnType<typeof pdfDoc.embedPng>>>();
  for (const stamp of usedStamps) {
    try {
      const pngBytes = await stampDataUrlToPngBytes(stamp.dataUrl, 96);
      const embedded = await pdfDoc.embedPng(pngBytes);
      embeddedByStampId.set(stamp.id, embedded);
    } catch {
      // skip invalid image
    }
  }

  // Draw cell stamp images
  const cellPadPt = Math.max(1, cellPt * 0.08);
  for (let r = 0; r < rows; r++) {
    const cellBottomY = gridTopY - (r + 1) * cellPt;
    for (let c = 0; c < cols; c++) {
      const stampId = cells[cellKey(r, c)];
      if (!stampId) continue;
      const embedded = embeddedByStampId.get(stampId);
      if (!embedded) continue;
      const avail = cellPt - cellPadPt * 2;
      const scale = Math.min(avail / embedded.width, avail / embedded.height);
      const dw = embedded.width * scale;
      const dh = embedded.height * scale;
      const dx = gridLeft + c * cellPt + (cellPt - dw) / 2;
      const dy = cellBottomY + (cellPt - dh) / 2;
      page.drawImage(embedded, { x: dx, y: dy, width: dw, height: dh });
    }
  }

  // Vector grid lines
  for (let c = 0; c <= cols; c++) {
    const x = gridLeft + c * cellPt;
    const isOuter = c === 0 || c === cols;
    const isMajor = isOuter || (cols - c) % 5 === 0;
    page.drawLine({
      start: { x, y: gridBottomY },
      end: { x, y: gridTopY },
      thickness: isOuter ? 1.4 : isMajor ? 0.9 : 0.45,
      color: isMajor ? rgb(0.2, 0.25, 0.33) : rgb(0.78, 0.82, 0.88),
    });
  }
  for (let r = 0; r <= rows; r++) {
    const y = gridTopY - r * cellPt;
    const isOuter = r === 0 || r === rows;
    const isMajor = isOuter || (rows - r) % 5 === 0;
    page.drawLine({
      start: { x: gridLeft, y },
      end: { x: gridLeft + gridW, y },
      thickness: isOuter ? 1.4 : isMajor ? 0.9 : 0.45,
      color: isMajor ? rgb(0.2, 0.25, 0.33) : rgb(0.78, 0.82, 0.88),
    });
  }

  // Row & column numbers
  if (showNumbers) {
    const numSize = Math.max(6.5, Math.min(9, cellPt * 0.42));
    for (let r = 0; r < rows; r++) {
      const rowNum = rows - r;
      const label = String(rowNum);
      const cy = gridTopY - r * cellPt - cellPt / 2 - numSize * 0.35;
      if (rowNum % 2 === 1) {
        page.drawText(label, {
          x: gridLeft + gridW + 6,
          y: cy,
          size: numSize,
          font: fontBold,
          color: rgb(0.06, 0.36, 0.43),
        });
      } else {
        const w = fontRegular.widthOfTextAtSize(label, numSize);
        page.drawText(label, {
          x: gridLeft - 6 - w,
          y: cy,
          size: numSize,
          font: fontRegular,
          color: rgb(0.39, 0.45, 0.54),
        });
      }
    }

    for (let c = 0; c < cols; c++) {
      const colNum = cols - c;
      if (cols > 32 && colNum % 2 === 1 && colNum !== 1 && colNum !== cols) continue;
      const label = String(colNum);
      const w = fontRegular.widthOfTextAtSize(label, numSize);
      page.drawText(label, {
        x: gridLeft + c * cellPt + (cellPt - w) / 2,
        y: gridBottomY - 13,
        size: numSize,
        font: fontRegular,
        color: rgb(0.3, 0.36, 0.45),
      });
    }
  }

  // Legend
  if (usedStamps.length > 0) {
    const legendTopY = gridBottomY - bottomNumH - 12;
    page.drawText('Stitch & Image Key', {
      x: marginX,
      y: legendTopY,
      size: 11,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });

    const colW = (pageW - marginX * 2) / legendCols;
    usedStamps.forEach((stamp, idx) => {
      const lc = idx % legendCols;
      const lr = Math.floor(idx / legendCols);
      const ix = marginX + lc * colW;
      const iy = legendTopY - 24 - lr * 26;

      page.drawRectangle({
        x: ix,
        y: iy,
        width: 16,
        height: 16,
        borderColor: rgb(0.75, 0.8, 0.86),
        borderWidth: 0.75,
        color: rgb(1, 1, 1),
      });
      const embedded = embeddedByStampId.get(stamp.id);
      if (embedded) {
        page.drawImage(embedded, { x: ix + 1.5, y: iy + 1.5, width: 13, height: 13 });
      }
      page.drawText(sanitizeWinAnsi(stamp.name.slice(0, 28)), {
        x: ix + 22,
        y: iy + 4.5,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.2, 0.25, 0.33),
      });
    });
  }

  const outBytes = await pdfDoc.save();
  const blob = new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  const fallbackBase =
    (title.replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'grid-pattern') + '-chart';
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
