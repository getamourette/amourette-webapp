// Reads the pixel size a JPEG, PNG or WebP header declares, without decoding
// the image. The server refuses a source above MAX_PHOTO_PIXELS (sharp's
// limitInputPixels); checking the header at selection tells the guest at once
// instead of after cropping (#495). An unreadable header returns undefined and
// the server stays the authority.
export const MAX_PHOTO_PIXELS = 25_000_000;

// Covers the APP segments (EXIF, ICC, MPF) a phone JPEG puts before its frame header.
const HEADER_BYTES = 512 * 1024;

export function photoHeaderSize(bytes: Uint8Array, type: string): { width: number; height: number } | undefined {
  const at = (index: number) => bytes[index] ?? 0;
  const u16be = (index: number) => at(index) << 8 | at(index + 1);
  const u16le = (index: number) => at(index) | at(index + 1) << 8;
  const u24le = (index: number) => at(index) | at(index + 1) << 8 | at(index + 2) << 16;
  const u32be = (index: number) => (at(index) << 24 >>> 0) + (at(index + 1) << 16 | at(index + 2) << 8 | at(index + 3));
  const text = (index: number, length: number) => String.fromCharCode(...bytes.subarray(index, index + length));
  const size = (width: number, height: number) => width > 0 && height > 0 ? { width, height } : undefined;
  if (type === 'image/png') {
    if (bytes.length < 24 || u32be(0) !== 0x89504e47 || text(12, 4) !== 'IHDR') return undefined;
    return size(u32be(16), u32be(20));
  }
  if (type === 'image/webp') {
    if (bytes.length < 30 || text(0, 4) !== 'RIFF' || text(8, 4) !== 'WEBP') return undefined;
    const chunk = text(12, 4);
    if (chunk === 'VP8X') return size(u24le(24) + 1, u24le(27) + 1);
    if (chunk === 'VP8L' && at(20) === 0x2f) {
      const bits = (at(21) | at(22) << 8 | at(23) << 16 | at(24) << 24) >>> 0;
      return size((bits & 0x3fff) + 1, (bits >>> 14 & 0x3fff) + 1);
    }
    if (chunk === 'VP8 ') return size(u16le(26) & 0x3fff, u16le(28) & 0x3fff);
    return undefined;
  }
  if (type === 'image/jpeg') {
    if (at(0) !== 0xff || at(1) !== 0xd8) return undefined;
    let index = 2;
    while (index + 9 <= bytes.length) {
      if (at(index) !== 0xff) return undefined;
      const marker = at(index + 1);
      if (marker === 0xff) { index++; continue; }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { index += 2; continue; }
      // SOF0 to SOF15, except DHT (C4), JPG (C8) and DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return size(u16be(index + 7), u16be(index + 5));
      if (marker === 0xd9 || marker === 0xda) return undefined;
      index += 2 + u16be(index + 2);
    }
  }
  return undefined;
}

export async function photoPixelCount(file: Blob): Promise<number | undefined> {
  try {
    const size = photoHeaderSize(new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()), file.type);
    return size && size.width * size.height;
  } catch {
    return undefined;
  }
}
