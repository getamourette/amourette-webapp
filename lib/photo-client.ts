import { supabase } from './supabase';
import { PHOTO_STAGING_BUCKET, MAX_PHOTO_OUTPUT_BYTES, PHOTO_SAVE_TIMEOUT_MS, PHOTO_SESSION_TIMEOUT_MS, PHOTO_TICKET_TIMEOUT_MS,
  isPhotoType, isPhotoCrop, photoUploadTimeoutMs, type PhotoCrop } from './photo-upload';
import { isHeicType } from './heic';
import { photoMeasure } from './photo-performance';
import { optimizePhotoUpload, reencodePhoto } from './optimize-photo-upload';
export const photos = supabase;
async function requirePhotoResponse(response: Response) {
  if (response.ok) return;
  const details: unknown = await response.json().catch(() => null);
  const error = typeof details === 'object' && details !== null && 'error' in details ? details.error : null;
  throw new Error(response.status === 409 ? 'stale' : error === 'source_missing' ? 'source_missing' : error === 'upload_missing' ? 'upload_missing' : response.status === 503 && error === 'converter_busy' ? 'busy' : response.status === 422 ? 'rejected' : error === 'precheck_failed' ? 'review' : error === 'crop_too_large' ? 'crop_too_large' : error === 'bio_too_long' ? 'bio_too_long' : error === 'unsupported_heic' ? 'unsupported_heic' : error === 'heic_too_large' ? 'heic_too_large' : response.status === 400 && error === 'invalid_photo' ? 'invalid_photo' : 'upload');
}

// #278: the server's stored conversion of each HEIC selection, by original file.
const convertedSources = new WeakMap<File, { ticket: string; usableUntil: number }>();

export async function preparePhotoPreview(file: File, signal?: AbortSignal, nativeSize?: { width: number; height: number }): Promise<Blob> {
  if (!isHeicType(file.type)) return file;
  const started = performance.now();
  const { data: { session } } = await supabase.auth.getSession();
  signal?.throwIfAborted();
  if (!session) throw new Error('Session expired');
  const headers = { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' };
  const permission = await fetch('/api/profile-photo/prepare', {
    method: 'POST', headers, signal, body: JSON.stringify({ type: file.type, size: file.size }),
  });
  await requirePhotoResponse(permission);
  const upload: { path: string; token: string; ticket: string } = await permission.json();
  photoMeasure('prepare.permission', started);
  signal?.throwIfAborted();
  const uploadStarted = performance.now();
  const { error } = await supabase.storage.from(PHOTO_STAGING_BUCKET).uploadToSignedUrl(upload.path, upload.token, file, { contentType: file.type });
  // An in-flight Storage upload may finish after cancellation. Its private
  // abandoned object expires through the existing staging collector.
  signal?.throwIfAborted();
  if (error) throw new Error('upload');
  photoMeasure('prepare.upload', uploadStarted, { bytes: file.size });
  const conversionStarted = performance.now();
  const response = await fetch('/api/profile-photo/prepare', { method: 'POST', headers, signal, body: JSON.stringify({ ticket: upload.ticket }) });
  photoMeasure('prepare.headers', conversionStarted, { serverTiming: response.headers.get('Server-Timing') ?? '', firstProcessRequest: response.headers.get('X-Photo-Process-First-Request') ?? '' });
  await requirePhotoResponse(response);
  if (response.headers.get('content-type') !== 'image/png' || !response.body) throw new Error('upload');
  const sourceTicket = response.headers.get('X-Photo-Source-Ticket');
  // Kept briefly under the server's 10-minute limit, so a save never races it.
  if (sourceTicket) convertedSources.set(file, { ticket: sourceTicket, usableUntil: Date.now() + 8 * 60_000 });
  // A native HEIC preview is display-only. Wait for the same strict server
  // conversion before accepting it, and require matching oriented dimensions.
  // Older servers or different native orientation fall back to the full PNG.
  if (nativeSize && response.headers.get('X-Photo-Width') === String(nativeSize.width) &&
      response.headers.get('X-Photo-Height') === String(nativeSize.height)) {
    await response.body.cancel();
    signal?.throwIfAborted();
    photoMeasure('prepare.native-validation', started);
    return file;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = []; let size = 0;
  const downloadStarted = performance.now();
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PHOTO_OUTPUT_BYTES) throw new Error('heic_too_large');
      chunks.push(new Uint8Array(value));
    }
    if (!size) throw new Error('upload');
    photoMeasure('prepare.download', downloadStarted, { bytes: size });
    const blobStarted = performance.now();
    const blob = new Blob(chunks, { type: 'image/png' });
    photoMeasure('prepare.blob', blobStarted);
    return blob;
  } finally { await reader.cancel().catch(() => undefined); }
}
// Pauses before each new attempt when the server's photo converter is busy.
// The staged upload stays on the server, so a retry sends only the ticket (#485).
export const BUSY_RETRY_DELAYS_MS = [2000, 4000, 8000];

