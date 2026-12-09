// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
import { PHOTO_RESET_EVENT, photoGeneration, photoRevisionConfirmed } from './photo-refresh.ts';
// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
import { PHOTO_ROUND_BUCKET, isPhotoCrop, type PhotoCrop } from './photo-upload.ts';
// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
import { photoStoragePath } from './photo-moderation.ts';

// In-memory participant photo cache shared by every screen of one session (#640).
//
// Authorization stays server-side. A profile's photo projection
// (`profile_photo_presentation`) is trusted only within the photo generation in
// which it was read: the same window in which a mounted photo already stays on
// screen. Any participant revision (refusal, replacement, block, departure,
// night end) starts a new generation, so the projection is read again before a
// cached image is reused; a missing or different projection evicts that
// profile's bytes. That trust also needs a recently confirmed participant
// revision: while the revision cannot be read, every new screen asks the server.
// Image paths are immutable, so the bytes of an authorized path never need a
// second download. Nothing is written to browser storage. The cache is emptied
// on every account change and when the night ends or the guest leaves.

export type Presentation = { source: string | null; roundCrop?: PhotoCrop; roundSource?: string };
export type PresentationRead = { data: Presentation | null; error: boolean; status: number };
export const PHOTO_BUCKET = 'profile-photos';
// About two assets (portrait, round) per guest of a 25-guest night, with room to spare.
const MAX_ENTRIES = 64;

type Verified = { generation: number; value: Presentation };
const presentations = new Map<string, Verified>();
const pendingPresentations = new Map<string, { generation: number; promise: Promise<PresentationRead> }>();
const bytes = new Map<string, Blob>();
const owners = new Map<string, string>();
const downloads = new Map<string, { generation: number; request: Promise<Blob | null>; controller: AbortController }>();
// Bumped when a profile is forgotten: a download started before must not be kept.
const forgotten = new Map<string, number>();
let cacheEpoch = 0;

export function photoAssetKey(bucket: string, source: string | null | undefined) {
  const path = source ? photoStoragePath(source) : null;
  return path ? `${bucket}/${path}` : null;
}

function presentationKeys(value: Presentation) {
  return [photoAssetKey(PHOTO_BUCKET, value.source), photoAssetKey(PHOTO_ROUND_BUCKET, value.roundSource)].filter((key): key is string => Boolean(key));
}

function evict(key: string) {
  bytes.delete(key);
  owners.delete(key);
}

// Bytes of a profile may be kept only while its latest projection names them.
function allowed(profileId: string | undefined, key: string) {
  if (!profileId) return true;
  const known = presentations.get(profileId);
  return !known || presentationKeys(known.value).includes(key);
}

export function parsePresentation(data: unknown): Presentation | null {
  const value = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
  if (!value || typeof value.source !== 'string') return null;
  return {
    source: value.source,
    roundCrop: isPhotoCrop(value.roundCrop) ? value.roundCrop : undefined,
    roundSource: typeof value.roundSource === 'string' ? value.roundSource : undefined,
  };
}

// Record an authorized projection, or its absence, read in `generation`.
export function rememberPresentation(profileId: string, value: Presentation | null, generation: number) {
  const recorded: Presentation = value ?? { source: null };
  presentations.set(profileId, { generation, value: recorded });
  const keep = presentationKeys(recorded);
  for (const [key, owner] of owners) if (owner === profileId && !keep.includes(key)) evict(key);
}

// A refused download: forget everything known about this profile.
export function forgetProfile(profileId: string) {
  forgotten.set(profileId, (forgotten.get(profileId) ?? 0) + 1);
  presentations.delete(profileId);
  pendingPresentations.delete(profileId);
  for (const [key, owner] of owners) if (owner === profileId) evict(key);
}

// True once any projection of this profile was read in this session.
export function knowsProfile(profileId: string) { return presentations.has(profileId); }

export function verifiedPresentation(profileId: string): Presentation | null | undefined {
  const known = presentations.get(profileId);
  if (!known || known.generation !== photoGeneration() || !photoRevisionConfirmed()) return undefined;
  return known.value.source ? known.value : null;
}

