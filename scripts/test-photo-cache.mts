// #640: the in-memory participant photo cache. A projection is trusted only in
// the photo generation it was read in; a refused, replaced or reset photo is
// never served from memory; failures and refusals are never remembered.
import assert from 'node:assert/strict';

const target = new EventTarget();
Object.assign(globalThis, { window: target });
// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
const refresh = await import('../lib/photo-refresh.ts');
// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
const cache = await import('../lib/photo-cache.ts');

const bob = '11111111-1111-4111-8111-111111111111';
const first = `${bob}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
const second = `${bob}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
const key = (path: string) => `profile-photos/${path}`;
const blob = (label: string) => new Blob([label]);
let reads = 0;
const answer = (source: string | null, status = 200, error: unknown = null) => () => { reads++; return Promise.resolve({ data: source ? { source } : null, error, status }); };

// One read per profile and generation, shared by concurrent callers.
reads = 0;
const [a, b] = await Promise.all([cache.readPresentation(bob, answer(first)), cache.readPresentation(bob, answer(first))]);
assert.equal(reads, 1);
assert.equal(a.data?.source, first);
assert.equal(b.data?.source, first);
await cache.readPresentation(bob, answer(first));
assert.equal(reads, 1, 'the same generation reuses the authorized projection');

// Bytes are downloaded once, then served from memory.
let downloads = 0;
const download = (label: string) => () => { downloads++; return Promise.resolve(blob(label)); };
assert.equal(await (await cache.loadPhoto(key(first), download('first'), bob))!.text(), 'first');
assert.equal(await (await cache.loadPhoto(key(first), download('again'), bob))!.text(), 'first');
assert.equal(downloads, 1);

// A new generation (any participant change) reads the projection again.
refresh.invalidatePhotos();
assert.equal(cache.verifiedPresentation(bob), undefined);
await cache.readPresentation(bob, answer(first));
assert.equal(reads, 2);
assert.ok(cache.cachedPhoto(key(first)), 'an unchanged authorized path keeps its bytes');

// A replaced photo evicts the old bytes: they can never be shown again.
refresh.invalidatePhotos();
await cache.readPresentation(bob, answer(second));
assert.equal(cache.cachedPhoto(key(first)), undefined);

// A refused or hidden photo (no projection) evicts every byte of the profile.
await cache.loadPhoto(key(second), download('second'), bob);
assert.ok(cache.cachedPhoto(key(second)));
refresh.invalidatePhotos();
const refused = await cache.readPresentation(bob, answer(null));
assert.equal(refused.data, null);
assert.equal(cache.cachedPhoto(key(second)), undefined);
assert.equal(cache.verifiedPresentation(bob), null);

// A download still in flight when the refusal lands is not kept.
refresh.invalidatePhotos();
await cache.readPresentation(bob, answer(first));
let finish!: (value: Blob) => void;
const slow = cache.loadPhoto(key(first), () => new Promise<Blob>(resolve => { finish = resolve; }), bob);
refresh.invalidatePhotos();
await cache.readPresentation(bob, answer(null));
finish(blob('late'));
await slow;
assert.equal(cache.cachedPhoto(key(first)), undefined, 'a late download of a refused photo is dropped');

// A transient failure is not a decision: nothing is recorded, the next caller asks again.
refresh.invalidatePhotos();
reads = 0;
const outage = await cache.readPresentation(bob, answer(null, 503, { message: 'unavailable' }));
assert.equal(outage.error, true);
assert.equal(cache.verifiedPresentation(bob), undefined);
await cache.readPresentation(bob, answer(first));
assert.equal(reads, 2);

// A failed or refused download is never cached.
downloads = 0;
await assert.rejects(cache.loadPhoto(key(second), () => { downloads++; return Promise.reject(new Error('network')); }));
assert.equal(await cache.loadPhoto(key(second), () => { downloads++; return Promise.resolve(null); }), null);
assert.equal(cache.cachedPhoto(key(second)), undefined);
assert.equal(downloads, 2);

// A refused download forgets the profile entirely.
await cache.loadPhoto(key(first), download('first'), bob);
cache.forgetProfile(bob);
assert.equal(cache.cachedPhoto(key(first)), undefined);
assert.equal(cache.verifiedPresentation(bob), undefined);

// A newer generation asks Storage again instead of joining an older transfer,
// and that older transfer cannot refill the cache after a refusal.
refresh.invalidatePhotos();
await cache.readPresentation(bob, answer(first));
let finishOld!: (value: Blob) => void;
const older = cache.loadPhoto(key(first), () => new Promise<Blob>(resolve => { finishOld = resolve; }), bob);
refresh.invalidatePhotos();
await cache.readPresentation(bob, answer(first));
let asked = 0;
const newer = await cache.loadPhoto(key(first), () => { asked++; return Promise.resolve(null); }, bob);
assert.equal(asked, 1, 'the newer generation made its own Storage request');
assert.equal(newer, null);
cache.forgetProfile(bob);
finishOld(blob('stale'));
await older;
assert.equal(cache.cachedPhoto(key(first)), undefined, 'a stale success cannot restore a refused photo');

// An account change (sign-out, another guest) empties the cache.
await cache.readPresentation(bob, answer(first));
await cache.loadPhoto(key(first), download('first'), bob);
target.dispatchEvent(new Event(refresh.PHOTO_RESET_EVENT));
assert.equal(cache.photoCacheSize(), 0);
assert.equal(cache.verifiedPresentation(bob), undefined);
assert.equal(cache.knowsProfile(bob), false, 'the arrival prefetch runs again for a new account');
await cache.readPresentation(bob, answer(first));
assert.equal(cache.knowsProfile(bob), true);
refresh.invalidatePhotos();
assert.equal(cache.knowsProfile(bob), true, 'a room reread in a new generation does not prefetch again');

// Memory stays bounded; the least recently used image leaves first.
const owner = (i: number) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`;
for (let i = 0; i < 70; i++) await cache.loadPhoto(key(`${owner(i)}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`), download(String(i)));
assert.equal(cache.photoCacheSize(), 64);
assert.equal(cache.cachedPhoto(key(`${owner(0)}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`)), undefined);
cache.clearPhotoCache();

// Off-screen photos wait their turn: one at a time, nearest first.
const order: string[] = [];
const pending = (name: string) => {
  let done!: () => void;
  const request = cache.loadPhoto(`profile-photos/${name}`, () => new Promise<Blob>(resolve => { done = () => resolve(blob(name)); }));
  return { request, done: () => done() };
};
const onScreen = pending('on-screen');
const far = cache.whenPhotoDownloadsIdle(1600).then(() => order.push('far'));
const near = cache.whenPhotoDownloadsIdle(800).then(() => order.push('near'));
await new Promise(resolve => setTimeout(resolve, 150));
assert.deepEqual(order, [], 'nothing more starts while the photo on screen downloads');
onScreen.done(); await onScreen.request;
await near;
assert.deepEqual(order, ['near'], 'the nearest photo goes first');
const nearDownload = pending('near');
await new Promise(resolve => setTimeout(resolve, 1200));
assert.deepEqual(order, ['near'], 'the next one waits for that download');
nearDownload.done(); await nearDownload.request;
await far;
assert.deepEqual(order, ['near', 'far']);
cache.clearPhotoCache();

console.log('photo cache: ok');
