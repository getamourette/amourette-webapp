export const PHOTO_REFRESH_EVENT = 'amourette-photo-refresh';
export const PHOTO_RESET_EVENT = 'amourette-photo-reset';
let generation = 0;
let retryRequested = false;
// The shared photo memory answers without asking the server only while the
// participant revision was confirmed recently: one and a half revision polls.
// A signal, a recovery or a failing revision read withdraws that trust (#640).
const REVISION_TRUST_MS = 45_000;
let revisionConfirmedAt: number | null = null;
export function confirmPhotoRevision() { revisionConfirmedAt = Date.now(); }
export function doubtPhotoRevision() { revisionConfirmedAt = null; }
export function photoRevisionConfirmed() { return revisionConfirmedAt !== null && Date.now() - revisionConfirmedAt < REVISION_TRUST_MS; }
export function photoGeneration() { return generation; }
export function requestPhotoRetry() { retryRequested = true; }
export function retryPhotosIfNeeded() {
  if (retryRequested) invalidatePhotos();
}
export function invalidatePhotos() {
  // A refresh retries every mounted consumer. Failures can request another
  // attempt on PhotoSync's next visible recovery tick, even at the same revision.
  retryRequested = false;
  generation += 1;
  window.dispatchEvent(new Event(PHOTO_REFRESH_EVENT));
}
