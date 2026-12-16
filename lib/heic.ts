// HEIC is an input format only. Stored sources and crop outputs remain PNG.
export const HEIC_TYPES = ['image/heic', 'image/heif'] as const;
export type HeicType = typeof HEIC_TYPES[number];
// The picker offers no HEIC type on purpose: iOS then hands the browser a JPEG
// copy of an iPhone photo, which skips the slow server conversion. HEIC that
// still arrives (Files app, other browsers) keeps the server conversion path.
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';
export function isHeicType(type: unknown): type is HeicType {
  return type === 'image/heic' || type === 'image/heif';
}

// A bounded file-type-box check is a routing hint, never a substitute for decoding.
export function hasHeicBrand(bytes: Uint8Array): boolean {
  if (bytes.length < 20) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = view.getUint32(0);
  const text = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (text(4) !== 'ftyp' || size < 20 || size > bytes.length || size > 4096 || size % 4) return false;
  const brands = [text(8)];
  for (let offset = 16; offset < size; offset += 4) brands.push(text(offset));
  return brands.some(brand => brand === 'heic' || brand === 'heix') &&
    !brands.some(brand => ['msf1', 'hevc', 'hevx', 'avis', 'avif'].includes(brand));
}