// A weak mobile network can stall a step or lose its answer with no error: the
// save waited forever on "Saving…". Each step races its limit and reports
// `network`; a fetch is also aborted. A promise that takes no signal (session,
// Storage upload) is abandoned, never awaited past the limit.
async function withinLimit<T>(timeoutMs: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error('network')); }, timeoutMs);
  });
  try {
    return await Promise.race([run(controller.signal), expired]);
  } catch (error) {
    // fetch reports a dropped connection as a TypeError.
    throw controller.signal.aborted || error instanceof TypeError ? new Error('network') : error;
  } finally { clearTimeout(timer); }
}

async function photoSession() {
  const { data: { session } } = await withinLimit(PHOTO_SESSION_TIMEOUT_MS, () => supabase.auth.getSession());
  if (!session) throw new Error('Session expired');
  return { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' };
}

// The last staged upload of each selected file and command. A retry after a
// timeout or a lost answer sends its ticket again instead of uploading again
// and claiming another ticket. Kept under the ticket's ten-minute limit.
const stagedUploads = new WeakMap<File, { command: string; ticket: string; usableUntil: number }>();

// The server refuses a file with the slightest damage, which the phone displays
// without a word. Sending it again can never work: send what the guest sees, one
// time, as a new JPEG. The server validates that one just as strictly (#672).
export async function submitPhoto(file: File, revision: number, profile?: Record<string, unknown>, crop?: PhotoCrop, roundSourceCrop?: PhotoCrop,
  onRetry?: (reason: 'busy' | 'network') => void) {
  try {
    return await submitPhotoFile(file, revision, profile, crop, roundSourceCrop, onRetry);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'invalid_photo') throw error;
    const visible = await reencodePhoto(file, roundSourceCrop);
    if (!visible) throw error;
    return submitPhotoFile(visible.file, revision, profile, crop, visible.roundSourceCrop, onRetry);
  }
}

async function submitPhotoFile(file: File, revision: number, profile?: Record<string, unknown>, crop?: PhotoCrop, roundSourceCrop?: PhotoCrop,
  onRetry?: (reason: 'busy' | 'network') => void) {
  const headers = await photoSession();
  const converted = convertedSources.get(file);
  if (converted && converted.usableUntil > Date.now()) {
    // A HEIC already converted at selection: send only the reference (#278).
    const body = JSON.stringify({ source: converted.ticket, revision, profile, crop, roundSourceCrop });
    try {
      return await postWithRetry(headers, body, onRetry);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'source_missing') throw error;
      convertedSources.delete(file);
    }
  }
  const command = JSON.stringify([revision, profile ?? null, crop ?? null, roundSourceCrop ?? null]);
  const staged = stagedUploads.get(file);
  if (staged && staged.command === command && staged.usableUntil > Date.now()) {
    try {
      return await finalizeStaged(file, headers, staged.ticket, onRetry);
    } catch (error) {
      // The earlier upload never landed: upload again below.
      if (!(error instanceof Error) || error.message !== 'upload_missing') throw error;
    }
  }
  const optimized = await optimizePhotoUpload(file, roundSourceCrop);
  const permission = await withinLimit(PHOTO_TICKET_TIMEOUT_MS, async signal => {
    const response = await fetch('/api/profile-photo/upload', {
      method: 'POST', headers, signal, body: JSON.stringify({ type: optimized.file.type, size: optimized.file.size, revision, profile, crop, roundSourceCrop: optimized.roundSourceCrop }),
    });
    await requirePhotoResponse(response);
    return response.json() as Promise<{ path: string; token: string; ticket: string }>;
  });
  // Remembered before the upload: its bytes may land even if its answer is lost.
  stagedUploads.set(file, { command, ticket: permission.ticket, usableUntil: Date.now() + 8 * 60_000 });
  const { error } = await withinLimit(photoUploadTimeoutMs(optimized.file.size), () =>
    supabase.storage.from(PHOTO_STAGING_BUCKET).uploadToSignedUrl(permission.path, permission.token, optimized.file, { contentType: optimized.file.type }));
  if (error) {
    // Storage answered with a refusal: that ticket is spent. With no answer
    // (dropped connection) the bytes may have landed: keep it for the retry.
    if (typeof (error as { status?: unknown }).status !== 'number') throw new Error('network');
    stagedUploads.delete(file);
    throw new Error('upload');
  }
  await finalizeStaged(file, headers, permission.ticket, onRetry);
}