// One projection read per profile and generation, shared by every caller.
export function readPresentation(profileId: string, read: () => PromiseLike<{ data: unknown; error: unknown; status: number }>): Promise<PresentationRead> {
  const generation = photoGeneration();
  const known = verifiedPresentation(profileId);
  if (known !== undefined) return Promise.resolve({ data: known, error: false, status: 200 });
  const pending = pendingPresentations.get(profileId);
  if (pending && pending.generation === generation) return pending.promise;
  const epoch = cacheEpoch;
  const promise = Promise.resolve(read()).then(({ data, error, status }): PresentationRead => {
    const value = error ? null : parsePresentation(data);
    // A transient failure is not a decision: nothing is recorded. Nor is a late
    // answer from an older generation, which must not replace a newer one.
    const newer = (presentations.get(profileId)?.generation ?? -1) > generation;
    if (!error && epoch === cacheEpoch && !newer) rememberPresentation(profileId, value, generation);
    return { data: value, error: Boolean(error), status };
  }).finally(() => {
    if (pendingPresentations.get(profileId)?.promise === promise) pendingPresentations.delete(profileId);
  });
  pendingPresentations.set(profileId, { generation, promise });
  return promise;
}

export function cachedPhoto(key: string): Blob | undefined {
  const blob = bytes.get(key);
  if (!blob) return undefined;
  // Refresh recency so the screen in use is the last to be evicted.
  bytes.delete(key); bytes.set(key, blob);
  return blob;
}

// Download an immutable image once; callers of the same photo generation share
// the transfer. A newer generation never joins an older transfer: it stops it
// and asks Storage again, so a refusal in between is always seen and a stalled
// transfer is replaced. A refusal (null) or a failure (rejection) is never cached.
export function loadPhoto(key: string, download: (signal: AbortSignal) => Promise<Blob | null>, profileId?: string): Promise<Blob | null> {
  const cached = cachedPhoto(key);
  if (cached) return Promise.resolve(cached);
  const generation = photoGeneration();
  const existing = downloads.get(key);
  if (existing?.generation === generation) return existing.request;
  existing?.controller.abort();
  const controller = new AbortController();
  const epoch = cacheEpoch;
  const profileEpoch = profileId ? forgotten.get(profileId) ?? 0 : 0;
  const request = download(controller.signal).then(blob => {
    const current = epoch === cacheEpoch && (!profileId || (forgotten.get(profileId) ?? 0) === profileEpoch);
    if (blob && current && allowed(profileId, key)) {
      bytes.set(key, blob);
      if (profileId) owners.set(key, profileId);
      while (bytes.size > MAX_ENTRIES) evict(bytes.keys().next().value!);
    }
    return blob;
  }).finally(() => {
    if (downloads.get(key)?.request === request) downloads.delete(key);
    releaseNext();
  });
  downloads.set(key, { generation, request, controller });
  return request;
}

const idleWaiters: Array<{ rank: number; wanted: () => boolean; resolve: () => void }> = [];
let releasing = false;
// Off-screen photos load nearest first, one at a time, and only while nothing
// else downloads: the photo being looked at keeps the whole connection. On a
// weak network that brings the first photo of the room sooner.
function releaseNext() {
  // A photo that started by coming on screen, or left the page, takes no turn.
  for (let index = idleWaiters.length - 1; index >= 0; index--) {
    if (!idleWaiters[index].wanted()) idleWaiters.splice(index, 1);
  }
  if (releasing || downloads.size || !idleWaiters.length) return;
  const nearest = idleWaiters.reduce((best, waiter, index) => waiter.rank < idleWaiters[best].rank ? index : best, 0);
  releasing = true;
  idleWaiters.splice(nearest, 1)[0].resolve();
  // Let the released caller start its download before releasing another.
  setTimeout(() => { releasing = false; releaseNext(); }, 100);
}
// Resolves when a nearby photo may start downloading, smallest `rank` (distance
// from the screen) first. `wanted` turns false when the caller no longer waits.
export function whenPhotoDownloadsIdle(rank = 0, wanted: () => boolean = () => true): Promise<void> {
  return new Promise(resolve => {
    idleWaiters.push({ rank, wanted, resolve });
    // A photo that came on screen in the same frame starts its download first.
    setTimeout(releaseNext, 100);
  });
}

export function clearPhotoCache() {
  cacheEpoch += 1;
  presentations.clear();
  pendingPresentations.clear();
  bytes.clear();
  owners.clear();
  downloads.clear();
  forgotten.clear();
  for (const waiter of idleWaiters.splice(0)) waiter.resolve();
}

export function photoCacheSize() { return bytes.size; }

if (typeof window !== 'undefined') window.addEventListener(PHOTO_RESET_EVENT, clearPhotoCache);
