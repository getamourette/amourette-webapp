"use client";

import { LegalLinks } from "@/components/LegalLinks";

import { TextCorrectionStatus } from '@/components/TextCorrectionStatus';
import { OwnerProfileReview } from '@/components/OwnerProfileReview';
import { FocusedCorrections } from './FocusedCorrections';
import { useProfileReview } from '@/lib/useProfileReview';
import { CorrectionCard } from './CorrectionCard';
import { correctionStrings } from '@/lib/correction-strings';
import { profileReviewStrings } from '@/lib/profile-review-strings';
import { REVIEW_FIELDS, type ReviewField } from '@/lib/profile-review';
import { useTextCorrections } from '@/lib/useTextCorrections';
import { textModerationStrings } from '@/lib/text-moderation-strings';
import { BioCorrection } from './BioCorrection';
import { PhotoSection } from "./PhotoSection";
import { invalidatePhotos, usePhotoState } from "@/lib/usePhotoState";
import { MAX_PHOTO_SOURCE_BYTES, type PhotoCrop } from "@/lib/photo-upload";
import { submitPhoto, recropPhoto, loadPhotoSource, preparePhotoPreview } from "@/lib/photo-client";
import { isHeicType } from '@/lib/heic';
import { readSelectedPhoto } from '@/lib/photo-selection';
import { MAX_PHOTO_PIXELS, photoPixelCount } from '@/lib/photo-dimensions';
import { photoMeasure } from '@/lib/photo-performance';
import { isGender, isInterestedIn } from "@/lib/profile";
import { bioValidation, isBioLengthError, isVenueSlug, isValidText, isUuid } from "@/lib/input-validation";

import { BrandLogo } from "@/app/BrandLogo";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { ensureAnonSession } from "@/lib/auth";
import {
  FIRST_NAME_MAX_LENGTH,
  PROFILE_BIO_MAX_LENGTH,
  type Gender,
} from "@/lib/profile";
import { browserLocale, t } from "@/lib/strings";
import { preferredLocale, useBrowserLocale, useDocumentLanguage } from "@/lib/useLocale";
import { LanguageSelector } from "@/app/LanguageSelector";
import { AgeGate, type ProfileFormHandlers, type ProfileFormState } from "./fields";
import { OnboardingWizard } from "./OnboardingWizard";
import { NameCorrection } from "./NameCorrection";
import { MatchingPreferences } from "./MatchingPreferences";
import { MATCHING_CONSENT_VERSION } from "@/lib/matching-consent";
import { matchingConsentStrings } from "@/lib/matching-consent-strings";
import { profileEditStrings } from "@/lib/profile-edit-strings";
import { ProfileEditor } from "./ProfileEditor";
import { PhotoCropper, cropPreview, roundPreview, releasePhotoPreview, nativePhotoPreview } from "./PhotoCropper";
import { PhotoCropLoading } from "./PhotoCropLoading";

import { createParticipantRefresh, PARTICIPANT_EVENT, participantGeneration } from '@/lib/participant-refresh';
import {
  clearDraft,
  clearPhotoDraft,
  loadOnboardingDrafts,
  saveDraft,
  savePhotoDraft,
} from "./draft";

const MAX_PROFILE_PHOTO_BYTES = MAX_PHOTO_SOURCE_BYTES;
// Longest wait on the logo for a HEIC draft the browser cannot preview itself.
const PHOTO_RESTORE_LIMIT_MS = 30_000;
const ALLOWED_PROFILE_PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

type PhotoCandidate = {
  file: File; blob: Blob; url: string; crop?: PhotoCrop; roundCrop?: PhotoCrop;
  saved?: { version: string; revision: number; legacy: boolean };
  validating?: boolean; preparationError?: string;
};

