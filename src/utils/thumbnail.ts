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

export function isCropActive(crop?: ImageCropRect | null): boolean {
  if (!crop) return false;
  const rot = crop.rotationDeg ?? 0;
  return !(
    Math.abs(rot) < 0.05 &&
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

function renderRotatedSource(
  img: HTMLImageElement | HTMLCanvasElement,
  rotationDeg: number,
  maxDim = 4096
): { source: HTMLImageElement | HTMLCanvasElement; width: number; height: number } {
  const { width: natW, height: natH } = getSourceDimensions(img);
  const clampedRot = Math.max(-45, Math.min(45, Number.isFinite(rotationDeg) ? rotationDeg : 0));
  if (Math.abs(clampedRot) < 0.05) {
    return { source: img, width: natW, height: natH };
  }

  const rad = (clampedRot * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rawRotW = natW * cos + natH * sin;
  const rawRotH = natW * sin + natH * cos;
  const limitScale = Math.min(1, maxDim / Math.max(rawRotW, rawRotH));
  const rotW = Math.max(1, Math.round(rawRotW * limitScale));
  const rotH = Math.max(1, Math.round(rawRotH * limitScale));

  const canvas = document.createElement('canvas');
  canvas.width = rotW;
  canvas.height = rotH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { source: img, width: natW, height: natH };
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, rotW, rotH);
  ctx.translate(rotW / 2, rotH / 2);
  ctx.rotate(rad);
  ctx.drawImage(
    img,
    (-natW * limitScale) / 2,
    (-natH * limitScale) / 2,
    natW * limitScale,
    natH * limitScale
  );

  return { source: canvas, width: rotW, height: rotH };
}

export function cropCanvasToCanvas(
  sourceCanvas: HTMLCanvasElement,
  crop: ImageCropRect,
  targetCanvas: HTMLCanvasElement,
  maxDim = 4096
): { width: number; height: number } {
  const rotated = renderRotatedSource(sourceCanvas, crop.rotationDeg ?? 0, maxDim);
  const dewarped = dewarpSourceToCanvas(
    rotated.source,
    rotated.width,
    rotated.height,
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
    const rotated = renderRotatedSource(img, crop.rotationDeg ?? 0);
    const dewarped = dewarpSourceToCanvas(
      rotated.source,
      rotated.width,
      rotated.height,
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
    const rotated = renderRotatedSource(img, crop?.rotationDeg ?? 0, maxDim);
    const dewarped = dewarpSourceToCanvas(
      rotated.source,
      rotated.width,
      rotated.height,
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
