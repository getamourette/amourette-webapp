export const MAX_PHOTO_SOURCE_BYTES = 20 * 1024 * 1024;
export const MAX_PHOTO_OUTPUT_BYTES = 50 * 1024 * 1024;
export const MAX_PHOTO_DISPLAY_BYTES = 500 * 1024;
export const PHOTO_PORTRAIT_MAX_SIDE = 1600;
export const PHOTO_ROUND_MAX_SIDE = 512;
export const PHOTO_ASPECT = 9 / 19.5;
export const PHOTO_SOURCE_BUCKET = 'profile-photo-sources';
export const PHOTO_ROUND_BUCKET = 'profile-photo-rounds';
export const PHOTO_STAGING_BUCKET = 'profile-photo-staging';
export type PhotoCrop = { x: number; y: number; width: number; height: number };
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoType = typeof PHOTO_TYPES[number];
export function isPhotoType(value: unknown): value is PhotoType {
  return typeof value === 'string' && PHOTO_TYPES.some(type => type === value);
}
// The type the first bytes prove, whatever the file claims to be.
export function photoSignatureType(bytes: Uint8Array): PhotoType | undefined {
  const starts = (signature: number[], offset = 0) =>
    bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return undefined;
}
export function isPhotoCrop(value: unknown): value is PhotoCrop {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const area = value as Record<string, unknown>;
  return Object.keys(area).length === 4 && ['x', 'y', 'width', 'height'].every(key => typeof area[key] === 'number' && Number.isFinite(area[key])) &&
    (area.x as number) >= 0 && (area.y as number) >= 0 && (area.width as number) > 0 && (area.height as number) > 0 &&
    (area.x as number) + (area.width as number) <= 100.000001 && (area.y as number) + (area.height as number) <= 100.000001;
}
// The submission RPC recomputes these edges in exact SQL `numeric` from the
// crop stored as JSON. Float arithmetic disagreed on half-pixel edges and the
// same photo was refused on every retry (#495). Crops are kept to a millionth of
// a percent (`quantizePhotoCrop`, applied by the photo route before both uses),
// so an edge is an exact integer division, rounded half up like SQL `round`.
const CROP_UNITS = 1_000_000;
const cropUnits = (value: number) => Math.round(value * CROP_UNITS);
function cropEdge(size: number, ...values: number[]) {
  // At most 25e6 px times 2e8 units: an exact integer below 2^53.
  const scaled = size * values.reduce((sum, value) => sum + cropUnits(value), 0);
  const remainder = scaled % (100 * CROP_UNITS);
  return (scaled - remainder) / (100 * CROP_UNITS) + (remainder * 2 >= 100 * CROP_UNITS ? 1 : 0);
}
export function quantizePhotoCrop(crop: PhotoCrop): PhotoCrop {
  const [x, y] = [cropUnits(crop.x), cropUnits(crop.y)];
  // Rounding must not push a frame that ends at the image edge past 100%.
  const width = Math.min(cropUnits(crop.width), 100 * CROP_UNITS - x), height = Math.min(cropUnits(crop.height), 100 * CROP_UNITS - y);
  return { x: x / CROP_UNITS, y: y / CROP_UNITS, width: width / CROP_UNITS, height: height / CROP_UNITS };
}
export function photoCropPixels(area: PhotoCrop, width: number, height: number) {
  const left = Math.min(width - 1, cropEdge(width, area.x));
  const top = Math.min(height - 1, cropEdge(height, area.y));
  return {
    left, top,
    width: Math.max(1, Math.min(width, cropEdge(width, area.x, area.width)) - left),
    height: Math.max(1, Math.min(height, cropEdge(height, area.y, area.height)) - top),
  };
}

// New portrait and round crops both reference the complete oriented source.
export function centeredRoundCrop(width: number, height: number): PhotoCrop {
  const side = Math.min(width, height);
  return { x: (width - side) / width * 50, y: (height - side) / height * 50, width: side / width * 100, height: side / height * 100 };
}
export function isSquarePhotoCrop(crop: unknown, width: number, height: number): crop is PhotoCrop {
  return isPhotoCrop(crop) && Math.abs(crop.width * width / 100 - crop.height * height / 100) <= 1;
}
export function samePhotoCrop(a: PhotoCrop, b: PhotoCrop): boolean {
  return (['x', 'y', 'width', 'height'] as const).every(key => Math.abs(a[key] - b[key]) < 0.00001);
}
// A reduced canvas can round one dimension. Project the round selection back
// into native portrait pixels, preserving its center and a square pixel area.
export function squarePhotoCrop(crop: PhotoCrop, width: number, height: number): PhotoCrop {
  const side = Math.min(crop.width * width / 100, crop.height * height / 100);
  const w = side / width * 100, h = side / height * 100;
  return { x: Math.max(0, Math.min(100 - w, crop.x + (crop.width - w) / 2)),
    y: Math.max(0, Math.min(100 - h, crop.y + (crop.height - h) / 2)), width: w, height: h };
}

// Older round coordinates reference the native portrait, not the full source.
export function roundCropInSource(round: PhotoCrop, portrait: PhotoCrop | undefined, width: number, height: number): PhotoCrop {
  const pixels = portrait ? photoCropPixels(portrait, width, height) : { left: 0, top: 0, width, height };
  return squarePhotoCrop({ x: (pixels.left + round.x * pixels.width / 100) / width * 100,
    y: (pixels.top + round.y * pixels.height / 100) / height * 100,
    width: round.width * pixels.width / width, height: round.height * pixels.height / height }, width, height);
}

// Restore older drafts into the fixed reference ratio and supported zoom range.
// Preserve the selected center while clamping the frame inside the full source.
export function fitPhotoCrop(crop: PhotoCrop, width: number, height: number, aspect: number): PhotoCrop {
  const baseWidth = Math.min(width, height * aspect);
  const cropWidth = Math.max(baseWidth / 3, Math.min(baseWidth, crop.width * width / 100));
  const w = cropWidth / width * 100, h = cropWidth / aspect / height * 100;
  return { x: Math.max(0, Math.min(100 - w, crop.x + crop.width / 2 - w / 2)),
    y: Math.max(0, Math.min(100 - h, crop.y + crop.height / 2 - h / 2)), width: w, height: h };
}

// A weak mobile network can stall a request, or lose its answer after the
// server succeeded, without any error. Every network step of a photo save gives
// up after these limits so the guest gets a retry instead of an endless
// "Saving…". The staged upload allows about 200 kbit/s on top of a fixed base.
export const PHOTO_SESSION_TIMEOUT_MS = 15_000;
export const PHOTO_TICKET_TIMEOUT_MS = 20_000;
export const PHOTO_UPLOAD_BASE_TIMEOUT_MS = 30_000;
export const PHOTO_SAVE_TIMEOUT_MS = 45_000;
export function photoUploadTimeoutMs(bytes: number) {
  return PHOTO_UPLOAD_BASE_TIMEOUT_MS + Math.ceil(bytes / 25);
}
