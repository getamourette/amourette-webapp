// #495: a source the server will refuse for its pixel count is caught at
// selection. The header reader must agree with sharp, which enforces the limit.
import assert from 'node:assert/strict';
import sharp, { type Sharp } from 'sharp';
// @ts-expect-error -- Node source entry.
import { MAX_PHOTO_PIXELS, photoHeaderSize, photoPixelCount } from '../lib/photo-dimensions.ts';
// @ts-expect-error -- Node source entry.
import { validatePhotoContent } from '../lib/server/photo-validation.ts';

const exif = { IFD0: { Make: 'Amourette test', ImageDescription: 'x'.repeat(40_000) } };
const encoders: Record<string, (image: Sharp) => Sharp> = {
  'jpeg baseline': image => image.jpeg(),
  'jpeg progressive': image => image.jpeg({ progressive: true }),
  'jpeg with exif and icc': image => image.withExif(exif).withIccProfile('p3').jpeg(),
  'png': image => image.png(),
  'webp lossy': image => image.webp(),
  'webp lossless': image => image.webp({ lossless: true }),
  'webp with alpha': image => image.ensureAlpha(0.5).webp(),
  'webp with exif': image => image.withExif(exif).webp(),
};
const typeOf = (name: string) => `image/${name.split(' ')[0]}`;

for (const [width, height] of [[1, 1], [1290, 2796], [4032, 3024], [16383, 3]]) {
  for (const [name, encode] of Object.entries(encoders)) {
    const bytes = await encode(sharp({ create: { width, height, channels: 3, background: '#836b5a' } })).toBuffer();
    const metadata = await sharp(bytes).metadata();
    assert.deepEqual(photoHeaderSize(new Uint8Array(bytes), typeOf(name)), { width: metadata.width, height: metadata.height }, `${name} ${width}x${height}`);
  }
}

// The boundary: the largest accepted source and one pixel row more, in each format.
for (const name of ['jpeg baseline', 'png', 'webp lossless']) {
  const encode = encoders[name];
  for (const [height, accepted] of [[5000, true], [5001, false]] as const) {
    const bytes = await encode(sharp({ create: { width: 5000, height, channels: 3, background: '#836b5a' } })).toBuffer();
    const file = new File([new Uint8Array(bytes)], 'photo', { type: typeOf(name) });
    const pixels = await photoPixelCount(file);
    assert.equal(pixels, 5000 * height, name);
    assert.equal(pixels <= MAX_PHOTO_PIXELS, accepted, name);
    // The server refuses exactly what the selection check refuses.
    if (accepted) await validatePhotoContent(file);
    else await assert.rejects(() => validatePhotoContent(file), `${name} 5000x${height} must be refused by the server`);
  }
}

// Unreadable or mismatched headers stay with the server: never a false refusal.
const png = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } }).png().toBuffer());
for (const [bytes, type] of [[png, 'image/jpeg'], [png, 'image/webp'], [png.subarray(0, 20), 'image/png'], [new Uint8Array(), 'image/png'],
  [new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 2]), 'image/jpeg'], [png, 'image/heic']] as const) {
  assert.equal(photoHeaderSize(bytes, type), undefined);
  assert.equal(await photoPixelCount(new File([bytes], 'photo', { type })), undefined);
}
console.log('Photo header sizes match sharp for JPEG, PNG and WebP, and the 25 Mpx boundary matches the server.');
