import type { BookDewarpConfig, BookDewarpPoint } from '../types/pattern';

export const DEFAULT_BOOK_DEWARP: BookDewarpConfig = {
  tl: { x: 0, y: 0 },
  tr: { x: 100, y: 0 },
  br: { x: 100, y: 100 },
  bl: { x: 0, y: 100 },
  topCurve: 0,
  bottomCurve: 0,
  leftCurve: 0,
  rightCurve: 0,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

export function cloneBookDewarp(dewarp?: BookDewarpConfig | null): BookDewarpConfig {
  if (!dewarp) {
    return {
      tl: { ...DEFAULT_BOOK_DEWARP.tl },
      tr: { ...DEFAULT_BOOK_DEWARP.tr },
      br: { ...DEFAULT_BOOK_DEWARP.br },
      bl: { ...DEFAULT_BOOK_DEWARP.bl },
      topCurve: 0,
      bottomCurve: 0,
      leftCurve: 0,
      rightCurve: 0,
    };
  }
  return {
    tl: { x: dewarp.tl.x, y: dewarp.tl.y },
    tr: { x: dewarp.tr.x, y: dewarp.tr.y },
    br: { x: dewarp.br.x, y: dewarp.br.y },
    bl: { x: dewarp.bl.x, y: dewarp.bl.y },
    topCurve: dewarp.topCurve,
    bottomCurve: dewarp.bottomCurve,
    leftCurve: dewarp.leftCurve,
    rightCurve: dewarp.rightCurve,
  };
}

export function isDewarpActive(dewarp?: BookDewarpConfig | null): boolean {
  if (!dewarp) return false;
  const eps = 0.15;
  return !(
    Math.abs(dewarp.tl.x - 0) <= eps &&
    Math.abs(dewarp.tl.y - 0) <= eps &&
    Math.abs(dewarp.tr.x - 100) <= eps &&
    Math.abs(dewarp.tr.y - 0) <= eps &&
    Math.abs(dewarp.br.x - 100) <= eps &&
    Math.abs(dewarp.br.y - 100) <= eps &&
    Math.abs(dewarp.bl.x - 0) <= eps &&
    Math.abs(dewarp.bl.y - 100) <= eps &&
    Math.abs(dewarp.topCurve) <= eps &&
    Math.abs(dewarp.bottomCurve) <= eps &&
    Math.abs(dewarp.leftCurve) <= eps &&
    Math.abs(dewarp.rightCurve) <= eps
  );
}

function sanitizePoint(raw: unknown, fallback: BookDewarpPoint): BookDewarpPoint {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback };
  }
  const obj = raw as Partial<BookDewarpPoint>;
  const x = typeof obj.x === 'number' && Number.isFinite(obj.x) ? clamp(obj.x, 0, 100) : fallback.x;
  const y = typeof obj.y === 'number' && Number.isFinite(obj.y) ? clamp(obj.y, 0, 100) : fallback.y;
  return { x: round2(x), y: round2(y) };
}

export function sanitizeBookDewarp(raw: unknown): BookDewarpConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Partial<BookDewarpConfig>;
  const cleaned: BookDewarpConfig = {
    tl: sanitizePoint(obj.tl, DEFAULT_BOOK_DEWARP.tl),
    tr: sanitizePoint(obj.tr, DEFAULT_BOOK_DEWARP.tr),
    br: sanitizePoint(obj.br, DEFAULT_BOOK_DEWARP.br),
    bl: sanitizePoint(obj.bl, DEFAULT_BOOK_DEWARP.bl),
    topCurve:
      typeof obj.topCurve === 'number' && Number.isFinite(obj.topCurve)
        ? round2(clamp(obj.topCurve, -30, 30))
        : 0,
    bottomCurve:
      typeof obj.bottomCurve === 'number' && Number.isFinite(obj.bottomCurve)
        ? round2(clamp(obj.bottomCurve, -30, 30))
        : 0,
    leftCurve:
      typeof obj.leftCurve === 'number' && Number.isFinite(obj.leftCurve)
        ? round2(clamp(obj.leftCurve, -30, 30))
        : 0,
    rightCurve:
      typeof obj.rightCurve === 'number' && Number.isFinite(obj.rightCurve)
        ? round2(clamp(obj.rightCurve, -30, 30))
        : 0,
  };
  return isDewarpActive(cleaned) ? cleaned : null;
}

