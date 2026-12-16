import { MAX_PHOTO_DISPLAY_BYTES, squarePhotoCrop, type PhotoCrop } from './photo-upload';

// Leave HEIC validation, wide-gamut PNG/WebP sources and older recrops on
// their existing paths. The full oriented JPEG frame remains available to recrop.
const MAX_JPEG_UPLOAD_SIDE = 2560;

export async function optimizePhotoUpload(file: File, roundSourceCrop?: PhotoCrop) {
  const original = { file, roundSourceCrop };
  if (file.type !== 'image/jpeg' || file.size <= MAX_PHOTO_DISPLAY_BYTES) return original;
  try {
    const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    if (signature[0] !== 255 || signature[1] !== 216 || signature[2] !== 255) return original;
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
      const encoded = await encodeJpeg(image, image.width, image.height, roundSourceCrop);
      return encoded && encoded.file.size < file.size ? encoded : original;
    } finally {
      image.close();
    }
  } catch {
    // Keep the existing authenticated upload/validation path on decode or
    // browser encoder failure.
    return original;
  }
}

// A clean JPEG of what the browser displays, for a file the server refused.
// An <img> tolerates damage that createImageBitmap() and decode() reject.
export async function reencodePhoto(file: File, roundSourceCrop?: PhotoCrop) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
    return await encodeJpeg(image, image.naturalWidth, image.naturalHeight, roundSourceCrop);
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function encodeJpeg(image: CanvasImageSource, width: number, height: number, roundSourceCrop?: PhotoCrop) {
  if (!width || !height || width * height > 25_000_000) return undefined;
  const scale = Math.min(1, MAX_JPEG_UPLOAD_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  try {
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!blob?.size || blob.type !== 'image/jpeg') return undefined;
    return {
      file: new File([blob], 'photo.jpg', { type: blob.type }),
      roundSourceCrop: roundSourceCrop && squarePhotoCrop(roundSourceCrop, canvas.width, canvas.height),
    };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
