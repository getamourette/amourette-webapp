import assert from 'node:assert/strict';
import sharp from 'sharp';
// @ts-expect-error -- Node source entry.
import { readSelectedPhoto } from '../lib/photo-selection.ts';

const image = sharp({ create: { width: 8, height: 8, channels: 3, background: '#CC1436' } });
const formats = {
  'image/jpeg': await image.clone().jpeg().toBuffer(),
  'image/png': await image.clone().png().toBuffer(),
  'image/webp': await image.clone().webp().toBuffer(),
};
// The bytes decide, whatever the picker declares, and they come through intact.
for (const [type, bytes] of Object.entries(formats)) {
  for (const declared of [...Object.keys(formats), 'image/jpg', 'application/octet-stream', '']) {
    const read: File = await readSelectedPhoto(new File([new Uint8Array(bytes)], 'photo.jpg', { type: declared, lastModified: 672 }));
    assert.equal(read.type, type, `${type} declared ${declared}`);
    assert.equal(read.name, 'photo.jpg');
    assert.equal(read.lastModified, 672);
    assert.ok(Buffer.from(await read.arrayBuffer()).equals(bytes));
  }
}
// Unknown bytes keep the declared type: the existing checks stay the authority.
for (const type of ['image/jpeg', 'image/gif', '']) {
  assert.equal((await readSelectedPhoto(new File(['not an image'], 'photo', { type }))).type, type);
}
// The picker's file is read once. Nothing needs it afterwards.
let reads = 0;
const picked = new File([new Uint8Array(formats['image/jpeg'])], 'photo.jpg', { type: 'image/jpeg' });
const bytes = await picked.arrayBuffer();
picked.arrayBuffer = async () => { if (reads++) throw new Error('gone'); return bytes; };
const kept: File = await readSelectedPhoto(picked);
assert.equal((await kept.slice(0, 3).arrayBuffer()).byteLength, 3);
await assert.rejects(() => readSelectedPhoto(picked), /gone/);
console.log('photo selection ok');