interface HomographyCoeffs {
  affineOrBilinear: boolean;
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  g: number;
  h: number;
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  p3x: number;
  p3y: number;
}

function buildUnitSquareToQuadHomography(
  p0: BookDewarpPoint,
  p1: BookDewarpPoint,
  p2: BookDewarpPoint,
  p3: BookDewarpPoint
): HomographyCoeffs {
  const x0 = p0.x;
  const y0 = p0.y;
  const x1 = p1.x;
  const y1 = p1.y;
  const x2 = p2.x;
  const y2 = p2.y;
  const x3 = p3.x;
  const y3 = p3.y;

  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;

  if (Math.abs(dx3) < 1e-6 && Math.abs(dy3) < 1e-6) {
    return {
      affineOrBilinear: false,
      a: x1 - x0,
      b: x3 - x0,
      c: x0,
      d: y1 - y0,
      e: y3 - y0,
      f: y0,
      g: 0,
      h: 0,
      p0x: x0,
      p0y: y0,
      p1x: x1,
      p1y: y1,
      p2x: x2,
      p2y: y2,
      p3x: x3,
      p3y: y3,
    };
  }

  const denom = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(denom) < 1e-5) {
    return {
      affineOrBilinear: true,
      a: 0,
      b: 0,
      c: 0,
      d: 0,
      e: 0,
      f: 0,
      g: 0,
      h: 0,
      p0x: x0,
      p0y: y0,
      p1x: x1,
      p1y: y1,
      p2x: x2,
      p2y: y2,
      p3x: x3,
      p3y: y3,
    };
  }

  const g = (dx3 * dy2 - dx2 * dy3) / denom;
  const h = (dx1 * dy3 - dx3 * dy1) / denom;

  // Guard against degenerate/inverted perspective denominators inside [0, 1]^2
  const minW = Math.min(1, 1 + g, 1 + h, 1 + g + h);
  if (!Number.isFinite(g) || !Number.isFinite(h) || minW <= 0.05) {
    return {
      affineOrBilinear: true,
      a: 0,
      b: 0,
      c: 0,
      d: 0,
      e: 0,
      f: 0,
      g: 0,
      h: 0,
      p0x: x0,
      p0y: y0,
      p1x: x1,
      p1y: y1,
      p2x: x2,
      p2y: y2,
      p3x: x3,
      p3y: y3,
    };
  }

  return {
    affineOrBilinear: false,
    a: x1 - x0 + g * x1,
    b: x3 - x0 + h * x3,
    c: x0,
    d: y1 - y0 + g * y1,
    e: y3 - y0 + h * y3,
    f: y0,
    g,
    h,
    p0x: x0,
    p0y: y0,
    p1x: x1,
    p1y: y1,
    p2x: x2,
    p2y: y2,
    p3x: x3,
    p3y: y3,
  };
}

function evalHomography(coeff: HomographyCoeffs, u: number, v: number): BookDewarpPoint {
  if (coeff.affineOrBilinear) {
    const iu = 1 - u;
    const iv = 1 - v;
    return {
      x: iu * iv * coeff.p0x + u * iv * coeff.p1x + u * v * coeff.p2x + iu * v * coeff.p3x,
      y: iu * iv * coeff.p0y + u * iv * coeff.p1y + u * v * coeff.p2y + iu * v * coeff.p3y,
    };
  }
  const w = 1 + coeff.g * u + coeff.h * v;
  if (w <= 0.02) {
    const iu = 1 - u;
    const iv = 1 - v;
    return {
      x: iu * iv * coeff.p0x + u * iv * coeff.p1x + u * v * coeff.p2x + iu * v * coeff.p3x,
      y: iu * iv * coeff.p0y + u * iv * coeff.p1y + u * v * coeff.p2y + iu * v * coeff.p3y,
    };
  }
  return {
    x: (coeff.a * u + coeff.b * v + coeff.c) / w,
    y: (coeff.d * u + coeff.e * v + coeff.f) / w,
  };
}

