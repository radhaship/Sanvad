import { LIMITS } from './validation';
import { getDataSaverEnabled } from './preferences';

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image file.'));
    };
    img.src = url;
  });
}

function encodeBestImage(
  canvas: HTMLCanvasElement,
  maxChars: number,
  initialQuality: number,
  minQuality: number
): string {
  // Try high-efficiency WebP first (significantly sharper at smaller file size than JPEG)
  let q = initialQuality;
  let webp = canvas.toDataURL('image/webp', q);
  if (webp.startsWith('data:image/webp')) {
    while (webp.length > maxChars && q > minQuality) {
      q -= 0.08;
      webp = canvas.toDataURL('image/webp', Math.max(minQuality, q));
    }
    if (webp.length <= maxChars) {
      return webp;
    }
  }

  let jq = initialQuality;
  let jpeg = canvas.toDataURL('image/jpeg', jq);
  while (jpeg.length > maxChars && jq > minQuality) {
    jq -= 0.08;
    jpeg = canvas.toDataURL('image/jpeg', Math.max(minQuality, jq));
  }
  return jpeg;
}

export async function compressAvatarImage(file: File): Promise<string> {
  const img = await loadImage(file);
  const minSide = Math.min(img.width, img.height);
  const sx = (img.width - minSide) / 2;
  const sy = (img.height - minSide) / 2;
  const dataSaver = getDataSaverEnabled();
  const sizes = dataSaver ? [256, 192] : [512, 384, 256];
  const maxChars = dataSaver ? Math.min(95_000, LIMITS.PHOTO_MAX_CHARS) : LIMITS.PHOTO_MAX_CHARS;
  const initialQuality = dataSaver ? 0.78 : 0.92;

  for (const size of sizes) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

    const dataUrl = encodeBestImage(canvas, maxChars, initialQuality, 0.45);
    if (dataUrl.length <= maxChars) {
      return dataUrl;
    }
  }

  throw new Error('Selected image is too large even after compression.');
}

export async function compressChatPhoto(file: File): Promise<string> {
  const img = await loadImage(file);
  const dataSaver = getDataSaverEnabled();

  // Preserve up to 2048px (2K / 1080p+ Ultra HD) by default; reduce footprint when Data Saver is ON
  const maxDimTiers = dataSaver ? [1080, 800, 640] : [2048, 1600, 1280, 1080];
  const maxChars = dataSaver ? Math.min(135_000, LIMITS.IMAGE_MSG_MAX_CHARS) : LIMITS.IMAGE_MSG_MAX_CHARS;
  const initialQuality = dataSaver ? 0.76 : 0.9;

  for (const maxDim of maxDimTiers) {
    let width = img.width;
    let height = img.height;

    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = encodeBestImage(canvas, maxChars, initialQuality, 0.48);
    if (dataUrl.length <= maxChars) {
      return dataUrl;
    }
  }

  throw new Error('Photo is too large to send. Please choose a smaller image.');
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
