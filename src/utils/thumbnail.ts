export async function fileToThumbnailDataUrl(file: File, size = 160): Promise<string> {
  const isImage =
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(file.name);
  if (!isImage) {
    throw new Error('Please select a PNG, JPG, WebP, GIF, or SVG image for the thumbnail.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read the selected image file.'));
      el.src = objectUrl;
    });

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

    const webp = canvas.toDataURL('image/webp', 0.86);
    if (webp.startsWith('data:image/webp;base64,') && webp.length < 320_000) {
      return webp;
    }
    const png = canvas.toDataURL('image/png');
    if (png.length < 320_000) {
      return png;
    }
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