async function finalizeStaged(file: File, headers: Record<string, string>, ticket: string, onRetry?: (reason: 'busy' | 'network') => void) {
  try {
    await postWithRetry(headers, JSON.stringify({ ticket }), onRetry);
    stagedUploads.delete(file);
  } catch (error) {
    // The server keeps the staged file on a busy converter and never saw a
    // timed-out request; every other answer used or removed it.
    if (!(error instanceof Error) || !['busy', 'network'].includes(error.message)) stagedUploads.delete(file);
    throw error;
  }
}

async function postWithRetry(headers: Record<string, string>, body: string, onRetry?: (reason: 'busy' | 'network') => void) {
  let lost = false;
  for (let attempt = 0; ; attempt++) {
    try {
      return await withinLimit(PHOTO_SAVE_TIMEOUT_MS, async signal =>
        requirePhotoResponse(await fetch('/api/profile-photo', { method: 'POST', headers, body, signal })));
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (error.message === 'network' && !lost) {
        // One automatic retry of the same command: the server checks the
        // revision under lock, so a repeat can never publish twice.
        lost = true;
        onRetry?.('network');
        continue;
      }
      // After a lost answer the first request may have published (revision
      // moved, staged file used). The caller checks, as for a stale save.
      if (lost && (error.message === 'stale' || error.message === 'upload_missing')) throw new Error('stale');
      if (error.message !== 'busy' || attempt >= BUSY_RETRY_DELAYS_MS.length) throw error;
      onRetry?.('busy');
      await new Promise(resolve => setTimeout(resolve, BUSY_RETRY_DELAYS_MS[attempt]));
    }
  }
}

export async function recropPhoto(version: string, revision: number, crop: PhotoCrop, roundSourceCrop?: PhotoCrop) {
  const headers = await photoSession();
  await withinLimit(PHOTO_SAVE_TIMEOUT_MS, async signal => requirePhotoResponse(await fetch('/api/profile-photo', { method: 'POST',
    headers, signal, body: JSON.stringify({ version, revision, crop, roundSourceCrop }),
  })));
}
export async function loadPhotoSource(version: string, revision: number, signal?: AbortSignal) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Session expired');
  const response = await fetch(`/api/profile-photo/source?version=${encodeURIComponent(version)}&revision=${revision}`, {
    headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store', signal,
  });
  await requirePhotoResponse(response);
  const blob = await response.blob();
  if (!isPhotoType(blob.type) || !blob.size || blob.size > MAX_PHOTO_OUTPUT_BYTES) throw new Error("upload");
  const crop: unknown = JSON.parse(response.headers.get('X-Photo-Crop') ?? 'null');
  const roundCrop: unknown = JSON.parse(response.headers.get('X-Photo-Round-Source-Crop') ?? 'null');
  return { file: new File([blob], 'photo', { type: blob.type }),
    crop: isPhotoCrop(crop) ? crop : undefined, roundCrop: isPhotoCrop(roundCrop) ? roundCrop : undefined,
    legacy: response.headers.get('X-Photo-Legacy') === 'true' };
}
