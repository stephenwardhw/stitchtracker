import type { ImageCropRect } from '../types/pattern';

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

function resolveCropPixels(
  img: HTMLImageElement,
  crop?: ImageCropRect | null
): { sx: number; sy: number; sw: number; sh: number; natW: number; natH: number } {
  const natW = Math.max(1, img.naturalWidth || img.width || 1000);
  const natH = Math.max(1, img.naturalHeight || img.height || 1000);
  if (!crop) {
    return { sx: 0, sy: 0, sw: natW, sh: natH, natW, natH };
  }
  const xPct = Math.max(0, Math.min(99, crop.xPercent));
  const yPct = Math.max(0, Math.min(99, crop.yPercent));
  const wPct = Math.max(1, Math.min(100 - xPct, crop.widthPercent));
  const hPct = Math.max(1, Math.min(100 - yPct, crop.heightPercent));

  const sx = Math.max(0, Math.min(natW - 1, Math.round((xPct / 100) * natW)));
  const sy = Math.max(0, Math.min(natH - 1, Math.round((yPct / 100) * natH)));
  const sw = Math.max(1, Math.min(natW - sx, Math.round((wPct / 100) * natW)));
  const sh = Math.max(1, Math.min(natH - sy, Math.round((hPct / 100) * natH)));
  return { sx, sy, sw, sh, natW, natH };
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
    const { sx, sy, sw, sh } = resolveCropPixels(img, crop);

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
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, drawW, drawH);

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
    const { sx, sy, sw, sh } = resolveCropPixels(img, crop);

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
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

    return { canvas, width: outW, height: outH };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function cropImageBufferToBlobUrl(
  buffer: ArrayBuffer,
  mimeType: string,
  crop: ImageCropRect
): Promise<{ url: string; width: number; height: number }> {
  const { canvas, width, height } = await cropImageBufferToCanvas(buffer, mimeType, crop);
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
