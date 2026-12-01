import type { ImageCropRect } from '../types/pattern';
import { dewarpSourceToCanvas, isDewarpActive } from './dewarp';

function canvasToThumbnailDataUrl(canvas: HTMLCanvasElement): string {
  const webp = canvas.toDataURL('image/webp', 0.86);
  if (webp.startsWith('data:image/webp;base64,') && webp.length < 320_000) {
    return webp;
  }
  const png = canvas.toDataURL('image/png');
  if (png.length < 320_000) {
    return png;
  }
  return canvas.toDataURL('image/jpeg', 0.82);
}

async function decodeImageFromUrl(url: string, errorMessage: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(errorMessage));
    el.src = url;
  });
}

export function normalizeRotate90(deg?: number | null): 0 | 90 | 180 | 270 {
  if (deg === 90 || deg === 180 || deg === 270) return deg;
  const normalized = ((Math.round((deg ?? 0) / 90) * 90) % 360 + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) return normalized;
  return 0;
}

export function isCropActive(crop?: ImageCropRect | null): boolean {
  if (!crop) return false;
  const rot = crop.rotationDeg ?? 0;
  const rot90 = normalizeRotate90(crop.rotate90);
  const flipH = Boolean(crop.flipHorizontal);
  const flipV = Boolean(crop.flipVertical);
  return !(
    Math.abs(rot) < 0.05 &&
    rot90 === 0 &&
    !flipH &&
    !flipV &&
    !isDewarpActive(crop.dewarp) &&
    crop.xPercent <= 0.15 &&
    crop.yPercent <= 0.15 &&
    crop.widthPercent >= 99.7 &&
    crop.heightPercent >= 99.7
  );
}

function getSourceDimensions(source: HTMLImageElement | HTMLCanvasElement): { width: number; height: number } {
  if (source instanceof HTMLImageElement) {
    return {
      width: Math.max(1, source.naturalWidth || source.width || 1000),
      height: Math.max(1, source.naturalHeight || source.height || 1000),
    };
  }
  return {
    width: Math.max(1, source.width || 1000),
    height: Math.max(1, source.height || 1000),
  };
}

