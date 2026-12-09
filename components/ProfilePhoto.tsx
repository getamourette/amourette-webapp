'use client';
import { useContext, useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { PHOTO_ROUND_BUCKET, samePhotoCrop, type PhotoCrop } from '@/lib/photo-upload';
import { forgetProfile, loadPhoto, parsePresentation, photoAssetKey, readPresentation, rememberPresentation, verifiedPresentation, whenPhotoDownloadsIdle, type PresentationRead } from '@/lib/photo-cache';
import { roundPhotoStyle } from './RoundPhoto';
import { photos } from '@/lib/photo-client';
import { downloadPhoto, PhotoReviewDownloads } from './PhotoReviewImages';
import { photoStoragePath } from '@/lib/photo-moderation';
import { PHOTO_REFRESH_EVENT, PHOTO_RESET_EVENT, photoGeneration, requestPhotoRetry } from '@/lib/usePhotoState';
function scrollParent(node: HTMLElement) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

// Ready a participant's round (or portrait) image before a screen needs it,
// through the same authorization read and shared cache as a mounted photo.
export function prefetchProfilePhoto(profileId: string, circular = true) {
  void readPresentation(profileId, () => photos.rpc('profile_photo_presentation', { p_profile: profileId })).then(({ data }) => {
    const round = circular && data?.roundSource;
    const bucket = round ? PHOTO_ROUND_BUCKET : 'profile-photos';
    const source = round ? data.roundSource : data?.source;
    const path = source ? photoStoragePath(source) : null;
    const key = photoAssetKey(bucket, source);
    return path && key ? loadPhoto(key, signal => downloadPhoto(path, bucket, signal), profileId) : null;
  }).catch(() => undefined);
}

// `placeholderSrc` (a local image of the same photo) is shown instead of the
// empty avatar while the stored image loads.
export function ProfilePhoto({ src, profileId, ownProfileSource = false, circular = false, roundCrop, roundPath, placeholderSrc, alt = '', ...props }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src?: string | null; profileId?: string; ownProfileSource?: boolean; circular?: boolean; roundCrop?: PhotoCrop; roundPath?: string; placeholderSrc?: string }) {
  const reviewDownload = useContext(PhotoReviewDownloads);
  type LoadedPhoto = { source: string | null | undefined; assetKey: string | null; url: string; blobUrl: string | null; roundCrop?: PhotoCrop; profileId?: string };
  const [loaded, setLoaded] = useState<LoadedPhoto | null>(null);
  const cached = useRef<LoadedPhoto | null>(null);
  const transfer = useRef<AbortController | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  // Release the previous bytes after React has committed their replacement.
  const displayedBlob = loaded?.blobUrl;
  useEffect(() => () => { if (displayedBlob) URL.revokeObjectURL(displayedBlob); }, [displayedBlob]);
  const element = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(props.loading !== 'lazy');
  useEffect(() => {
    if (inView || !element.current) return;
    // A photo on screen loads at once. The next ones in the same scroller (two
    // screens ahead) load once nothing else is downloading, so they never slow
    // the photo being looked at (#640).
    let disposed = false;
    const target = element.current;
    const start = () => { if (!disposed) setInView(true); };
    const visible = new IntersectionObserver(entries => {
      // A card only touching the screen edge is not on screen yet. The second
      // threshold reports the moment it really enters: with the default one a
      // card first seen touching the edge would never be reported again.
      if (entries.some(entry => entry.intersectionRatio > 0)) start();
    }, { threshold: [0, 0.01] });
    const near = new IntersectionObserver(entries => {
      const entry = entries.find(item => item.isIntersecting);
      if (entry) { near.disconnect(); void whenPhotoDownloadsIdle(Math.abs(entry.boundingClientRect.top), () => !disposed).then(start); }
    }, { root: scrollParent(target), rootMargin: '200% 0px' });
    visible.observe(target);
    near.observe(target);
    return () => { disposed = true; visible.disconnect(); near.disconnect(); };
  }, [inView]);
  const [epoch, setEpoch] = useState(photoGeneration);
  useEffect(() => {
    const changed = () => setEpoch(photoGeneration());
    const reset = () => {
      transfer.current?.abort();
      cached.current = null;
      setLoaded(null);
    };
    window.addEventListener(PHOTO_REFRESH_EVENT, changed);
    window.addEventListener(PHOTO_RESET_EVENT, reset);
    return () => {
      window.removeEventListener(PHOTO_REFRESH_EVENT, changed);
      window.removeEventListener(PHOTO_RESET_EVENT, reset);
    };
  }, []);
  useEffect(() => {
    if (!inView) return;
    const controller = new AbortController();
    transfer.current = controller;
    // A refresh can occur between the render and subscription of a new card.
    const generation = photoGeneration();
    const isCurrent = () => !controller.signal.aborted && generation === photoGeneration();
    const commit = (photo: LoadedPhoto | null) => {
      cached.current = photo;
      setLoaded(photo);
    };
    const usesPresentation = Boolean(profileId && (!ownProfileSource || circular));
    let blobUrl: string | null = null;
    void (async () => {
      try {
        let deniedSource: string | null = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          let source = src;
          let crop = roundCrop;
          let roundSource = circular ? roundPath : undefined;
          // The owner's profile query already returned this path. Storage still
          // checks authorization on every private download.
          if (profileId && usesPresentation) {
            // Start the expected image while its authorization is read; the
            // bytes are shown only if the projection names the same path.
            if (!deniedSource && verifiedPresentation(profileId) === undefined) {
              const guessBucket = circular ? PHOTO_ROUND_BUCKET : 'profile-photos';
              const guess = circular ? roundPath : src;
              const guessPath = guess ? photoStoragePath(guess) : null;
              const guessKey = photoAssetKey(guessBucket, guess);
              // A failed early download asks for a retry at once, as the main path
              // would: its projection read may fail with it and return first. One
              // stopped by a newer generation is already being retried.
              if (guessPath && guessKey) void loadPhoto(guessKey, signal => downloadPhoto(guessPath, guessBucket, signal), profileId).catch(() => { if (generation === photoGeneration()) requestPhotoRetry(); });
            }
            const query = () => photos.rpc('profile_photo_presentation', { p_profile: profileId });
            const recheckPresentation = async (): Promise<PresentationRead> => {
              // A refused download: read a fresh projection, bounded in time.
              forgetProfile(profileId);
              const generationAtRead = photoGeneration();
              const recheck = new AbortController();
              const abort = () => recheck.abort();
              controller.signal.addEventListener('abort', abort, { once: true });
              const timeout = setTimeout(abort, 5000);
              try {
                const { data, error, status } = await query().abortSignal(recheck.signal);
                const value = error ? null : parsePresentation(data);
                if (!error) rememberPresentation(profileId, value, generationAtRead);
                return { data: value, error: Boolean(error), status };
              } finally {
                clearTimeout(timeout);
                controller.signal.removeEventListener('abort', abort);
              }
            };
            const read: PresentationRead = deniedSource ? await recheckPresentation() : await readPresentation(profileId, query);
            const { data: presentation, error, status } = read;
            if (!isCurrent()) return;
            if (error && (status === 0 || status === 408 || status === 429 || status >= 500)) {
              requestPhotoRetry();
              if (deniedSource) commit(null);
              return;
            }
            source = presentation?.source ?? null;
            crop = presentation?.roundCrop;
            roundSource = circular ? presentation?.roundSource : undefined;
          }
          if (!source) { if (isCurrent()) commit(null); return; }
          if (roundSource) { source = roundSource; crop = undefined; }
          // A refused old path may have been superseded between projection and
          // download. Only a fresh, different authorized path can replace it.
          if (source === deniedSource) { commit(null); return; }
          const path = photoStoragePath(source);
          const bucket = roundSource ? PHOTO_ROUND_BUCKET : 'profile-photos';
          const assetKey = path ? `${bucket}/${path}` : null;
          const previous = cached.current;
          // The projection just authorized this immutable path for this profile:
          // keep the displayed image and its URL instead of decoding it again.
          if (usesPresentation && assetKey && previous?.assetKey === assetKey && previous.profileId === profileId) {
            if (previous.source !== src || (crop && previous.roundCrop ? !samePhotoCrop(crop, previous.roundCrop) : crop !== previous.roundCrop)) {
              commit({ ...previous, source: src, roundCrop: crop });
            }
            return;
          }
          let url = source;
          if (path) {
            const data = await (reviewDownload && !profileId && !roundSource
              ? reviewDownload(path, epoch)
              : usesPresentation && profileId && assetKey
                // Shared across screens; a refusal or failure is never kept.
                ? loadPhoto(assetKey, signal => downloadPhoto(path, bucket, signal), profileId)
                : downloadPhoto(path, bucket, controller.signal)).catch(() => undefined);
            if (!isCurrent()) return;
            if (data === undefined) {
              requestPhotoRetry();
              if (!profileId || deniedSource) commit(null);
              return;
            }
            if (!data) {
              if (attempt === 0 && usesPresentation && profileId) {
                deniedSource = source;
                continue;
              }
              commit(null); return;
            }
            blobUrl = URL.createObjectURL(data); url = blobUrl;
          }
          // Decode off-screen so a changed source never replaces a ready image
          // with an image whose bytes have not been decoded yet.
          const image = new Image();
          image.src = url;
          await image.decode();
          if (isCurrent()) {
            commit({ source: src, assetKey, url, blobUrl, profileId, roundCrop: crop });
            blobUrl = null; // The committed state now owns this URL.
          }
          return;
        }
      } catch {
        if (isCurrent()) commit(null);
      } finally {
        // A superseded/unmounted request must not leak or publish its bytes.
        if (blobUrl) URL.revokeObjectURL(blobUrl);
      }
    })();
    return () => controller.abort();
  }, [src, profileId, ownProfileSource, circular, roundCrop, roundPath, epoch, inView, reviewDownload]);
  // A refresh is a request to check access, not evidence that access was revoked.
  // Retain only this profile's image; explicit removal still clears immediately.
  const sameSource = profileId ? src !== null : loaded?.source === src;
  const url = sameSource && loaded?.profileId === profileId && loaded?.url !== failedUrl ? loaded?.url : null;
  // eslint-disable-next-line @next/next/no-img-element
  if (!url && placeholderSrc && src) return <img {...props} ref={node => { element.current = node; }} src={placeholderSrc} alt={alt} />;
  if (!url) return <span ref={node => { element.current = node; }} role="img" aria-label={alt || 'Profile photo unavailable'} className={`inline-flex shrink-0 items-center justify-center bg-taupe/20 text-taupe ${props.className ?? ''}`} style={props.style}><svg viewBox="0 0 24 24" className="h-2/3 max-h-24 w-2/3" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3Z"/></svg></span>;
  const failed = () => {
    if (cached.current?.url === url) cached.current = null;
    setFailedUrl(url);
  };
  if (circular && loaded?.roundCrop) return <span ref={node => { element.current = node; }} className={`relative inline-block shrink-0 overflow-hidden rounded-full ${props.className ?? ''}`} style={props.style}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img {...props} className="" style={roundPhotoStyle(loaded.roundCrop)} src={url} alt={alt} onError={failed} />
  </span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} ref={node => { element.current = node; }} src={url} alt={alt} onError={failed} />;
}