/**
 * Evaluates where normalized flattened output coordinate (u, v) in [0, 1]x[0, 1]
 * maps in percentage coordinates (0..100%) on the source image.
 */
export function evaluateDewarpGridPoint(
  dewarp: BookDewarpConfig,
  u: number,
  v: number
): BookDewarpPoint {
  const coeff = buildUnitSquareToQuadHomography(dewarp.tl, dewarp.tr, dewarp.br, dewarp.bl);
  const lc = dewarp.leftCurve / 100;
  const rc = dewarp.rightCurve / 100;
  const tc = dewarp.topCurve / 100;
  const bc = dewarp.bottomCurve / 100;

  const uWarped = u + 4 * v * (1 - v) * ((1 - u) * lc + u * rc);
  const vWarped = v + 4 * u * (1 - u) * ((1 - v) * tc + v * bc);
  return evalHomography(coeff, uWarped, vWarped);
}

/**
 * Warps a source HTMLImageElement or HTMLCanvasElement using 4-corner perspective homography
 * combined with smooth edge curvature correction for book-scan distortion.
 */
export function dewarpSourceToCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
  dewarp?: BookDewarpConfig | null,
  maxDim = 3200
): { source: HTMLImageElement | HTMLCanvasElement; width: number; height: number } {
  if (!dewarp || !isDewarpActive(dewarp)) {
    return { source, width: srcWidth, height: srcHeight };
  }

  // Ensure readable 2D ImageData from source (HTMLImageElement or HTMLCanvasElement)
  let workCanvas: HTMLCanvasElement;
  if (source instanceof HTMLCanvasElement) {
    workCanvas = source;
  } else {
    const srcScale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
    const sw = Math.max(2, Math.round(srcWidth * srcScale));
    const sh = Math.max(2, Math.round(srcHeight * srcScale));
    workCanvas = document.createElement('canvas');
    workCanvas.width = sw;
    workCanvas.height = sh;
    const wCtx = workCanvas.getContext('2d');
    if (!wCtx) {
      return { source, width: srcWidth, height: srcHeight };
    }
    wCtx.fillStyle = '#FFFFFF';
    wCtx.fillRect(0, 0, sw, sh);
    wCtx.drawImage(source, 0, 0, sw, sh);
  }

  const sw = Math.max(2, workCanvas.width);
  const sh = Math.max(2, workCanvas.height);
  const sCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx) {
    return { source, width: srcWidth, height: srcHeight };
  }
  const srcImgData = sCtx.getImageData(0, 0, sw, sh);
  const sData = srcImgData.data;

  // Corner coordinates in source pixel space
  const p0 = { x: (dewarp.tl.x / 100) * sw, y: (dewarp.tl.y / 100) * sh };
  const p1 = { x: (dewarp.tr.x / 100) * sw, y: (dewarp.tr.y / 100) * sh };
  const p2 = { x: (dewarp.br.x / 100) * sw, y: (dewarp.br.y / 100) * sh };
  const p3 = { x: (dewarp.bl.x / 100) * sw, y: (dewarp.bl.y / 100) * sh };

  const topW = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const bottomW = Math.hypot(p2.x - p3.x, p2.y - p3.y);
  const leftH = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const rightH = Math.hypot(p2.x - p1.x, p2.y - p1.y);

  const rawOutW = Math.max(16, Math.round(Math.max(topW, bottomW)));
  const rawOutH = Math.max(16, Math.round(Math.max(leftH, rightH)));
  const outScale = Math.min(1, maxDim / Math.max(rawOutW, rawOutH));
  const outW = Math.max(16, Math.round(rawOutW * outScale));
  const outH = Math.max(16, Math.round(rawOutH * outScale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) {
    return { source, width: srcWidth, height: srcHeight };
  }

  const outImgData = oCtx.createImageData(outW, outH);
  const oData = outImgData.data;

  const coeff = buildUnitSquareToQuadHomography(p0, p1, p2, p3);
  const lc = dewarp.leftCurve / 100;
  const rc = dewarp.rightCurve / 100;
  const tc = dewarp.topCurve / 100;
  const bc = dewarp.bottomCurve / 100;
  const hasCurve =
    Math.abs(lc) > 1e-4 ||
    Math.abs(rc) > 1e-4 ||
    Math.abs(tc) > 1e-4 ||
    Math.abs(bc) > 1e-4;

  const invOutW = outW > 1 ? 1 / (outW - 1) : 1;
  const invOutH = outH > 1 ? 1 / (outH - 1) : 1;
  const maxSx = sw - 1.001;
  const maxSy = sh - 1.001;

  for (let py = 0; py < outH; py++) {
    const v = py * invOutH;
    const archVFactor = 4 * v * (1 - v);
    const rowOffset = py * outW;

    for (let px = 0; px < outW; px++) {
      const u = px * invOutW;

      let uW = u;
      let vW = v;
      if (hasCurve) {
        uW = u + archVFactor * ((1 - u) * lc + u * rc);
        vW = v + 4 * u * (1 - u) * ((1 - v) * tc + v * bc);
      }

      let sx: number;
      let sy: number;
      if (coeff.affineOrBilinear) {
        const iu = 1 - uW;
        const iv = 1 - vW;
        sx = iu * iv * coeff.p0x + uW * iv * coeff.p1x + uW * vW * coeff.p2x + iu * vW * coeff.p3x;
        sy = iu * iv * coeff.p0y + uW * iv * coeff.p1y + uW * vW * coeff.p2y + iu * vW * coeff.p3y;
      } else {
        const w = 1 + coeff.g * uW + coeff.h * vW;
        if (w <= 0.02) {
          sx = -1;
          sy = -1;
        } else {
          sx = (coeff.a * uW + coeff.b * vW + coeff.c) / w;
          sy = (coeff.d * uW + coeff.e * vW + coeff.f) / w;
        }
      }

      const dstIdx = (rowOffset + px) * 4;
      if (sx < 0 || sy < 0 || sx > maxSx || sy > maxSy || !Number.isFinite(sx) || !Number.isFinite(sy)) {
        oData[dstIdx] = 255;
        oData[dstIdx + 1] = 255;
        oData[dstIdx + 2] = 255;
        oData[dstIdx + 3] = 255;
        continue;
      }

      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const ifx = 1 - fx;
      const ify = 1 - fy;

      const idx00 = (y0 * sw + x0) * 4;
      const idx10 = idx00 + 4;
      const idx01 = idx00 + sw * 4;
      const idx11 = idx01 + 4;

      const w00 = ifx * ify;
      const w10 = fx * ify;
      const w01 = ifx * fy;
      const w11 = fx * fy;

      oData[dstIdx] = (sData[idx00] * w00 + sData[idx10] * w10 + sData[idx01] * w01 + sData[idx11] * w11 + 0.5) | 0;
      oData[dstIdx + 1] =
        (sData[idx00 + 1] * w00 + sData[idx10 + 1] * w10 + sData[idx01 + 1] * w01 + sData[idx11 + 1] * w11 + 0.5) | 0;
      oData[dstIdx + 2] =
        (sData[idx00 + 2] * w00 + sData[idx10 + 2] * w10 + sData[idx01 + 2] * w01 + sData[idx11 + 2] * w11 + 0.5) | 0;
      oData[dstIdx + 3] = 255;
    }
  }

  oCtx.putImageData(outImgData, 0, 0);
  return { source: outCanvas, width: outW, height: outH };
}