export default function ProfileForm({ requestedVenueSlug, requestedEditMode, requestedCorrection }: {
  requestedVenueSlug: string | null; requestedEditMode: boolean; requestedCorrection: string | null;
}) {
  const router = useRouter();
  const entryCorrection = useRef(requestedCorrection).current;
  // Pre-venue page: no venue yet, so fall back to the browser language
  // (resolved after mount to avoid an SSR hydration mismatch).
  const locale = useBrowserLocale();
  const s = t[locale].profile;
  useDocumentLanguage(locale);
  const genderLabels = t[locale].genders;

  const [userId, setUserId] = useState<string | null>(null);
  const photoState = usePhotoState(userId);
  const textCorrections = useTextCorrections(userId);
  const profileReview = useProfileReview(userId);
  const bioCorrection = textCorrections.rows.find(row => row.field === 'bio' && row.required);
  const [firstName, setFirstName] = useState("");
  const [bio, setBio] = useState("");
  const [bioError, setBioError] = useState("");
  const [gender, setGender] = useState<Gender | "">("");
  const [interestedIn, setInterestedIn] = useState<Gender[]>([]);
  const [photoCrop, setPhotoCrop] = useState<PhotoCrop | undefined>();
  const [roundCrop, setRoundCrop] = useState<PhotoCrop>();
  const [recrop, setRecrop] = useState<{ version: string; revision: number; legacy: boolean } | null>(null);
  const [openingCrop, setOpeningCrop] = useState(false);
  const [sourceError, setSourceError] = useState('');
  const sourceRequest = useRef<{ controller: AbortController; saved: boolean } | null>(null);
  const nativeCandidate = useRef<{ url: string; previous: PhotoCandidate | null } | null>(null);
  const preparedPreview = useRef<{ file: File; blob: Blob; url: string; preparedAt: number; saved?: boolean } | null>(null);
  // Native URL of a restored HEIC draft whose server check is still running:
  // its cropper stays read-only until then, as at selection.
  const restoreValidation = useRef<string | null>(null);
  const clearPreparedPreview = useCallback(() => {
    if (preparedPreview.current) releasePhotoPreview(preparedPreview.current.url);
    preparedPreview.current = null;
  }, []);
  useEffect(() => () => {
    sourceRequest.current?.controller.abort();
    if (nativeCandidate.current?.previous) releasePhotoPreview(nativeCandidate.current.previous.url);
    nativeCandidate.current = null;
    clearPreparedPreview();
  }, [clearPreparedPreview]);
  const cropTrigger = useRef<HTMLButtonElement | null>(null);
  // One private original for this mounted page, separate from the dirty draft.
  const sourceCache = useRef<{
    owner: string; version: string; revision: number;
    source: Awaited<ReturnType<typeof loadPhotoSource>>; url: string;
  } | null>(null);
  const clearSourceCache = useCallback(() => {
    if (sourceCache.current && sourceCache.current.url !== preparedPreview.current?.url) releasePhotoPreview(sourceCache.current.url);
    sourceCache.current = null;
  }, []);
  const savedPhotoVersion = photoState.state?.pending_id ?? photoState.state?.displayed_id;
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoToCrop, setPhotoToCrop] = useState<PhotoCandidate | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [roundPreviewUrl, setRoundPreviewUrl] = useState("");
  useEffect(() => () => { if (roundPreviewUrl) URL.revokeObjectURL(roundPreviewUrl); }, [roundPreviewUrl]);
  const ownedPreviewUrl = useRef("");
  // The accepted local preview stays on screen until the stored photo is ready (#640).
  // It belongs to the version the save created: the first one that replaces the
  // version shown before the save. A cancelled or refused submission brings back
  // another version, which never shows this preview.
  const [savedPreview, setSavedPreview] = useState<{ url: string; before?: string | null; version?: string } | null>(null);
  useEffect(() => () => { if (savedPreview?.url) URL.revokeObjectURL(savedPreview.url); }, [savedPreview?.url]);
  if (savedPreview && !savedPreview.version && savedPhotoVersion && savedPhotoVersion !== savedPreview.before) {
    setSavedPreview({ ...savedPreview, version: savedPhotoVersion });
  }
  const savedPreviewUrl = savedPreview?.version && savedPreview.version === savedPhotoVersion ? savedPreview.url : "";
  const [adultConfirmed, setAdultConfirmed] = useState(false);
  // Never restore agreement from a browser draft. Changing the displayed
  // language requires accepting that language's exact versioned wording.
  const [consentLocale, setConsentLocale] = useState<typeof locale | null>(null);
  const matchingConsent = consentLocale === locale;
  // Onboarding is a guided wizard; the step index persists in the draft so a
  // returning user resumes where they stopped.
  const [step, setStep] = useState(0);
  const [resumed, setResumed] = useState(false);
  // existingProfile: has a profile row but never confirmed age (age-gate-only
  // screen). editMode: updating a complete profile. loading: initial checks.
  const [existingProfile, setExistingProfile] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [restoringPhoto, setRestoringPhoto] = useState(false);
  // A failed read at load never counts as "no profile" (#486): it shows a retry
  // screen instead of the empty onboarding wizard.
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // Baseline captured when edit mode loads, so the editor can warn on leaving
  // with unsaved changes (#102). Null until an existing profile is loaded.
  const [editBaseline, setEditBaseline] = useState<{
    bio: string;
  } | null>(null);
  const [targetVenueSlug, setTargetVenueSlug] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [saving, setSaving] = useState(false);
  const [bioSaving, setBioSaving] = useState(false);
  const [nameDirty, setNameDirty] = useState(false);
  const [preferencesDirty, setPreferencesDirty] = useState(false);
  const [preferencesBusy, setPreferencesBusy] = useState(false);
  const [focusedMode, setFocusedMode] = useState(true);
  const [focusedField, setFocusedField] = useState<ReviewField | null>(null);
  const [returnFlow, setReturnFlow] = useState(false);
  const [returnError, setReturnError] = useState(false);
  const [returnAttempt, setReturnAttempt] = useState(0);
  if (focusedMode && profileReview.review && !returnFlow) setReturnFlow(true);
  const reviewLoading = editMode && focusedMode && (!profileReview.loaded || returnFlow && !profileReview.review);
  const waiting = loading || reviewLoading;
  // A fast load paints only the night background: the loading screen flashed on
  // every navigation into the correction, so it appears only when the wait is real.
  const [slowWait, setSlowWait] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setSlowWait(true), 700);
    return () => { window.clearTimeout(timer); setSlowWait(false); };
  }, [waiting]);
  const backHref = targetVenueSlug ? `/v/${targetVenueSlug}` : "/";
  function setCorrectionMode(enabled: boolean) {
    const url = new URL(window.location.href);
    url.searchParams.set('correction', enabled ? '1' : '0');
    url.hash = '';
    window.history.pushState(null, '', `${url.pathname}${url.search}`);
    setFocusedMode(enabled);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (loading || !editMode) return;
    const open = () => {
      const field = REVIEW_FIELDS.find(field => window.location.hash === `#profile-review-${field}`) ?? null;
      const correction = new URLSearchParams(window.location.search).get('correction') ?? requestedCorrection;
      setFocusedField(field);
      setFocusedMode(Boolean(field) || correction !== '0');
      if (field || correction === '1') setReturnFlow(true);
    };
    open(); window.addEventListener('hashchange', open);
    window.addEventListener('popstate', open);
    return () => { window.removeEventListener('hashchange', open); window.removeEventListener('popstate', open); };
  }, [loading, editMode, requestedCorrection]);
  useEffect(() => {
    if (loading || !editMode || !focusedMode || !profileReview.review) return;
    // Keep the return intent in the existing correction URL, so approval that
    // happened while this tab was closed cannot reopen the ordinary editor.
    const url = new URL(window.location.href);
    if (url.searchParams.get('correction') !== '1') {
      url.searchParams.set('correction', '1');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [loading, editMode, focusedMode, profileReview.review]);
  useEffect(() => {
    if (loading || !editMode || !focusedMode || !returnFlow || !userId || !profileReview.confirmed || profileReview.review) return;
    const controller = new AbortController();
    void (async () => {
      try {
        // A correction return resumes existing attendance only. The room still
        // owns expiry, closure, ejection and all ordinary access decisions.
        let query = supabase.from('presence').select('venue_night_id,venues!inner(slug)')
          .eq('profile_id', userId).order('checked_in_at', { ascending: false }).limit(1);
        if (targetVenueSlug) query = query.eq('venues.slug', targetVenueSlug);
        const { data, error } = await query.abortSignal(controller.signal).maybeSingle();
        if (controller.signal.aborted) return;
        if (error) throw error;
        if (!data) { router.replace('/'); return; }
        if (!isUuid(data.venue_night_id) || !isVenueSlug(data.venues.slug)) throw new Error('Invalid return destination');
        router.replace(`/v/${data.venues.slug}?reviewNight=${encodeURIComponent(data.venue_night_id)}`);
      } catch { if (!controller.signal.aborted) setReturnError(true); }
    })();
    return () => controller.abort();
  }, [loading, editMode, focusedMode, returnFlow, userId, profileReview.confirmed, profileReview.review, targetVenueSlug, returnAttempt, router]);
  const editorSnapshot = useRef({ bio, editBaseline, saving });
  useEffect(() => { editorSnapshot.current = { bio, editBaseline, saving }; }, [bio, editBaseline, saving]);
  useEffect(() => {
    if (!editMode || !userId) return;
    const refresh = createParticipantRefresh(async (signal, current) => {
      if (document.visibilityState !== 'visible') return true;
      if (editorSnapshot.current.saving) return false;
      const generation = participantGeneration();
      const { data, error } = await supabase.from('profiles').select('first_name,bio').eq('id',userId).abortSignal(signal).maybeSingle();
      if (!current() || generation !== participantGeneration() || editorSnapshot.current.saving) return false;
      if (error || !data) return false;
      const snapshot = editorSnapshot.current;
      const dirty = snapshot.editBaseline !== null && snapshot.bio.trim() !== snapshot.editBaseline.bio;
      setFirstName(data.first_name ?? '');
      if (!dirty) setBio(data.bio ?? '');
      setEditBaseline({ bio: data.bio ?? '' });
      return true;
    });
    const changed = () => { void refresh.request(); };
    window.addEventListener(PARTICIPANT_EVENT, changed);
    changed();
    return () => { refresh.dispose(); window.removeEventListener(PARTICIPANT_EVENT, changed); };
  }, [editMode, userId]);

  useEffect(() => {
    function clearSource() {
      clearSourceCache();
      clearPreparedPreview();
      sourceRequest.current?.controller.abort();
      sourceRequest.current = null;
      setOpeningCrop(false);
      setSourceError('');
      setPhotoToCrop(null);
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session || (userId && session.user.id !== userId)) clearSource();
    });
    // Resolving the initial owner replaces this subscription. It must not revoke
    // the source a concurrent IndexedDB restore has just prepared for that owner.
    // Page unmount and actual account/revision changes own cache disposal.
    return () => { subscription.unsubscribe(); };
  }, [userId, clearSourceCache, clearPreparedPreview]);

  useEffect(() => () => {
    // Saved source access changes with its revision; local selections do not.
    clearSourceCache();
    if (preparedPreview.current?.saved) clearPreparedPreview();
    if (sourceRequest.current?.saved) {
      sourceRequest.current.controller.abort();
      sourceRequest.current = null;
      setOpeningCrop(false);
      setSourceError('');
    }
    setPhotoToCrop(current => current?.saved ? null : current);
  }, [savedPhotoVersion, photoState.state?.revision, clearSourceCache, clearPreparedPreview]);

  // Ensure a session, resolve the venue, and pick the mode (edit / age-gate /
  // create). Create mode restores the localStorage draft so an interrupted
  // onboarding resumes instead of starting over.
  useEffect(() => {
    let active = true;
    const restoreRequest = new AbortController();
    (async () => {
      try {
        const user = await ensureAnonSession();
        if (!active) return;
        setUserId(user.id);

        let nextPath = "/";
        if (requestedVenueSlug && isVenueSlug(requestedVenueSlug)) {
          const { data: venueRow, error: venueError } = await supabase
            .rpc("venue_by_slug", { p_slug: requestedVenueSlug })
            .maybeSingle();
          if (venueError) throw venueError;
          if (!active) return;
          if (venueRow) {
            nextPath = `/v/${venueRow.slug}`;
            setTargetVenueSlug(venueRow.slug);
          }
        }

        // Edit mode: pre-fill the full profile and stay on the editor (no
        // redirect). Falls back to the creation flow if there is nothing yet.
        if (requestedEditMode) {
          const { data: existing, error: existingError } = await supabase
            .rpc("get_my_profile")
            .maybeSingle();
          if (existingError) throw existingError;
          if (!active) return;
          if (existing) {
            setEditMode(true);
            const correction = entryCorrection;
            setFocusedMode(correction !== '0');
            setReturnFlow(correction === '1' || REVIEW_FIELDS.some(field => window.location.hash === `#profile-review-${field}`));
            setFirstName(existing.first_name ?? '');
            setBio(existing.bio ?? "");
            // Preference values belong only to the consent-aware editor, whose
            // mounted draft is discarded when consent is withdrawn.
            setPreviewUrl("");
            setAdultConfirmed(true);
            setEditBaseline({
              bio: existing.bio ?? "",
            });
            setLoading(false);
            return;
          }
        }

        const { data, error: profileError } = await supabase
          .from("profiles")
          .select("id")
          .eq("id", user.id)
          .maybeSingle();
        if (profileError) throw profileError;
        if (!active) return;
        if (data) {
          const { data: privateProfile, error: privateError } = await supabase
            .from("profile_private")
            .select("adult_confirmed_at")
            .eq("id", user.id)
            .maybeSingle();
          if (privateError) throw privateError;
          if (!active) return;
          if (privateProfile?.adult_confirmed_at) {
            router.replace(nextPath);
            return;
          }
          // Profile exists but age never confirmed: age-gate-only screen.
          setExistingProfile(true);
          setLoading(false);
          return;
        }

        // Fresh onboarding: restore scalar answers and the short-lived local
        // photo, then resume only as far as the restored fields permit. A draft
        // older than 24 hours since its last edit is cleared instead (#286).
        const { draft, photo: restoredPhoto } = await loadOnboardingDrafts(user.id);
        if (!active) return;
        let validPhoto =
          restoredPhoto !== null &&
          ALLOWED_PROFILE_PHOTO_TYPES.has(restoredPhoto.file.type) &&
          restoredPhoto.file.size <= MAX_PROFILE_PHOTO_BYTES;
        if (restoredPhoto && !validPhoto) void clearPhotoDraft(user.id);
        if (validPhoto && restoredPhoto) {
          let sourceUrl: string | undefined;
          const { file } = restoredPhoto;
          const showRestored = async (blob: Blob, url: string) => {
            preparedPreview.current = { file, blob, url, preparedAt: performance.now() };
            const preview = restoredPhoto.crop ? await cropPreview(url, restoredPhoto.crop) : null;
            const restoredRound = await roundPreview(url, restoredPhoto.roundSourceCrop);
            if (!active) return;
            setRoundPreviewUrl(URL.createObjectURL(restoredRound.blob));
            const restoredPreviewUrl = preview ? URL.createObjectURL(preview) : url;
            if (ownedPreviewUrl.current) URL.revokeObjectURL(ownedPreviewUrl.current);
            ownedPreviewUrl.current = restoredPreviewUrl === url ? "" : restoredPreviewUrl;
            setPhoto(file);
            setPhotoCrop(restoredPhoto.crop);
            setRoundCrop(restoredRound.crop);
            setPreviewUrl(restoredPreviewUrl);
          };
          // A HEIC draft first tries the browser's own decoder, as selection
          // does, so the guest is not held on the logo while the server converts
          // and sends back the full PNG. Without it, the wait is bounded (#485).
          const native = isHeicType(file.type) ? await nativePhotoPreview(file, restoreRequest.signal) : undefined;
          if (!active) return;
          const limit = new AbortController();
          const stopLimit = () => limit.abort();
          restoreRequest.signal.addEventListener("abort", stopLimit, { once: true });
          const timer = native ? undefined : setTimeout(stopLimit, PHOTO_RESTORE_LIMIT_MS);
          if (!native && isHeicType(file.type)) setRestoringPhoto(true);
          try {
            // The Storage upload inside cannot be aborted: race it, so a stalled
            // upload also ends at the limit.
            const limited = new Promise<never>((_, reject) => limit.signal.addEventListener("abort", () => reject(new Error("restore_timeout")), { once: true }));
            limited.catch(() => undefined);
            const blob = native ? file : await Promise.race([preparePhotoPreview(file, limit.signal), limited]);
            if (!active) return;
            sourceUrl = native ? native.url : URL.createObjectURL(blob);
            await showRestored(blob, sourceUrl);
            if (!active) return;
            // The server still checks the original in the background, as at
            // selection. A refusal sends the guest back to the photo step.
            if (native) restoreValidation.current = native.url;
            if (native) void preparePhotoPreview(file, restoreRequest.signal, native).then(async checked => {
              if (checked === file || !active || preparedPreview.current?.url !== native.url) {
                setPhotoToCrop(current => current?.url === native.url ? { ...current, validating: false } : current);
                return;
              }
              // The server's orientation differs: show its pixels instead. No
              // framing was confirmed meanwhile, since the cropper was read-only.
              setPhotoToCrop(current => current?.url === native.url ? null : current);
              await showRestored(checked, URL.createObjectURL(checked));
              releasePhotoPreview(native.url);
            }).catch(error => {
              if (!active || restoreRequest.signal.aborted || preparedPreview.current?.url !== native.url) return;
              setPhotoToCrop(current => current?.url === native.url ? null : current);
              clearPreparedPreview();
              if (ownedPreviewUrl.current) URL.revokeObjectURL(ownedPreviewUrl.current);
              ownedPreviewUrl.current = "";
              setPhoto(null); setPhotoCrop(undefined); setRoundCrop(undefined); setRoundPreviewUrl(""); setPreviewUrl("");
              setStep(current => Math.min(current, 1));
              const strings = t[preferredLocale(browserLocale())].profile;
              setMessage(error instanceof Error && error.message === "unsupported_heic" ? strings.photoHeicUnsupported
                : error instanceof Error && error.message === "heic_too_large" ? strings.photoHeicTooLarge : strings.photoPrepareFailed);
            }).finally(() => { if (restoreValidation.current === native.url) restoreValidation.current = null; });
          } catch {
            validPhoto = false;
            // A temporary conversion/network failure must not erase the original.
            if (!isHeicType(file.type)) void clearPhotoDraft(user.id);
          } finally {
            clearTimeout(timer);
            restoreRequest.signal.removeEventListener("abort", stopLimit);
            setRestoringPhoto(false);
            // A successful restore now retains this source for recropping,
            // including when a separate portrait preview was generated.
            if (sourceUrl && (!active || !validPhoto)) {
              if (preparedPreview.current?.url === sourceUrl) clearPreparedPreview();
              else releasePhotoPreview(sourceUrl);
            }
          }
        }
        if (draft) {
          setFirstName(draft.firstName);
          setBio(draft.bio);
          setGender(draft.gender);
          setInterestedIn(draft.interestedIn);
          setAdultConfirmed(draft.adultConfirmed);
          const furthestReachable = !draft.firstName.trim()
            ? 0
            : !validPhoto
              ? 1
              : !draft.gender
                ? 2
                : draft.interestedIn.length === 0
                  ? 3
                  : bioValidation(draft.bio)
                    ? 4
                    : 5;
          setStep(Math.min(draft.step, furthestReachable));
          setResumed(
            draft.firstName.trim() !== "" ||
              draft.gender !== "" ||
              draft.interestedIn.length > 0
          );
        }
        setLoading(false);
      } catch (e) {
        console.error(e);
        if (active) setLoadFailed(true);
      }
    })();
    return () => {
      active = false;
      restoreRequest.abort();
      sourceRequest.current?.controller.abort();
      if (ownedPreviewUrl.current) {
        URL.revokeObjectURL(ownedPreviewUrl.current);
        ownedPreviewUrl.current = "";
      }
    };
  }, [router, requestedVenueSlug, requestedEditMode, entryCorrection, clearPreparedPreview, loadAttempt]);

  const retryLoad = useCallback(() => { setLoadFailed(false); setLoadAttempt(attempt => attempt + 1); }, []);
  useEffect(() => {
    if (!loadFailed) return;
    const onVisible = () => { if (document.visibilityState === "visible") retryLoad(); };
    window.addEventListener("online", retryLoad);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", retryLoad);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadFailed, retryLoad]);

  // Persist the create-mode draft on every change so an interruption resumes.
  useEffect(() => {
    if (loading || editMode || existingProfile || !userId) return;
    saveDraft(userId, {
      firstName,
      bio,
      gender,
      interestedIn,
      adultConfirmed,
      step,
    });
  }, [
    loading,
    editMode,
    existingProfile,
    userId,
    firstName,
    bio,
    gender,
    interestedIn,
    adultConfirmed,
    step,
  ]);

  const cropSourceUrl = photoToCrop?.url;
  useEffect(() => {
    return () => {
      if (cropSourceUrl && cropSourceUrl !== preparedPreview.current?.url && cropSourceUrl !== sourceCache.current?.url &&
          cropSourceUrl !== nativeCandidate.current?.previous?.url) releasePhotoPreview(cropSourceUrl);
    };
  }, [cropSourceUrl]);

  useEffect(() => {
    if (!openingCrop && !sourceError && !photoToCrop) {
      cropTrigger.current?.focus();
      cropTrigger.current = null;
    }
  }, [openingCrop, sourceError, photoToCrop]);

  function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (saving || openingCrop) return;
    if (!file) return;

    void openSelectedPhoto(file);
  }

  async function openSelectedPhoto(selected: File): Promise<string | undefined> {
    const started = performance.now();
    if (sourceRequest.current) return;
    const request = new AbortController(); sourceRequest.current = { controller: request, saved: false };
    let file = selected;
    let native: Awaited<ReturnType<typeof nativePhotoPreview>>;
    const previous = photoToCrop;
    const releasePrevious = () => {
      if (previous && previous.url !== preparedPreview.current?.url && previous.url !== sourceCache.current?.url) releasePhotoPreview(previous.url);
    };
    try {
      if (file.size && file.size <= MAX_PROFILE_PHOTO_BYTES) file = await readSelectedPhoto(file);
      if (request.signal.aborted) return;
      if (!ALLOWED_PROFILE_PHOTO_TYPES.has(file.type) || file.size === 0 || file.size > MAX_PROFILE_PHOTO_BYTES) {
        const error = file.size > MAX_PROFILE_PHOTO_BYTES ? s.photoTooLarge : s.photoInvalidType;
        if (editMode) setPhotoError(error); else setMessage(error);
        return error;
      }
      // The server refuses these sources: say so now, not after the crop (#495).
      if (!isHeicType(file.type) && (await photoPixelCount(file) ?? 0) > MAX_PHOTO_PIXELS) {
        if (request.signal.aborted) return;
        if (editMode) setPhotoError(s.photoTooManyPixels); else setMessage(s.photoTooManyPixels);
        return s.photoTooManyPixels;
      }
      if (request.signal.aborted) return;
      if (isHeicType(file.type)) setOpeningCrop(true);
      if (isHeicType(file.type)) native = await nativePhotoPreview(file, request.signal);
      if (native) {
        nativeCandidate.current = { url: native.url, previous };
        setPhotoToCrop({ file, blob: file, url: native.url, validating: true });
        setOpeningCrop(false);
        setSourceError('');
        photoMeasure('selection.visible', started, { type: file.type, sourceBytes: file.size });
      }
      const blob = await preparePhotoPreview(file, request.signal, native);
      if (request.signal.aborted) return;
      if (!editMode) setMessage('');
      setPhotoError('');
      // Keep the accepted source alive until this candidate is confirmed.
      if (native && blob === file) {
        const nativeUrl = native.url;
        // Keep gestures made during validation, and the same decoded source URL.
        setPhotoToCrop(current => current?.url === nativeUrl ? { ...current, validating: false } : current);
      } else setPhotoToCrop({ file, blob, url: URL.createObjectURL(blob) });
      if (native) { nativeCandidate.current = null; releasePrevious(); }
      photoMeasure('selection.prepared', started, { type: file.type, sourceBytes: file.size, previewBytes: blob.size });
    } catch (error) {
      if (request.signal.aborted) return;
      const feedback = error instanceof Error && error.message === 'unsupported_heic' ? s.photoHeicUnsupported
        : error instanceof Error && error.message === 'heic_too_large' ? s.photoHeicTooLarge : s.photoPrepareFailed;
      if (editMode) setPhotoError(feedback); else setMessage(feedback);
      if (native) {
        nativeCandidate.current = null;
        setPhotoToCrop(previous ? { ...previous, preparationError: feedback } : null);
      }
      return feedback;
    } finally {
      // Account changes/unmount may abort without the explicit Cancel handler.
      if (native && nativeCandidate.current?.url === native.url && request.signal.aborted) {
        nativeCandidate.current = null;
        releasePrevious();
      }
      if (sourceRequest.current?.controller === request) { sourceRequest.current = null; setOpeningCrop(false); }
    }
  }

  function cancelPhotoCrop() {
    const preparing = Boolean(sourceRequest.current);
    sourceRequest.current?.controller.abort();
    sourceRequest.current = null;
    setOpeningCrop(false);
    setSourceError('');
    if (nativeCandidate.current) {
      const previous = nativeCandidate.current.previous;
      nativeCandidate.current = null;
      setPhotoToCrop(previous);
    } else if (!preparing) setPhotoToCrop(null);
  }

  async function reopenCrop() {
    const started = performance.now();
    if (saving || openingCrop) return;
    if (photo) {
      const request = new AbortController(); sourceRequest.current = { controller: request, saved: Boolean(recrop) };
      try {
        const cached = preparedPreview.current;
        photoMeasure('recrop.cache', started, { hit: cached?.file === photo, ageMs: cached ? performance.now() - cached.preparedAt : 0 });
        if (isHeicType(photo.type) && cached?.file !== photo) setOpeningCrop(true);
        const blob = cached?.file === photo ? cached.blob : await preparePhotoPreview(photo, request.signal);
        if (request.signal.aborted) return;
        const url = cached?.file === photo ? cached.url : URL.createObjectURL(blob);
        if (cached?.file !== photo) clearPreparedPreview();
        preparedPreview.current = { file: photo, blob, url, preparedAt: cached?.file === photo ? cached.preparedAt : performance.now(), saved: Boolean(recrop) };
        setPhotoToCrop({ file: photo, blob, url, crop: photoCrop, roundCrop, saved: recrop ?? undefined,
          ...(restoreValidation.current === url ? { validating: true } : {}) });
        photoMeasure('recrop.prepared', started);
      } catch { if (!request.signal.aborted) setPhotoError(s.photoPrepareFailed); }
      finally { if (sourceRequest.current?.controller === request) { sourceRequest.current = null; setOpeningCrop(false); } }
      return;
    }
    const state = photoState.state;
    const version = state?.pending_id ?? state?.displayed_id;
    if (!userId || !state || !version) return;
    setOpeningCrop(true); setSourceError(''); setPhotoError('');
    const request = new AbortController(); sourceRequest.current = { controller: request, saved: true };
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (request.signal.aborted) return;
      if (session?.user.id !== userId) throw new Error('Session expired');
      const cached = sourceCache.current;
      // Correction sources have server-enforced retention; always reauthorize them.
      const source = !state.correction_required && cached?.owner === userId && cached.version === version && cached.revision === state.revision
        ? cached.source : await loadPhotoSource(version, state.revision, request.signal);
      if (request.signal.aborted) return;
      const url = cached?.source === source ? cached.url : URL.createObjectURL(source.file);
      if (cached?.source !== source) clearSourceCache();
      sourceCache.current = state.correction_required ? null : { owner: userId, version, revision: state.revision, source, url };
      setPhotoToCrop({ file: source.file, blob: source.file, url, crop: source.crop, roundCrop: source.roundCrop,
        saved: { version, revision: state.revision, legacy: source.legacy } });
    } catch { if (!request.signal.aborted) { clearSourceCache(); setSourceError(s.crop.sourceLoadFailed); void photoState.refresh(); } }
    finally { if (sourceRequest.current?.controller === request) { sourceRequest.current = null; setOpeningCrop(false); } }
  }

  function confirmPhotoCrop(file: File, crop: PhotoCrop, preview: string, nextRoundCrop: PhotoCrop, nextRoundPreview: string, unchanged: boolean) {
    if (!photoToCrop || photoToCrop.validating) return;
    // Confirming the saved photo's own framing changes nothing; it must not become a submission.
    if (!photo && photoToCrop.saved && unchanged) {
      for (const url of [preview, nextRoundPreview]) if (url.startsWith("blob:")) URL.revokeObjectURL(url);
      cancelPhotoCrop();
      return;
    }
    if (preparedPreview.current?.url !== photoToCrop.url) clearPreparedPreview();
    if (sourceCache.current?.url !== photoToCrop.url) clearSourceCache();
    preparedPreview.current = { file, blob: photoToCrop.blob, url: photoToCrop.url, preparedAt: performance.now(), saved: Boolean(photoToCrop.saved) };
    setRoundPreviewUrl(nextRoundPreview);
    setRoundCrop(nextRoundCrop);
    setRecrop(photoToCrop?.saved ?? null);
    setPhoto(file);
    setPhotoCrop(crop);
    replaceOwnedPreview(preview);
    setPhotoToCrop(null);
    if (!editMode && userId) void savePhotoDraft(userId, file, crop, nextRoundCrop);
    if (!editMode && step === 1) setStep(2);
  }

  function replaceOwnedPreview(nextUrl: string) {
    if (ownedPreviewUrl.current) URL.revokeObjectURL(ownedPreviewUrl.current);
    ownedPreviewUrl.current = nextUrl.startsWith("blob:") ? nextUrl : "";
    setPreviewUrl(nextUrl);
  }

  function toggleInterest(g: Gender) {
    setInterestedIn((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]
    );
  }

  const form: ProfileFormState = {
    bioError,
    firstName,
    bio,
    gender,
    interestedIn,
    previewUrl,
    adultConfirmed,
  };

  const handlers: ProfileFormHandlers = {
    setFirstName,
    setBio: (value) => {
      setBio(value);
      setBioError("");
      if (editMode) setMessage("");
    },
    setGender: (value) => setGender(value),
    toggleInterest,
    onPhotoChange: handlePhotoChange,
    onRecrop: event => { cropTrigger.current = event.currentTarget; void reopenCrop(); },
    photoBusy: openingCrop,
    setAdultConfirmed,
  };

  // Each group owns its baseline; saving one must not clear another's draft.
  const isDirty = editMode && editBaseline !== null &&
    (bio !== editBaseline.bio || preferencesDirty || nameDirty || photo !== null);

  // Drops only the local selection; the displayed or pending version is untouched.
  function clearSelectedPhoto() {
    setPhoto(null);
    // A recrop of the saved photo shares its URL with the source cache; drop both.
    clearSourceCache();
    clearPreparedPreview();
    setPhotoCrop(undefined);
    setRoundCrop(undefined);
    setRoundPreviewUrl("");
    setRecrop(null);
    replaceOwnedPreview("");
    setPhotoError("");
  }

  async function saveSelectedPhoto() {
    if (!photo) return true;
    setPhotoError("");
    const before = savedPhotoVersion;
    try {
      if (!photoState.state) throw new Error('Photo state unavailable');
      if (recrop && photoCrop) await recropPhoto(recrop.version, recrop.revision, photoCrop, roundCrop);
      else await submitPhoto(photo, photoState.state.revision, undefined, photoCrop, roundCrop);
      clearSourceCache();
      await photoState.refresh();
      const kept = ownedPreviewUrl.current;
      ownedPreviewUrl.current = "";
      clearSelectedPhoto();
      setSavedPreview(kept ? { url: kept, before } : null);
      invalidatePhotos();
      return true;
    } catch (error) {
      void photoState.refresh();
      setPhotoError(error instanceof Error && error.message === "stale" ? s.crop.stale : error instanceof Error && error.message === "network" ? s.photoSaveNetwork : error instanceof Error && error.message === "busy" ? s.photoBusy : error instanceof Error && error.message === "unsupported_heic" ? s.photoHeicUnsupported : error instanceof Error && error.message === "heic_too_large" ? s.photoHeicTooLarge : error instanceof Error && error.message === "crop_too_large" ? s.photoCropTooLarge : error instanceof Error && error.message === "rejected" ? s.photoRejected : error instanceof Error && error.message === "review" ? s.photoReviewFailed : error instanceof Error && error.message === "invalid_photo" ? s.photoPrepareFailed : s.photoUploadFailed);
      return false;
    }
  }

  async function handlePhotoSubmit() {
    if (!photo || saving) return false;
    setSaving(true);
    const saved = await saveSelectedPhoto();
    setSaving(false);
    return saved;
  }

  function rejectBio() {
    setBioError(bioValidation(bio) === "invalid" ? s.bioInvalid : s.bioTooLong);
    if (!editMode) setStep(4);
    document.getElementById("profile-bio")?.focus();
  }

  async function handleSubmit() {
    if (!userId || saving) return;

    if (editMode) {
      if (bioCorrection || textCorrections.error) return;
      if (!isValidText(bio, PROFILE_BIO_MAX_LENGTH, false)) return rejectBio();
      const submittedBio = bio.trim();
      setSaving(true);
      setBioSaving(true);
      setMessage("");
      try {
        const { error } = await supabase.from("profiles")
          .update({ bio: submittedBio || null }).eq("id", userId);
        if (error) throw error;
        setEditBaseline(previous => previous && ({ ...previous, bio: submittedBio }));
        // Preserve text typed while the request was in flight.
        setBio(current => current === bio ? submittedBio : current);
        setMessage(profileEditStrings[locale].bioSaved);
      } catch (error) {
        if (isBioLengthError(error)) rejectBio();
        else setMessage(s.genericError);
      } finally {
        setSaving(false);
        setBioSaving(false);
      }
      return;
    }

    // Age-gate-only: profile exists, just record the adult confirmation.
    if (existingProfile) {
      if (!adultConfirmed) return setMessage(s.needAdult);
      setSaving(true);
      setMessage("");
      const { error } = await supabase.from("profile_private").upsert(
        {
          id: userId,
          adult_confirmed_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );
      if (error) {
        console.error(error);
        setSaving(false);
        return setMessage(s.genericError);
      }
      router.replace(backHref);
      return;
    }

    // Fresh creation: the wizard gates each step, but validate defensively —
    // this is the single write to the DB.
    if (!firstName.trim()) return setMessage(s.needFirstName);
    if (!isValidText(firstName, FIRST_NAME_MAX_LENGTH)) {
      return setMessage(s.firstNameTooLong);
    }
    if (!isValidText(bio, PROFILE_BIO_MAX_LENGTH, false)) {
      return rejectBio();
    }
    if (!photo) return setMessage(s.needPhoto);
    if (!isGender(gender)) return setMessage(s.needGender);
    if (!isInterestedIn(interestedIn)) return setMessage(s.needInterest);
    if (!adultConfirmed) return setMessage(s.needAdult);

    if (!matchingConsent) return setMessage(matchingConsentStrings[locale].required);

    setSaving(true);
    setMessage("");

    try {
      await submitPhoto(photo, 0, {
        first_name: firstName.trim(), bio: bio.trim() || null,
        gender, interested_in: interestedIn, adult_confirmed: adultConfirmed,
        matching_consent: true, matching_consent_version: MATCHING_CONSENT_VERSION, matching_consent_locale: locale,
      }, photoCrop, roundCrop, reason => setMessage(reason === "busy" ? s.photoBusyRetrying : s.photoSaveRetrying));
    } catch (error) {
      // A save whose answer was lost may already have created the profile;
      // the retry then gets 409, or the save timed out after the server
      // committed. Re-read it instead of looping on errors (#485).
      const created = error instanceof Error && (error.message === "stale" || error.message === "network") &&
        Boolean((await supabase.from("profiles").select("id").eq("id", userId).maybeSingle()).data);
      if (!created) {
        setSaving(false);
        if (isBioLengthError(error)) return rejectBio();
        return setMessage(error instanceof Error && error.message === "network" ? s.photoSaveNetwork : error instanceof Error && error.message === "busy" ? s.photoBusy : error instanceof Error && error.message === "unsupported_heic" ? s.photoHeicUnsupported : error instanceof Error && error.message === "heic_too_large" ? s.photoHeicTooLarge : error instanceof Error && error.message === "crop_too_large" ? s.photoCropTooLarge : error instanceof Error && error.message === "rejected" ? s.photoRejected : error instanceof Error && error.message === "review" ? s.photoReviewFailed : error instanceof Error && error.message === "invalid_photo" ? s.photoPrepareFailed : s.photoUploadFailed);
      }
    }

    clearDraft(userId);
    await clearPhotoDraft(userId);
    router.replace(backHref);
  }

  const requestedPhoto = profileReview.review?.fields.some(item => item.field === 'photo');
  const pendingPhoto = photoState.versions.find(version => version.id === photoState.state?.pending_id)?.path;
  const displayedPhoto = photoState.versions.find(version => version.id === photoState.state?.displayed_id)?.path;
  const refusedPhoto = requestedPhoto ? displayedPhoto ?? (!profileReview.review?.updatedFields.includes('photo') ? pendingPhoto : undefined) : undefined;
  const submittedPhoto = requestedPhoto && profileReview.review?.updatedFields.includes('photo') ? pendingPhoto : undefined;

  return (
    <main
      className="night-shell text-cream"
      // Match the wizard's viewport reference so the shared 100vh minimum
      // cannot leave extra document scroll space after keyboard dismissal.
      style={
        !loading && !editMode && !existingProfile
          ? { minHeight: "100dvh" }
          : undefined
      }
    >
      <div className="night-content">
        {loadFailed ? (
          <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col justify-center gap-4 px-6 py-10">
            <BrandLogo />
            <p role="alert" className="text-sm text-taupe">{t[locale].profile.loadFailed}</p>
            <button type="button" className="night-button night-button-primary min-h-11 px-4 py-3" onClick={retryLoad}>{t[locale].profile.retry}</button>
          </div>
        ) : waiting && !slowWait && !profileReview.error && !returnError ? (
          <div className="min-h-[100dvh]" aria-busy="true" />
        ) : loading ? (
          <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4">
            <BrandLogo className="opacity-70" />
            {restoringPhoto && <p role="status" className="text-sm text-taupe">{s.photoRestoring}</p>}
          </div>
        ) : reviewLoading ? (
          <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col justify-center gap-4 px-6 py-10">
            <BrandLogo />
            {profileReview.error || returnError || profileReview.loaded && !profileReview.confirmed ? <><p role="alert" className="text-sm text-taupe">{profileReviewStrings[locale].error}</p>
              <button type="button" className="night-button night-button-secondary min-h-11 px-4 py-3" onClick={() => { setReturnError(false); void profileReview.refresh(); setReturnAttempt(value => value + 1); }}>{profileReviewStrings[locale].retry}</button></> :
              <p role="status" className="text-center text-sm text-taupe">{correctionStrings[locale].loading}</p>}
            <button type="button" className="min-h-11 text-sm underline" onClick={() => setCorrectionMode(false)}>{correctionStrings[locale].account}</button>
          </div>
        ) : editMode ? (
          <>
          {userId && profileReview.review && <div hidden={!focusedMode}>
            <FocusedCorrections key={profileReview.review.requestId} active={focusedMode} owner={userId} state={profileReview} textState={textCorrections} locale={locale}
              firstName={firstName} bio={bio} initialField={focusedField} photo={photo} previewUrl={previewUrl}
              refusedPhoto={refusedPhoto} submittedPhoto={submittedPhoto}
              photoError={photoError} onPhotoChange={handlePhotoChange} onRecrop={handlers.onRecrop} onSavePhoto={handlePhotoSubmit}
              onAccount={() => setCorrectionMode(false)} backHref={backHref} />
          </div>}
          <div hidden={focusedMode && Boolean(profileReview.review)}><ProfileEditor
            correctionOpen={Boolean(profileReview.review)}
            bioSaving={bioSaving}
            editStrings={profileEditStrings[locale]}
            preferences={userId && <MatchingPreferences userId={userId} locale={locale} disabled={saving} onDirtyChange={setPreferencesDirty} onBusyChange={setPreferencesBusy} />}
            bioCorrection={bioCorrection ? <BioCorrection unified={Boolean(profileReview.review)} state={bioCorrection} locale={locale} draft={bio} onDraftChange={setBio} /> : textCorrections.error ? <p role="alert">{textModerationStrings[locale].error} <button type="button" onClick={() => void textCorrections.refresh()} className="min-h-11 underline">{textModerationStrings[locale].retry}</button></p> : undefined}
            nameCorrection={<NameCorrection unified={Boolean(profileReview.review)} correctionRequired={textCorrections.rows.some(row => row.field === "first_name" && row.required)} currentName={firstName} locale={locale} onNameChange={setFirstName} onDirtyChange={setNameDirty} />}
            photo={!profileReview.review && <PhotoSection state={photoState.state} versions={photoState.versions} locale={locale} unified={Boolean(profileReview.review) || profileReview.error}
              previewUrl={previewUrl} savedPreviewUrl={savedPreviewUrl} selected={photo !== null} sending={saving && !bioSaving}
              disabled={saving || preferencesBusy || openingCrop} error={photoError}
              onPhotoChange={handlers.onPhotoChange} onRecrop={handlers.onRecrop}
              onSend={() => void handlePhotoSubmit()} onKeep={clearSelectedPhoto}
              addLabel={s.addPhoto} editLabel={s.crop.edit} />}
            reviewStatus={profileReview.review ? <CorrectionCard state={profileReview} locale={locale} refusedPhoto={refusedPhoto} onEdit={() => setCorrectionMode(true)} /> : <><OwnerProfileReview state={profileReview} locale={locale} /><TextCorrectionStatus rows={textCorrections.rows} locale={locale} editor /></>}
            s={s}
            form={form}
            handlers={handlers}
            saving={saving || preferencesBusy}
            message={message}
            backHref={backHref}
            isDirty={isDirty}
            onSubmit={handleSubmit}
          /></div></>
        ) : existingProfile ? (
          <AgeGateScreen
            title={s.ageTitle}
            subtitle={s.ageSubtitle}
            checked={adultConfirmed}
            onChange={setAdultConfirmed}
            confirmLabel={adultConfirmed ? (saving ? s.saving : s.save) : s.save}
            adultConfirmLabel={s.adultConfirm}
            disabled={saving || !adultConfirmed}
            message={message}
            onSubmit={handleSubmit}
          />
        ) : (
          <OnboardingWizard
            locale={locale}
            matchingConsent={matchingConsent}
            setMatchingConsent={checked => setConsentLocale(checked ? locale : null)}
            s={s}
            genderLabels={genderLabels}
            form={form}
            handlers={handlers}
            step={step}
            setStep={setStep}
            saving={saving}
            message={message}
            resumed={resumed}
            onSubmit={handleSubmit}
          />
        )}
      </div>
      {!loading && editMode && !(focusedMode && profileReview.review) && <footer className="mx-auto w-full max-w-md px-5 pb-8">
        <LegalLinks locale={locale} newTab />
      </footer>}
      {(openingCrop || sourceError) && <PhotoCropLoading strings={s.crop} onCancel={cancelPhotoCrop}
        error={sourceError} onChooseAnother={async file => {
          const error = await openSelectedPhoto(file);
          setSourceError(error ?? '');
        }} />}
      {photoToCrop && (
        <PhotoCropper
          key={photoToCrop.url}
          file={photoToCrop.file}
          imageUrl={photoToCrop.url}
          strings={s.crop}
          firstName={firstName.trim() || s.firstName}
          initialCrop={photoToCrop.crop}
          initialRoundCrop={photoToCrop.roundCrop}
          legacy={photoToCrop.saved?.legacy}
          pending={Boolean(photoToCrop.saved && photoToCrop.saved.version === photoState.state?.pending_id)}
          validating={photoToCrop.validating}
          preparationError={photoToCrop.preparationError}
          onCancel={cancelPhotoCrop}
          onConfirm={confirmPhotoCrop}
          onChooseAnother={openSelectedPhoto}
          invalidType={s.photoInvalidType}
          tooLarge={s.photoTooLarge}
        />
      )}
    </main>
  );
}

// Age-gate-only screen: a returning user whose profile predates the age gate.
// Minimal by design — the profile already exists, we only need the confirmation.
function AgeGateScreen({
  title,
  subtitle,
  checked,
  onChange,
  confirmLabel,
  adultConfirmLabel,
  disabled,
  message,
  onSubmit,
}: {
  title: string;
  subtitle: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  confirmLabel: string;
  adultConfirmLabel: string;
  disabled: boolean;
  message: string;
  onSubmit: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col justify-center px-5 py-16">
      <div className="night-panel w-full rounded-[2rem] p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <BrandLogo align="start" />
          <LanguageSelector />
        </div>
        <h1 className="font-display mt-3 text-3xl font-medium italic leading-tight text-cream">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-taupe">{subtitle}</p>
        <div className="mt-8">
          <AgeGate checked={checked} onChange={onChange} label={adultConfirmLabel} />
        </div>
        <button
          type="button"
          onClick={onSubmit}
          disabled={disabled}
          className="night-button night-button-primary mt-8 w-full px-5 py-4 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {confirmLabel}
        </button>
        {message && (
          <p className="mt-4 rounded-2xl border border-champagne/15 bg-bordeaux px-4 py-3 text-center text-sm text-taupe">
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