function renderTransformedSource(
  img: HTMLImageElement | HTMLCanvasElement,
  crop?: Partial<ImageCropRect> | null,
  maxDim = 4096
): { source: HTMLImageElement | HTMLCanvasElement; width: number; height: number } {
  const { width: natW, height: natH } = getSourceDimensions(img);
  const rot90 = normalizeRotate90(crop?.rotate90);
  const flipH = Boolean(crop?.flipHorizontal);
  const flipV = Boolean(crop?.flipVertical);
  const rawRot = crop?.rotationDeg ?? 0;
  const clampedFineRot = Math.max(-45, Math.min(45, Number.isFinite(rawRot) ? rawRot : 0));
  const hasFineRot = Math.abs(clampedFineRot) >= 0.05;

  if (rot90 === 0 && !flipH && !flipV && !hasFineRot) {
    return { source: img, width: natW, height: natH };
  }

  const baseW = rot90 === 90 || rot90 === 270 ? natH : natW;
  const baseH = rot90 === 90 || rot90 === 270 ? natW : natH;
  const fineRad = hasFineRot ? (clampedFineRot * Math.PI) / 180 : 0;
  const cos = hasFineRot ? Math.abs(Math.cos(fineRad)) : 1;
  const sin = hasFineRot ? Math.abs(Math.sin(fineRad)) : 0;
  const rawOutW = baseW * cos + baseH * sin;
  const rawOutH = baseW * sin + baseH * cos;
  const limitScale = Math.min(1, maxDim / Math.max(rawOutW, rawOutH));
  const outW = Math.max(1, Math.round(rawOutW * limitScale));
  const outH = Math.max(1, Math.round(rawOutH * limitScale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { source: img, width: natW, height: natH };
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.translate(outW / 2, outH / 2);
  if (flipH || flipV) {
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  }
  const totalRad = ((rot90 + (hasFineRot ? clampedFineRot : 0)) * Math.PI) / 180;
  if (totalRad !== 0) {
    ctx.rotate(totalRad);
  }
  ctx.drawImage(
    img,
    (-natW * limitScale) / 2,
    (-natH * limitScale) / 2,
    natW * limitScale,
    natH * limitScale
  );

  return { source: canvas, width: outW, height: outH };
}

export function cropCanvasToCanvas(
  sourceCanvas: HTMLCanvasElement,
  crop: ImageCropRect,
  targetCanvas: HTMLCanvasElement,
  maxDim = 4096
): { width: number; height: number } {
  const transformed = renderTransformedSource(sourceCanvas, crop, maxDim);
  const dewarped = dewarpSourceToCanvas(
    transformed.source,
    transformed.width,
    transformed.height,
    crop.dewarp,
    maxDim
  );
  const { sx, sy, sw, sh } = resolveCropPixels(dewarped.width, dewarped.height, crop);
  const limitScale = Math.min(1, maxDim / Math.max(sw, sh));
  const outW = Math.max(1, Math.round(sw * limitScale));
  const outH = Math.max(1, Math.round(sh * limitScale));

  targetCanvas.width = outW;
  targetCanvas.height = outH;
  const ctx = targetCanvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(dewarped.source, sx, sy, sw, sh, 0, 0, outW, outH);
  }
  return { width: outW, height: outH };
}

function resolveCropPixels(
  srcW: number,
  srcH: number,
  crop?: ImageCropRect | null
): { sx: number; sy: number; sw: number; sh: number } {
  const natW = Math.max(1, srcW);
  const natH = Math.max(1, srcH);
  if (!crop) {
    return { sx: 0, sy: 0, sw: natW, sh: natH };
  }
  const xPct = Math.max(0, Math.min(99, crop.xPercent));
  const yPct = Math.max(0, Math.min(99, crop.yPercent));
  const wPct = Math.max(1, Math.min(100 - xPct, crop.widthPercent));
  const hPct = Math.max(1, Math.min(100 - yPct, crop.heightPercent));

  const sx = Math.max(0, Math.min(natW - 1, Math.round((xPct / 100) * natW)));
  const sy = Math.max(0, Math.min(natH - 1, Math.round((yPct / 100) * natH)));
  const sw = Math.max(1, Math.min(natW - sx, Math.round((wPct / 100) * natW)));
  const sh = Math.max(1, Math.min(natH - sy, Math.round((hPct / 100) * natH)));
  return { sx, sy, sw, sh };
}

export async function fileToThumbnailDataUrl(file: File, size = 160): Promise<string> {
  const isImage =
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(file.name);
  if (!isImage) {
    throw new Error('Please select a PNG, JPG, WebP, GIF, or SVG image for the thumbnail.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await decodeImageFromUrl(objectUrl, 'Unable to read the selected image file.');
    const srcW = Math.max(1, img.naturalWidth || img.width || size);
    const srcH = Math.max(1, img.naturalHeight || img.height || size);

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to process thumbnail image in this browser.');
    }

    // Center-crop cover fit so square thumbnails look crisp without distortion
    const scale = Math.max(size / srcW, size / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (size - drawW) / 2;
    const dy = (size - drawH) / 2;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, dx, dy, drawW, drawH);

    return canvasToThumbnailDataUrl(canvas);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function cropImageBufferToThumbnailDataUrl(
  buffer: ArrayBuffer,
  mimeType: string,
  crop: ImageCropRect,
  size = 160
): Promise<string> {
  const blob = new Blob([buffer], { type: mimeType || 'image/png' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await decodeImageFromUrl(objectUrl, 'Unable to decode pattern image.');
    const transformed = renderTransformedSource(img, crop);
    const dewarped = dewarpSourceToCanvas(
      transformed.source,
      transformed.width,
      transformed.height,
      crop.dewarp,
      2048
    );
    const { sx, sy, sw, sh } = resolveCropPixels(dewarped.width, dewarped.height, crop);

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to generate thumbnail in this browser.');
    }

    // Cover-fit selected region cleanly into the 1:1 thumbnail square
    const scale = Math.max(size / sw, size / sh);
    const drawW = sw * scale;
    const drawH = sh * scale;
    const dx = (size - drawW) / 2;
    const dy = (size - drawH) / 2;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(dewarped.source, sx, sy, sw, sh, dx, dy, drawW, drawH);

    return canvasToThumbnailDataUrl(canvas);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function cropImageBufferToCanvas(
  buffer: ArrayBuffer,
  mimeType: string,
  crop?: ImageCropRect | null,
  maxDim = 4096
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const blob = new Blob([buffer], { type: mimeType || 'image/png' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await decodeImageFromUrl(objectUrl, 'Unable to decode pattern image.');
    const transformed = renderTransformedSource(img, crop, maxDim);
    const dewarped = dewarpSourceToCanvas(
      transformed.source,
      transformed.width,
      transformed.height,
      crop?.dewarp,
      maxDim
    );
    const { sx, sy, sw, sh } = resolveCropPixels(dewarped.width, dewarped.height, crop);

    const limitScale = Math.min(1, maxDim / Math.max(sw, sh));
    const outW = Math.max(1, Math.round(sw * limitScale));
    const outH = Math.max(1, Math.round(sh * limitScale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(dewarped.source, sx, sy, sw, sh, 0, 0, outW, outH);

    return { canvas, width: outW, height: outH };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function cropImageBufferToBlobUrl(
  buffer: ArrayBuffer,
  mimeType: string,
  crop: ImageCropRect,
  maxDim = 4096
): Promise<{ url: string; width: number; height: number }> {
  const { canvas, width, height } = await cropImageBufferToCanvas(buffer, mimeType, crop, maxDim);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to crop image.'))), 'image/png');
  });
  return {
    url: URL.createObjectURL(blob),
    width,
    height,
  };
}

export async function cropImageBufferToPngBytes(
  buffer: ArrayBuffer,
  mimeType: string,
  crop?: ImageCropRect | null
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const { canvas, width, height } = await cropImageBufferToCanvas(buffer, mimeType, crop);
  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode image as PNG'))),
      'image/png'
    );
  });
  const pngBuf = await pngBlob.arrayBuffer();
  return { bytes: new Uint8Array(pngBuf), width, height };
}
