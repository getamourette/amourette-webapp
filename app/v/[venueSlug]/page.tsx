"use client";

import { TextCorrectionStatus } from '@/components/TextCorrectionStatus';
import { OwnerProfileReview } from '@/components/OwnerProfileReview';
import { useProfileReview } from '@/lib/useProfileReview';
import { useTextCorrections } from '@/lib/useTextCorrections';
import { publishedName } from '@/lib/text-moderation';
import { cardNameRem, nameFontSize } from '@/lib/name-size';
import { ProfilePhoto as AuthorizedPhoto, prefetchProfilePhoto } from "@/components/ProfilePhoto";
import { clearPhotoCache, knowsProfile } from "@/lib/photo-cache";
import { PhotoStatus } from "@/components/PhotoStatus";
import { usePhotoState, PHOTO_REFRESH_EVENT, photoGeneration, invalidatePhotos } from "@/lib/usePhotoState";
import { combineAbortSignals, createParticipantRefresh, PARTICIPANT_EVENT, participantGeneration, participantSyncAvailable, REFRESH_DEFERRED, type RefreshOutcome } from "@/lib/participant-refresh";
import { useMatchingConsent } from "@/lib/useMatchingConsent";
import { matchingConsentStrings } from "@/lib/matching-consent-strings";
import { isVenueSlug, isValidText, isUuid, SAFETY_NOTE_MAX_LENGTH, VENUE_FEEDBACK_MAX_LENGTH } from "@/lib/input-validation";

import { BrandLogo } from "@/app/BrandLogo";

import {
  FormEvent,
  MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Heart, MoreHorizontal } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { ensureAnonSession } from "@/lib/auth";
import { createVenueSession, createVenueIdentityGuard, venueEffect, venueResources, coalesceVenueChecks, presenceHasEnded } from "@/lib/venue-session";
import { releaseVenueChannel } from "@/lib/venue-channel";
import { resolveEntryCycle } from "@/lib/entry-cycle";
import { browserLocale, localeForCity, t, type Locale } from "@/lib/strings";
import { preferredLocale, useBrowserLocale, usePreferredLocale, useDocumentLanguage } from "@/lib/useLocale";
import { LanguageSelector } from "@/app/LanguageSelector";
import { EmptyLiveRoom } from "./EmptyLiveRoom";
import { emptyRoomVariant, FEED_ORDER_KEY_PREFIX, FEED_ORDER_MAX_IDS, feedOrder, feedOrderKey, feedSeed, feedTransition, firstArrival, parseFeedOrder } from "@/lib/empty-room";
import { PreLaunchWaitingRoom } from "./PreLaunchWaitingRoom";
import { InstagramCard } from "./RoomCards";
import { Modal } from "@/components/ui/modal";
import { ReportSomeone } from "@/components/ReportSomeone";
import { readSeenTonight, rememberSeenTonight, reportOutcome, type SeenPerson } from "@/lib/report";
import type { Database } from "@/lib/database.types";
import {
  chatReadMarkerKey,
  countUnreadByMatch,
  legacyChatReadMarkerKey,
} from "@/lib/chat-read-state";
import { orderMatchesByAttention } from "@/lib/match-order";
import { endsAtVenueMidnight, nightEndTime } from "@/lib/night-end-time";
import { backoffDelay } from "@/lib/retry-delay";
import { readRevealedMatches, storeRevealedMatches } from "@/lib/revealed-matches";
import { acceptLiveMessage, nextUnread, pollIsCurrent } from "@/lib/room-unread-poll";
import { storageGet, storageKeys, storageRemove, storageSet } from "@/lib/safe-storage";

// Public-facing profile: only the columns other users are ever allowed to see.
type PublicProfile = Pick<
  Database["public"]["Tables"]["profiles"]["Row"],
  "id" | "first_name" | "photo_url" | "bio"
>;
const PUBLIC_COLUMNS = "id, first_name, photo_url, bio";

// A room candidate is a public profile plus its check-in time. "Just arrived"
// is computed at fetch time (render must stay pure) and re-derived on a slow
// interval so the tag expires even in a quiet room. The first read is in this
// guest's own order for the night (feedOrder: a hash of ids only, remembered
// across reloads); later reads keep the profiles already shown in place and
// append anyone new, including a guest who comes back visible with an early
// check-in, so the list never reshuffles under the thumb.
// The order this guest's feed showed last for this night, or none.
function rememberedFeed(viewerId: string, nightId: string): string[] {
  return nightId ? parseFeedOrder(storageGet("localStorage", feedOrderKey(viewerId, nightId))) : [];
}

type Candidate = PublicProfile & { checkedInAt: string; justArrived: boolean; venueNightId: string; likeToken: string };

type GestureHeart = {
  x: number;
  y: number;
};

type Venue = Pick<
  Database["public"]["Tables"]["venues"]["Row"],
  "id" | "name" | "city" | "timezone"
>;

type VenueNightState = Pick<
  Database["public"]["Tables"]["venue_night_public_state"]["Row"],
  | "venue_night_id"
  | "status"
  | "participant_count"
  | "launch_threshold"
  | "guaranteed_launch_at"
  | "closes_at"
  | "terminal_reason"
  | "updated_at"
>;

type PresenceChange = Pick<
  Database["public"]["Tables"]["presence"]["Row"],
  "left_at" | "is_visible"
>;

type EntryPresence = Pick<
  Database["public"]["Tables"]["presence"]["Row"],
  "id" | "left_at" | "is_visible"
>;

type MatchRow = Pick<
  Database["public"]["Tables"]["matches"]["Row"],
  "id" | "profile_a" | "profile_b" | "expires_at" | "created_at"
>;

type RoomMessage = Pick<
  Database["public"]["Tables"]["messages"]["Row"],
  "id" | "match_id" | "sender_id" | "created_at"
>;

type ActiveMatch = {
  id: string;
  other: PublicProfile;
  createdAt: string;
  latestMessageAt: string | null;
};

const REPORT_REASONS = [
  "harassment",
  "fake_profile",
  "underage",
  "unsafe_behavior",
  "other",
] as const;
type ReportReason = (typeof REPORT_REASONS)[number];

// How often we bump our presence heartbeat. Presence does not expire on this
// timer (the room lasts the night, closed by the rollover cron) — the heartbeat
// just keeps last_seen_at fresh while the tab is open.
const HEARTBEAT_MS = 120_000;
// A candidate checked in within this window gets a "just arrived" tag —
// arrivals are the heartbeat of the room, they should be felt.
const JUST_ARRIVED_MS = 10 * 60_000;
// Coalesce realtime presence bursts into a single room reload.
const PRESENCE_REFETCH_THROTTLE_MS = 2_500;
// Realtime is the fast path; this slow poll repairs a missed lifecycle event.
const VENUE_NIGHT_POLL_MS = 5_000;
// Fallback reread of the unread badges, for when Realtime is silent.
const ROOM_UNREAD_POLL_MS = 20_000;
// Room entry retries after a failure, and the spread of re-entries at launch.
const entryRetryDelay = (failures: number) => backoffDelay(failures, 2_000, 30_000);
const LAUNCH_SPREAD_MS = 1_500;
const ROOM_HINT_DISMISS_KEY = "amourette-room-hint-dismissed";
const LEGACY_ROOM_HINT_DISMISS_KEY = "paramour-room-hint-dismissed";
// The entry threshold is an arrival ceremony, not a loading spinner (#103):
// held for a readable minimum the FIRST time you enter a venue this session,
// and skipped entirely on re-entry (bouncing back from the profile editor, a
// re-boot) so it never flashes as an unreadable "stamp".
const ARRIVAL_MIN_MS = 2200;
// How long the bootstrap keeps re-reading an invalidated feed before the room
// opens without one and lets the live resync fill it.
const FEED_SETTLE_MS = 2000;
const ENTERED_SESSION_PREFIX = "amourette-entered";
const VENUE_NIGHT_SESSION_PREFIX = "amourette-venue-night";
// A single card tap unfolds the bio, while two quick taps like the profile.
// Keep this short enough to feel responsive but long enough for a natural
// one-handed double tap in a busy room.
const DOUBLE_TAP_MS = 280;
// A finger that moved further than this was scrolling, not tapping the heart.
const HEART_TAP_SLOP_PX = 10;
// The click the browser synthesizes after a handled touch release is ignored.
const HEART_CLICK_ECHO_MS = 700;

type Status =
  | "loading"
  | "ready"
  | "error"
  | "notfound"
  | "left"
  | "invisible"
  | "offHours"
  | "removed"
  | "waiting"
  | "paused"
  | "cancelled"
  | "ended";

// Per-tab-session marker that this venue has already been entered, so the
// arrival ceremony plays once and re-entries stay quiet (#103).
function enteredSessionKey(slug: string) {
  return `${ENTERED_SESSION_PREFIX}:${slug}`;
}

function venueNightSessionKey(slug: string) {
  return `${VENUE_NIGHT_SESSION_PREFIX}:${slug}`;
}

function hasEnteredThisSession(slug: string) {
  if (typeof window === "undefined") return false;
  return storageGet("sessionStorage", enteredSessionKey(slug)) === "1";
}

function getReadMarker(matchId: string) {
  if (typeof window === "undefined") return "1970-01-01T00:00:00.000Z";
  return (
    storageGet("localStorage", chatReadMarkerKey(matchId)) ??
    storageGet("localStorage", legacyChatReadMarkerKey(matchId)) ??
    "1970-01-01T00:00:00.000Z"
  );
}

function countUnreadMessages(messages: RoomMessage[], myId: string) {
  const markers = Object.fromEntries(
    [...new Set(messages.map((message) => message.match_id))].map((matchId) => [
      matchId,
      getReadMarker(matchId),
    ]),
  );
  return countUnreadByMatch(messages, myId, markers);
}

// Messages of the given matches: the latest message time and my unread counts.
async function loadMatchMessages(matchIds: string[], myId: string, signal: AbortSignal) {
  const { data: messageRows, error: messageError } =
    matchIds.length > 0
      ? await supabase
          .from("messages")
          .select("id, match_id, sender_id, created_at")
          .in("match_id", matchIds).abortSignal(signal)
      : { data: [], error: null };
  if (messageError && !signal.aborted) throw messageError;
  const messages = (messageRows ?? []) as RoomMessage[];
  const latestMessageByMatchId = messages.reduce<Record<string, string>>(
    (latest, message) => {
      if (
        !latest[message.match_id] ||
        Date.parse(message.created_at) > Date.parse(latest[message.match_id])
      ) {
        latest[message.match_id] = message.created_at;
      }
      return latest;
    },
    {},
  );
  return {
    latestMessageByMatchId,
    unread: countUnreadMessages(messages, myId),
    messageIds: messages.map((message) => message.id),
  };
}

function removeVenueChannel(channel: RealtimeChannel) {
  void releaseVenueChannel(channel, () => supabase.removeChannel(channel));
}

export default function VenueRoom() {
  const params = useParams<{ venueSlug: string }>();
  const [identityGeneration, setIdentityGeneration] = useState(0);
  const resetIdentity = useCallback(() => setIdentityGeneration(generation => generation + 1), []);
  return <VenueRoomSession key={`${params.venueSlug}:${identityGeneration}`} venueSlug={params.venueSlug} onIdentityChange={resetIdentity} />;
}

function VenueRoomSession({ venueSlug, onIdentityChange }: { venueSlug: string; onIdentityChange: () => void }) {
  const router = useRouter();
  const session = useRef(createVenueSession());
  const identityCurrent = useRef(true);
  useLayoutEffect(() => () => session.current.stop(), []);

  const [me, setMe] = useState<PublicProfile | null>(null);
  const matchingConsent = useMatchingConsent(me?.id ?? null);
  const photoState = usePhotoState(me?.id ?? null);
  const textCorrections = useTextCorrections(me?.id ?? null);
  const profileReview = useProfileReview(me?.id ?? null, true);
  const nameRestricted = Boolean(profileReview.review) || textCorrections.rows.some(row => row.field === "first_name" && row.required);
  const [venue, setVenue] = useState<Venue | null>(null);
  const [venueNight, setVenueNight] = useState<VenueNightState | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [feedValidation, setFeedValidation] = useState<'verified' | 'loading' | 'error'>('verified');
  // Remember this guest's feed order for the night, so the next page finds
  // the same cards in the same places. An empty feed (hidden, left) is not
  // written: it would erase the order the guest comes back to. Older nights'
  // and other accounts' orders are dropped.
  const viewerId = me?.id ?? null;
  useEffect(() => {
    const nightId = candidates[0]?.venueNightId;
    if (!viewerId || !nightId) return;
    const key = feedOrderKey(viewerId, nightId);
    for (const stored of storageKeys("localStorage")) {
      if (stored.startsWith(FEED_ORDER_KEY_PREFIX) && stored !== key) storageRemove("localStorage", stored);
    }
    storageSet("localStorage", key, JSON.stringify(candidates.slice(0, FEED_ORDER_MAX_IDS).map(candidate => candidate.id)));
  }, [candidates, viewerId]);
  const [feedLoadedNightId, setFeedLoadedNightId] = useState<string | null>(null);
  const arrivalRecorded = useRef(new Set<string>());
  const arrivalPending = useRef(new Set<string>());
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const pendingLikesRef = useRef(new Set<string>());
  const roomRevision = useRef(0);
  const revealedMatchIds = useRef(new Set<string>());
  const [pendingLikeIds, setPendingLikeIds] = useState<Set<string>>(new Set());
  // The state each participant last asked for while their card could not take
  // a command: during a revalidation, or while an earlier command for the same
  // card is still being confirmed. Held, never dropped, and sent once possible.
  const [queuedLikes, setQueuedLikes] = useState<Map<string, "like" | "unlike">>(new Map());
  const [matchedIds, setMatchedIds] = useState<Set<string>>(new Set());
  const [matches, setMatches] = useState<ActiveMatch[]>([]);
  const [unreadByMatchId, setUnreadByMatchId] = useState<Record<string, number>>(
    {}
  );
  const [newMatch, setNewMatch] = useState<ActiveMatch | null>(null);
  const [roomCount, setRoomCountState] = useState<number | null>(null);
  const [activePresenceId, setActivePresenceId] = useState<string | null>(null);
  const [justLeftVenue, setJustLeftVenue] = useState(false);
  const [leaveConfirmationOpen, setLeaveConfirmationOpen] = useState(false);
  const [leavePending, setLeavePending] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackFromLeave, setFeedbackFromLeave] = useState(false);
  const [feedbackBody, setFeedbackBody] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [feedbackPending, setFeedbackPending] = useState(false);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const [feedbackAlreadySent, setFeedbackAlreadySent] = useState(false);
  const [feedbackStatusKnown, setFeedbackStatusKnown] = useState(false);
  // #617: after leaving, the night's feedback form is offered on the departure
  // screen. Leaving comes first and stays one tap; the form only remembers which
  // presence it is for, since leaving stops the room session.
  const [departedFeedback, setDepartedFeedback] = useState<{ presenceId: string } | null>(null);
  const departedFeedbackRef = useRef<{ presenceId: string } | null>(null);
  const [departedBody, setDepartedBody] = useState("");
  const [departedState, setDepartedState] = useState<"idle" | "sending" | "sent">("idle");
  const [departedError, setDepartedError] = useState("");
  const [roomMenuOpen, setRoomMenuOpen] = useState(false);
  // The person the open ⋯ menu acts on: the card on screen when the menu was
  // opened, read from the real scroll position and frozen until it closes (#473).
  const [menuTargetId, setMenuTargetId] = useState<string | null>(null);
  // Matches float as a collapsed pill; tapping expands to the full strip.
  const [matchesExpanded, setMatchesExpanded] = useState(false);
  const [reportTarget, setReportTarget] = useState<PublicProfile | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason>("harassment");
  const [reportNote, setReportNote] = useState("");
  const [reportNoteError, setReportNoteError] = useState("");
  const [reportSubmitted, setReportSubmitted] = useState(false);
  const [reportAlready, setReportAlready] = useState(false);
  const [reportSending, setReportSending] = useState(false);
  const reportInFlight = useRef(false);
  // Bumped when the room session is cleared, so a stale request cannot settle
  // a newer session's sending state, and a cleared one never stays "Sending…".
  const reportRequest = useRef(0);
  // "Report someone from tonight" (#482): the people offered, read when it opens.
  const [reportSomeone, setReportSomeone] = useState<SeenPerson[] | null>(null);
  const [blockAlsoReport, setBlockAlsoReport] = useState(false);
  const reportNoteRef = useRef<HTMLTextAreaElement>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [arrivalCue, setArrivalCue] = useState(false);
  // Bumped to re-run the bootstrap (the closed screen reopening the room).
  const [bootNonce, setBootNonce] = useState(0);
  const [blockTarget, setBlockTarget] = useState<PublicProfile | null>(null);
  const [blockReason, setBlockReason] = useState<ReportReason>("unsafe_behavior");
  const [blockNote, setBlockNote] = useState("");
  // Blocking is a one-tap safety action: the reason (a moderation signal) is
  // folded away behind an optional disclosure, defaulted so the insert stays a
  // valid signal without asking anything of the user.
  const [blockReasonOpen, setBlockReasonOpen] = useState(false);
  const [status, setStatusState] = useState<Status>("loading");
  // Whether the loading screen shows the full arrival doorway (first entry) or
  // stays a quiet ambient beat (re-entry). Seeded from the session marker so the
  // first paint is already right, then re-decided each bootstrap.
  const [showDoorway, setShowDoorway] = useState(
    () => !hasEnteredThisSession(venueSlug)
  );
  // The doorway is the ceremony of someone actually walking in, so it stays
  // shut until every prerequisite for entering is resolved and satisfied:
  // venue, open night, completed profile, adult confirmation, and an entry
  // cycle that is not checked out. Without this gate a first-ever scanner sees
  // "you're entering <venue>" flash before onboarding even opens (#135).
  const [entryEligible, setEntryEligible] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [likeNotice, setLikeNotice] = useState<{ message: string } | null>(null);
  const roomFeedback = errorMsg || likeNotice?.message || "";
  useEffect(() => {
    if (!likeNotice) return;
    const timer = window.setTimeout(() => {
      setLikeNotice(current => current === likeNotice ? null : current);
    }, 6_000);
    return () => window.clearTimeout(timer);
  }, [likeNotice]);
  const [showRoomHint, setShowRoomHint] = useState(
    () =>
      typeof window !== "undefined" &&
      storageGet("localStorage", ROOM_HINT_DISMISS_KEY) !== "1" &&
      storageGet("localStorage", LEGACY_ROOM_HINT_DISMISS_KEY) !== "1"
  );
  // Empty-room framing. Once the room has held more than just us tonight,
  // "it's filling up" is no longer the honest line to show when it drains back
  // to nobody, so every count that lands is remembered.
  const [roomHadCrowd, setRoomHadCrowd] = useState(false);
  const setRoomCount = useCallback((count: number | null) => {
    setRoomCountState(count);
    if ((count ?? 0) > 1) setRoomHadCrowd(true);
  }, []);
  // Transient acknowledgement when the feed drains under the participant
  // (the last profile left, blocked us, or turned into a match).
  const [feedDrained, setFeedDrained] = useState(false);

  // Locale follows the venue's city once it is known; before that (loading,
  // hard errors) we fall back to the browser language (resolved after mount to
  // avoid an SSR hydration mismatch on the loading screen).
  const browserLoc = useBrowserLocale();
  const locale = usePreferredLocale(
    venue ? localeForCity(venue.city) : browserLoc
  );
  const s = t[locale].room;
  useDocumentLanguage(locale);

  // Keep the latest "me"/status available to realtime callbacks without
  // resubscribing.
  const meRef = useRef<PublicProfile | null>(null);
  const statusRef = useRef<Status>("loading");
  const venueNightRef = useRef<VenueNightState | null>(null);
  const setStatus = useCallback((next: Status) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);
  const resources = venueResources(status);
  const reentryRequestedRef = useRef(false);
  const matchIdsRef = useRef<Set<string>>(new Set());
  // Counts message events applied by Realtime; a timed reread that started
  // before one of them is older than the badge and is dropped.
  const liveMessageEvents = useRef(0);
  // Messages already included in the unread counts, so a Realtime event for a
  // message a reread already counted does not count it a second time.
  const countedMessageIds = useRef<Set<string>>(new Set());
  const matchStackRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    meRef.current = me;
  }, [me]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    venueNightRef.current = venueNight;
  }, [venueNight]);
  useEffect(() => {
    matchIdsRef.current = new Set(matches.map((match) => match.id));
  }, [matches]);

  // Collapse on a press outside the match stack without placing a backdrop
  // over the room. The document listener observes the gesture but never
  // cancels it, so the same touch can continue into a vertical feed swipe.
  useEffect(() => {
    if (!matchesExpanded) return;
    function onPointerDown(event: PointerEvent) {
      if (
        matchStackRef.current &&
        event.target instanceof Node &&
        !matchStackRef.current.contains(event.target)
      ) {
        setMatchesExpanded(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [matchesExpanded]);

  // The feed's scroll container plus what it takes to keep the profile under
  // the thumb in place across list changes (see the anchoring layout effect).
  const feedRef = useRef<HTMLDivElement | null>(null);
  const feedIdsRef = useRef<string[]>([]);
  const anchorIdRef = useRef<string | null>(null);
  const arrivalCueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arrivalTargetRef = useRef<string | null>(null);
  const feedDrainedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (arrivalCueTimerRef.current) clearTimeout(arrivalCueTimerRef.current);
      if (feedDrainedTimerRef.current) clearTimeout(feedDrainedTimerRef.current);
    },
    []
  );

  const clearRoom = useCallback(() => {
    setCandidates([]);
    setFeedValidation('verified');
    setLikedIds(new Set());
    setPendingLikeIds(new Set());
    setQueuedLikes(new Map());
    pendingLikesRef.current.clear();
    setLikeNotice(null);
    roomRevision.current++;
    revealedMatchIds.current.clear();
    setMatchedIds(new Set());
    setMatches([]);
    matchIdsRef.current = new Set();
    countedMessageIds.current = new Set();
    setUnreadByMatchId({});
    setNewMatch(null);
    setRoomCount(null);
    setActivePresenceId(null);
    setLeaveConfirmationOpen(false);
    setLeavePending(false);
    setFeedbackOpen(false);
    setFeedbackAlreadySent(false);
    setFeedbackStatusKnown(false);
    setFeedbackSubmitted(false);
    setFeedbackBody("");
    setFeedbackError("");
    setFeedbackPending(false);
    setFeedbackFromLeave(false);
    departedFeedbackRef.current = null;
    setDepartedFeedback(null);
    setDepartedBody("");
    setDepartedState("idle");
    setDepartedError("");
    setRoomMenuOpen(false);
    setReportTarget(null);
    setReportSomeone(null);
    reportRequest.current++;
    reportInFlight.current = false;
    setReportSending(false);
    setBlockTarget(null);
    setMatchesExpanded(false);
    setExpandedId(null);
    setMenuTargetId(null);
    setArrivalCue(false);
    arrivalTargetRef.current = null;
    setFeedDrained(false);
    if (arrivalCueTimerRef.current) clearTimeout(arrivalCueTimerRef.current);
    if (feedDrainedTimerRef.current) clearTimeout(feedDrainedTimerRef.current);
  }, [setRoomCount]);

  const stopRoom = useCallback((next: "left" | "paused" | "ended" | "cancelled") => {
    session.current.stop();
    // Photos kept for tonight leave memory with the night (#640).
    if (next !== "paused") clearPhotoCache();
    // A pause still watches the night, but none of the old live work survives.
    if (next === "paused") session.current.restart();
    clearRoom();
    setErrorMsg("");
    setStatus(next);
  }, [clearRoom, setStatus]);

  const restartEntry = useCallback(() => {
    if (!identityCurrent.current) return;
    session.current.stop();
    clearRoom();
    setStatus("loading");
    setBootNonce((nonce) => nonce + 1);
  }, [clearRoom, setStatus]);

  // A failed entry never ends on a dead screen (#486): it retries on its own
  // with a growing, jittered delay, at once when the network or the screen
  // comes back, and on the Retry button.
  const entryFailures = useRef(0);
  useEffect(() => {
    if (status !== "error") {
      if (status !== "loading") entryFailures.current = 0;
      return;
    }
    const delay = entryRetryDelay(entryFailures.current++);
    const timer = window.setTimeout(restartEntry, delay);
    const onVisible = () => { if (document.visibilityState === "visible") restartEntry(); };
    window.addEventListener("online", restartEntry);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", restartEntry);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [status, restartEntry]);

  function dismissRoomHint() {
    storageSet("localStorage", ROOM_HINT_DISMISS_KEY, "1");
    storageRemove("localStorage", LEGACY_ROOM_HINT_DISMISS_KEY);
    setShowRoomHint(false);
  }

  const loadProfileById = useCallback(async (id: string, signal = session.current.signal) => {
    const { data, error } = await supabase
      .from("profiles")
      .select(PUBLIC_COLUMNS)
      .eq("id", id)
      .abortSignal(signal)
      .maybeSingle();
    if (error && !signal.aborted) throw error;
    return data as PublicProfile | null;
  }, []);

  // Who is checked in here right now and mutually compatible with me. Scoped to
  // active presence (left_at IS NULL) — this is the live room, not the user table.
  // Ordered by check-in time (oldest first) so the feed is stable across
  // refetches: arrivals append at the bottom, nobody reshuffles mid-scroll.
  const loadCandidates = useCallback(
    async (
      venueId: string,
      myId: string,
      signal = session.current.signal
    ) => {
      const { data, error } = await supabase.rpc("room_candidates", { p_venue_id: venueId }).abortSignal(signal);
      if (signal.aborted) return [];
      if (error) throw error;
      const now = Date.now();
      const profiles: Candidate[] = (data ?? []).filter(row => row.id !== myId).map(row => ({
        id: row.id, first_name: row.first_name, bio: row.bio, photo_url: row.photo_url,
        checkedInAt: row.checked_in_at,
        justArrived: now - Date.parse(row.checked_in_at) < JUST_ARRIVED_MS,
        venueNightId: row.venue_night_id,
        likeToken: row.like_token,
      }));
      return profiles;
    },
    []
  );

  // Count the first successfully loaded live feed that reaches the room. The
  // server deduplicates across reloads and devices; a failed load is missing.
  useEffect(() => {
    const signal = session.current.signal;
    const nightId = venueNight?.venue_night_id;
    if (signal.aborted || !nightId || status !== "ready" || showDoorway || feedLoadedNightId !== nightId ||
        feedValidation !== 'verified' || !matchingConsent.verified || !matchingConsent.state?.active ||
        arrivalRecorded.current.has(nightId) || arrivalPending.current.has(nightId)) return;
    arrivalPending.current.add(nightId);
    void supabase.rpc("record_room_arrival", {
      p_venue_night_id: nightId,
      p_visible_count: candidates.filter((candidate) => !matchedIds.has(candidate.id)).length,
    }).abortSignal(signal).then(({ error }) => {
      if (signal.aborted) return;
      arrivalPending.current.delete(nightId);
      if (!error) arrivalRecorded.current.add(nightId);
    });
  }, [candidates, matchedIds, venueNight, status, showDoorway, feedLoadedNightId,
      feedValidation, matchingConsent.verified, matchingConsent.state?.active]);

  // Aggregate eligible attendance comes from the participant-safe projection,
  // never from other participants' presence rows. Invisible participants count
  // because visibility controls discovery, not whether someone is at the bar.
  const loadRoomCount = useCallback(async (venueId: string, signal = session.current.signal) => {
    const { data, error } = await supabase
      .from("venue_night_public_state")
      .select("participant_count")
      .eq("venue_id", venueId)
      .eq("venue_night_id", venueNightRef.current?.venue_night_id ?? "")
      .abortSignal(signal)
      .maybeSingle();
    if (error && !signal.aborted) throw error;
    return data?.participant_count ?? null;
  }, []);

  // Active matches for this venue night plus their unread counts. Shared by
  // the bootstrap and every resync (foreground return, realtime re-subscribe).
  const loadMatches = useCallback(
    async (venueId: string, myId: string, signal = session.current.signal) => {
      const { data: matchRows, error: matchError } = await supabase
        .from("matches")
        .select("id, profile_a, profile_b, expires_at, created_at")
        .eq("venue_id", venueId)
        .gt("expires_at", new Date().toISOString())
        .abortSignal(signal);
      if (signal.aborted) return { matches: [], unread: {}, messageIds: [] };
      if (matchError) throw matchError;
      const activeMatches = (
        await Promise.all(
          ((matchRows ?? []) as MatchRow[]).map(async (m): Promise<ActiveMatch | null> => {
            const otherId = m.profile_a === myId ? m.profile_b : m.profile_a;
            const other = await loadProfileById(otherId, signal);
            return other
              ? {
                  id: m.id,
                  other,
                  createdAt: m.created_at,
                  latestMessageAt: null,
                }
              : null;
          })
        )
      ).filter((m): m is ActiveMatch => m !== null);
      if (signal.aborted) return { matches: [], unread: {}, messageIds: [] };
      const { latestMessageByMatchId, unread, messageIds } = await loadMatchMessages(
        activeMatches.map((match) => match.id), myId, signal);
      return {
        matches: activeMatches.map((match) => ({
          ...match,
          latestMessageAt: latestMessageByMatchId[match.id] ?? null,
        })),
        unread,
        messageIds,
      };
    },
    [loadProfileById]
  );

  // Full resync of the live room. Realtime drips changes while the tab is up,
  // but after a background stint or a websocket drop we don't replay missed
  // events — we just re-photograph the room. A match that landed while we were
  // away still gets its reveal.
  const readRoom = useCallback(async (refreshSignal: AbortSignal, current: () => boolean): Promise<RefreshOutcome> => {
    const myProfile = meRef.current;
    if (!venue || !myProfile) return true;
    if (statusRef.current !== "ready" && statusRef.current !== "invisible") {
      return true;
    }
    const cancellation = combineAbortSignals([session.current.signal, refreshSignal]);
    const signal = cancellation.signal;
    if (signal.aborted) { cancellation.dispose(); return true; }
    const revision = ++roomRevision.current;
    const generation = photoGeneration();
    const participantRevision = participantGeneration();
    setFeedValidation('loading');
    try {
      const [nextCandidates, count, matchState, likesState, ownerState, presenceState] = await Promise.all([
        loadCandidates(venue.id, myProfile.id, signal),
        loadRoomCount(venue.id, signal),
        loadMatches(venue.id, myProfile.id, signal),
        supabase.from("likes").select("liked_id").eq("venue_id", venue.id).eq("liker_id", myProfile.id).abortSignal(signal),
        loadProfileById(myProfile.id, signal),
        supabase.from('presence').select('id,left_at,is_visible').eq('id',activePresenceId ?? '').eq('profile_id',myProfile.id).abortSignal(signal).maybeSingle(),
      ]);
      if (signal.aborted || !current()) return false;
      // Newer local work superseded this read; it is skipped, not failed (#483).
      if (participantRevision !== participantGeneration() || generation !== photoGeneration() || revision !== roomRevision.current) return REFRESH_DEFERRED;
      if (likesState.error) throw likesState.error;
      if (presenceState.error) throw presenceState.error;
      if (!presenceState.data || presenceState.data.left_at) {
        // The lifecycle watcher owns the precise closed-night screen.
        setCandidates([]); return true;
      }
      if (ownerState) setMe(previous => previous && previous.first_name === ownerState.first_name && previous.bio === ownerState.bio && previous.photo_url === ownerState.photo_url ? previous : ownerState);
      setStatus(presenceState.data.is_visible ? 'ready' : 'invisible');
      const visibleNow = presenceState.data.is_visible;
      const nightId = venueNightRef.current?.venue_night_id ?? nextCandidates[0]?.venueNightId ?? "";
      const remembered = rememberedFeed(myProfile.id, nightId);
      setCandidates(previous => visibleNow ? feedOrder(previous, nextCandidates, feedSeed(myProfile.id, nightId), remembered) : []);
      if (presenceState.data.is_visible) {
        setFeedLoadedNightId(venueNightRef.current?.venue_night_id ?? null);
      }
      setRoomCount(count);
      // A pending gesture must not keep an ineligible discovery card on screen.
      // Its social projections are reconciled after the command settles (#231).
      if (pendingLikesRef.current.size) return REFRESH_DEFERRED;
      setLikedIds(new Set(likesState.data.map(row => row.liked_id)));
      // Safety dialogs keep their stable target, but must discard rejected text too.
      const refreshedProfiles = new Map([...nextCandidates, ...matchState.matches.map(item => item.other)].map(item => [item.id, item]));
      const refreshTarget = (target: PublicProfile | null) => target ? refreshedProfiles.get(target.id) ?? { ...target, first_name: null, bio: null } : null;
      setReportTarget(refreshTarget);
      setBlockTarget(refreshTarget);
      setMatches(matchState.matches);
      setMatchedIds(new Set(matchState.matches.map((m) => m.other.id)));
      setUnreadByMatchId(matchState.unread);
      countedMessageIds.current = new Set(matchState.messageIds);
      // A match not revealed yet is picked up by the reveal queue below.
      setNewMatch(current => current && (matchState.matches.find(match => match.id === current.id) ?? null));
        setFeedValidation('verified');
      return true;
    } catch {
      // An uncertain refresh must not preserve an actionable stale authorization.
      if (!signal.aborted && current() && revision === roomRevision.current) {
        setFeedValidation('error');
        setFeedLoadedNightId(null);
      }
      return false;
    } finally {
      cancellation.dispose();
    }
  }, [venue, activePresenceId, loadCandidates, loadRoomCount, loadMatches, loadProfileById, setRoomCount, setStatus]);

  const roomRefresh = useRef<ReturnType<typeof createParticipantRefresh> | null>(null);
  useEffect(() => {
    const refresh = createParticipantRefresh(readRoom);
    roomRefresh.current = refresh;
    return () => { refresh.dispose(); if (roomRefresh.current === refresh) roomRefresh.current = null; };
  }, [readRoom]);
  const resyncRoom = useCallback((immediate = false): Promise<RefreshOutcome> => roomRefresh.current?.request(immediate) ?? Promise.resolve(false), []);

  // Reveal queue (#479): every match this browser has not revealed yet gets its
  // reveal once the room is on screen, one at a time, including a match that
  // landed while the guest was on another page or the tab was reloaded.
  // It waits behind the first-entry primer, which explains the room first.
  // A reveal counts as seen only when the guest leaves it by one of its two
  // exits: a page reloaded while it is on screen shows it again on the next
  // entry instead of losing it.
  const myId = me?.id;
  const primerOpen = showRoomHint && candidates.some(candidate => !matchedIds.has(candidate.id));
  useEffect(() => {
    if (!myId || status !== "ready" || newMatch) return;
    const next = !primerOpen && matches.find(match => !revealedMatchIds.current.has(match.id));
    if (next) setNewMatch(next);
  }, [myId, status, newMatch, matches, primerOpen]);
  const markRevealSeen = (match: ActiveMatch) => {
    revealedMatchIds.current.add(match.id);
    if (myId) storeRevealedMatches(myId, revealedMatchIds.current);
  };

  useEffect(() => {
    if (!resources.social) return;
    const refresh = () => { void resyncRoom(); };
    window.addEventListener(PHOTO_REFRESH_EVENT, refresh);
    window.addEventListener(PARTICIPANT_EVENT, refresh);
    refresh(); // Close the subscription/bootstrap gap, including a hidden-tab edit.
    return () => {
      window.removeEventListener(PHOTO_REFRESH_EVENT, refresh);
      window.removeEventListener(PARTICIPANT_EVENT, refresh);
    };
  }, [resyncRoom, resources.social]);

  // Bootstrap: session, profile, venue, check-in, then the live room state.
  useEffect(() => {
    if (!identityCurrent.current) return;
    const entrySession = session.current;
    const signal = entrySession.restart();
    let observingIdentity = true;
    const observeIdentity = createVenueIdentityGuard(() => {
      // Stop commands, timers, subscriptions and pending reads synchronously,
      // before React replaces every piece of owner-specific room state.
      identityCurrent.current = false;
      entrySession.stop();
      roomRefresh.current?.dispose();
      onIdentityChange();
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, authSession) => {
      if (observingIdentity) observeIdentity(authSession?.user.id ?? null);
    });
    (async () => {
      // Arrival vs re-entry: the doorway plays in full (and is held for a
      // readable minimum) only the first time this session; a re-entry stays a
      // quiet ambient beat.
      const isArrival = !hasEnteredThisSession(venueSlug);
      setShowDoorway(isArrival);
      // The readable minimum runs from the instant the threshold actually
      // paints, not from mount: it now waits on the entry prerequisites, so a
      // slow bootstrap would otherwise burn the whole floor before showing
      // anything and turn the ceremony back into a flash.
      let doorwayShownAt: number | null = null;
      const openDoorway = () => {
        doorwayShownAt = Date.now();
        setEntryEligible(true);
      };
      setStatus("loading");
      clearRoom();
      try {
        const returnNight = new URLSearchParams(window.location.search).get('reviewNight');
        if (returnNight !== null && !isUuid(returnNight)) { setStatus('offHours'); return; }
        if (!isVenueSlug(venueSlug)) {
          setStatus("notfound");
          return;
        }
        const user = await ensureAnonSession();
        if (signal.aborted || !observeIdentity(user.id)) return;

        // Re-entry resolves the current venue, profile and access from scratch.
        // Slug changes additionally remount this keyed session.
        setStatus("loading");
        setErrorMsg("");
        setVenue(null);
        setVenueNight(null);
        setMe(null);
        setJustLeftVenue(false);
        setEntryEligible(false);

        // The participant's own profile reads need only the session: start
        // them beside the venue lookup instead of after it (#640). Awaited
        // below; an early exit must not leave an unhandled rejection.
        const ownReads = Promise.all([
          loadProfileById(user.id, signal),
          supabase.from("profile_private").select("adult_confirmed_at")
            .eq("id", user.id).abortSignal(signal).maybeSingle(),
        ]);
        ownReads.catch(() => undefined);

        // Participants cannot list venues: the slug in the URL is the only
        // way to resolve one (SEC-001).
        const { data: venueRow, error: venueError } = await supabase
          .rpc("venue_by_slug", { p_slug: venueSlug })
          .abortSignal(signal).maybeSingle();
        if (venueError) throw venueError;
        if (signal.aborted) return;
        if (!venueRow) {
          setStatus("notfound");
          return;
        }
        // The scan is recorded while the night is read, one round trip
        // instead of two. Both are awaited together below: as before, the scan
        // is settled before this entry goes anywhere (onboarding, a closed
        // night, check-in), so no scan is lost to a redirect and the night
        // report keeps scan before arrival (#640).
        const scan = supabase.rpc("record_venue_scan", {
          p_venue_id: venueRow.id,
        }).abortSignal(signal).then(({ error: scanError }) => {
          if (scanError) console.warn("Could not record venue scan", scanError);
        });

        setVenue(venueRow);

        // Resolve the participant lifecycle before asking anyone to create a
        // profile. A closed venue is a dead end; waiting/live are the only
        // states that should continue into onboarding and check-in.
        const [{ data: nightRows, error: nightStateError }] = await Promise.all([
          supabase.rpc("venue_night_state", { p_venue_id: venueRow.id }).abortSignal(signal),
          scan,
        ]);
        if (nightStateError) throw nightStateError;
        if (signal.aborted) return;
        const openNight = nightRows?.find(
          (night) => (night.status === "waiting" || night.status === "live") && (!returnNight || night.venue_night_id === returnNight)
        );

        // sessionStorage binds a refreshed tab to the exact night it entered.
        // That lets the safe projection restore a manual pause, cancellation,
        // or scheduled end after presence has been closed and the entry RPC no
        // longer returns a terminal night. Ordinary entry prefers a newly open
        // night; a correction return stays bound to its original attendance.
        const rememberedNightId = returnNight ?? storageGet("sessionStorage",
          venueNightSessionKey(venueSlug)
        );
        let rememberedNight: VenueNightState | null = null;
        if (!openNight && rememberedNightId) {
          const { data, error } = await supabase
            .from("venue_night_public_state")
            .select(
              "venue_night_id, status, participant_count, launch_threshold, guaranteed_launch_at, closes_at, terminal_reason, updated_at"
            )
            .eq("venue_id", venueRow.id)
            .eq("venue_night_id", rememberedNightId)
            .abortSignal(signal).maybeSingle();
          if (error) throw error;
          rememberedNight = data;
        }
        if (signal.aborted) return;

        const initialNight: VenueNightState | null = openNight
          ? { ...openNight, terminal_reason: null, updated_at: "" }
          : rememberedNight;
        if (!initialNight) {
          setStatus("offHours");
          return;
        }
        venueNightRef.current = initialNight;
        setVenueNight(initialNight);
        setRoomCount(initialNight.participant_count);
        if (initialNight.terminal_reason === "cancelled") {
          setStatus("cancelled");
          return;
        }
        if (initialNight.terminal_reason === "scheduled_end") {
          setStatus("ended");
          return;
        }
        if (initialNight.status === "closed") {
          setStatus("paused");
          return;
        }

        const profilePath = `/profile?venue=${encodeURIComponent(venueSlug)}`;
        const [myProfile, { data: privateProfile, error: privateError }] = await ownReads;
        if (signal.aborted) return;
        if (!myProfile) {
          router.replace(profilePath);
          return;
        }

        if (privateError) throw privateError;
        if (!privateProfile?.adult_confirmed_at) {
          router.replace(profilePath);
          return;
        }

        setMe(myProfile);

        // Resolve this exact venue-night from durable presence history before
        // check-in. Returning to an old URL after leaving must stay checked out
        // until the participant explicitly asks to join again.
        const { data: presenceRows, error: presenceHistoryError } = await supabase
          .from("presence")
          .select("id, left_at, is_visible")
          .eq("profile_id", user.id)
          .eq("venue_night_id", initialNight.venue_night_id)
          .order("checked_in_at", { ascending: false }).abortSignal(signal);
        if (presenceHistoryError) throw presenceHistoryError;
        if (signal.aborted) return;
        const reentryRequested = reentryRequestedRef.current;
        reentryRequestedRef.current = false;
        const entry = resolveEntryCycle(
          (presenceRows ?? []) as EntryPresence[],
          reentryRequested
        );
        if (entry.kind === "checked-out" || returnNight && entry.kind === 'check-in' && !reentryRequested) {
          setStatus("left");
          return;
        }

        // Every prerequisite is now resolved and this participant really is
        // walking in: open the threshold so it covers check-in and the room
        // load instead of the profile lookup that may still bounce to
        // onboarding.
        openDoorway();

        let presenceRow: EntryPresence & { venue_night_id: string };
        if (entry.kind === "resume") {
          presenceRow = {
            ...entry.presence,
            venue_night_id: initialNight.venue_night_id,
          };
        } else {
          const { data, error: checkInError } = await supabase.rpc("check_in", {
            p_venue_id: venueRow.id,
          }).abortSignal(signal);
          if (checkInError) {
            if (checkInError.message?.includes("venue not open")) {
              if (!signal.aborted) setStatus("offHours");
              return;
            }
            // A founder removed this participant for tonight (#517).
            if (checkInError.message?.includes("ejected from venue")) {
              if (!signal.aborted) setStatus("removed");
              return;
            }
            throw checkInError;
          }
          if (!data) throw new Error("Check-in returned no presence");
          presenceRow = data;
        }
        if (signal.aborted) return;
        setActivePresenceId(presenceRow.id);
        const isVisible = presenceRow.is_visible;
        const venueNightId = presenceRow.venue_night_id;
        storageSet("sessionStorage",
          venueNightSessionKey(venueSlug),
          venueNightId
        );

        // check_in may itself be the threshold-crossing transaction. Read the
        // projection after it commits so the fourth arrival never flashes the
        // waiting room after the night has already launched.
        const { data: projectedNight, error: projectedNightError } = await supabase
          .from("venue_night_public_state")
          .select(
            "venue_night_id, status, participant_count, launch_threshold, guaranteed_launch_at, closes_at, terminal_reason, updated_at"
          )
          .eq("venue_night_id", venueNightId)
          .abortSignal(signal).maybeSingle();
        if (projectedNightError) throw projectedNightError;
        if (signal.aborted) return;
        const currentNight: VenueNightState = projectedNight ?? {
          ...initialNight,
          terminal_reason: null,
        };
        venueNightRef.current = currentNight;
        setVenueNight(currentNight);
        setRoomCount(currentNight.participant_count);

        if (currentNight.terminal_reason === "cancelled") {
          setStatus("cancelled");
          return;
        }
        if (currentNight.terminal_reason === "scheduled_end") {
          setStatus("ended");
          return;
        }
        if (currentNight.status === "closed") {
          setStatus("paused");
          return;
        }
        if (currentNight.status === "waiting") {
          storageSet("sessionStorage", enteredSessionKey(venueSlug), "1");
          setStatus("waiting");
          return;
        }

        // A feed read that a participant invalidation overlapped may list
        // someone no longer authorized, so it is never shown. This entry's own
        // check-in is one of those invalidations: on a first entry its signal
        // routinely lands during this load (#385). Read the feed again behind
        // the doorway until a read is not overlapped, instead of opening the
        // room on its empty state and swapping the feed in a moment later.
        let feedGeneration = participantGeneration();
        const [firstFeed, roomCountData, { data: myLikes }, matchState] =
          await Promise.all([
            isVisible
              ? loadCandidates(
                  venueRow.id,
                  user.id
                )
              : Promise.resolve([]),
            Promise.resolve(currentNight.participant_count),
            supabase
              .from("likes")
              .select("liked_id")
              .eq("venue_id", venueRow.id)
              .gt("expires_at", new Date().toISOString()).abortSignal(signal),
            loadMatches(venueRow.id, user.id),
          ]);
        if (signal.aborted) return;
        // On arrival, start the first card's photo before the room renders:
        // the first card of this guest's own order (feedOrder), not of the
        // server's check-in order, or a card off screen would share the slow
        // network with the one on screen. A match is not a card: its portrait
        // is not loaded for nothing (#640).
        const remembered = rememberedFeed(user.id, venueNightId);
        const firstCard = feedOrder([], firstFeed, feedSeed(user.id, venueNightId), remembered)
          .find(candidate => !matchState.matches.some(match => match.other.id === candidate.id));
        if (firstCard && !knowsProfile(firstCard.id)) prefetchProfilePhoto(firstCard.id, false);
        let candidatesData = firstFeed;
        // Counted from the end of the first load: a slow network must not use
        // the allowance up before a single re-read.
        const settleDeadline = Date.now() + FEED_SETTLE_MS;
        while (isVisible && feedGeneration !== participantGeneration() && Date.now() < settleDeadline) {
          feedGeneration = participantGeneration();
          candidatesData = await loadCandidates(venueRow.id, user.id);
          if (signal.aborted) return;
        }
        const feedSettled = feedGeneration === participantGeneration();

        setCandidates(previous => feedSettled ? feedOrder(previous, candidatesData, feedSeed(user.id, venueNightId), remembered) : []);
        if (isVisible && feedSettled) setFeedLoadedNightId(venueNightId);
        setRoomCount(roomCountData);
        setLikedIds(new Set((myLikes ?? []).map((l) => l.liked_id)));
        // Unreadable storage keeps the old rule rather than replaying every reveal.
        for (const id of readRevealedMatches(user.id) ?? matchState.matches.map(match => match.id)) revealedMatchIds.current.add(id);
        setMatches(matchState.matches);
        setUnreadByMatchId(matchState.unread);
        countedMessageIds.current = new Set(matchState.messageIds);
        setMatchedIds(new Set(matchState.matches.map((m) => m.other.id)));

        // Hold the arrival doorway for its readable minimum even if the room
        // loaded faster, so it reads as a deliberate threshold, never a flash.
        // Re-entries fall through instantly.
        if (isArrival && doorwayShownAt !== null) {
          const remaining = ARRIVAL_MIN_MS - (Date.now() - doorwayShownAt);
          if (remaining > 0) {
            await new Promise<void>((resolve) => {
              const finish = () => {
                clearTimeout(timer);
                signal.removeEventListener("abort", finish);
                resolve();
              };
              const timer = setTimeout(finish, remaining);
              signal.addEventListener("abort", finish, { once: true });
            });
          }
          if (signal.aborted) return;
        }
        if (typeof window !== "undefined") {
          storageSet("sessionStorage", enteredSessionKey(venueSlug), "1");
        }
        setShowDoorway(false);
        setStatus(isVisible ? "ready" : "invisible");
      } catch (e) {
        if (signal.aborted) return;
        console.error(e);
        setStatus("error");
        setErrorMsg(t[preferredLocale(browserLocale())].room.loadError);
      }
    })();
    return () => {
      observingIdentity = false;
      subscription.unsubscribe();
      // Abort only this bootstrap, never a newer entry.
      if (entrySession.signal === signal) entrySession.stop();
    };
  }, [venueSlug, router, loadProfileById, loadCandidates, loadRoomCount, loadMatches, bootNonce, setRoomCount, setStatus, clearRoom, onIdentityChange]);

  // The heartbeat only updates this entry; it never creates a presence.
  useEffect(() => {
    if (!activePresenceId || !resources.heartbeat) return;
    const scope = venueEffect(session.current.signal);
    const beat = async () => {
      if (scope.signal.aborted || document.visibilityState !== "visible") return;
      await supabase.from("presence")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("id", activePresenceId).is("left_at", null).abortSignal(scope.signal);
    };
    const id = window.setInterval(() => { void beat(); }, HEARTBEAT_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible" || scope.signal.aborted) return;
      void beat();
      void resyncRoom(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    scope.signal.addEventListener("abort", () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    }, { once: true });
    return scope.stop;
  }, [activePresenceId, resources.heartbeat, resyncRoom]);

  // Public revisions invalidate the exact owner presence as well as discovery.
  // One queue serializes polling, Realtime and foreground/reconnect repair.
  useEffect(() => {
    if (!venue || !resources.lifecycle || session.current.signal.aborted) return;
    const scope = venueEffect(session.current.signal);
    const signal = scope.signal;
    let verifiedRevision: string | null = null;
    let retryPresence = false;
    const readNight = async (nightId: string) => {
      const { data, error } = await supabase.from("venue_night_public_state")
        .select("venue_night_id, status, participant_count, launch_threshold, guaranteed_launch_at, closes_at, terminal_reason, updated_at")
        .eq("venue_id", venue.id).eq("venue_night_id", nightId)
        .abortSignal(signal).maybeSingle();
      if (error) throw error;
      return data;
    };
    const applyClosure = (night: VenueNightState) => {
      if (night.terminal_reason === "cancelled") { stopRoom("cancelled"); return true; }
      if (night.terminal_reason === "scheduled_end") { stopRoom("ended"); return true; }
      if (night.status === "closed") {
        if (statusRef.current !== "paused") stopRoom("paused");
        return true;
      }
      return false;
    };
    const loadState = coalesceVenueChecks(signal, async (force) => {
      retryPresence ||= force;
      const knownNightId = venueNightRef.current?.venue_night_id;
      if (!knownNightId) {
        if (statusRef.current !== "offHours") return;
        const { data } = await supabase.rpc("venue_night_state", { p_venue_id: venue.id }).abortSignal(signal);
        if (!signal.aborted && data?.some(night => night.status !== "closed")) restartEntry();
        return;
      }
      const nextNight = await readNight(knownNightId);
      if (signal.aborted || !nextNight) return;
      if (applyClosure(nextNight)) return;

      if (activePresenceId && me && (force || retryPresence || verifiedRevision !== nextNight.updated_at)) {
        // A failed forced check also retries on the existing poll, even when
        // the public revision itself has not changed.
        retryPresence = true;
        const { data: presence, error } = await supabase.from("presence")
          .select("id, left_at").eq("id", activePresenceId).eq("profile_id", me.id)
          .abortSignal(signal).maybeSingle();
        if (signal.aborted) return;
        if (error) throw error;
        if (presenceHasEnded(presence, activePresenceId)) {
          // Night closure may have committed between the two reads. Prefer its
          // pause/end/cancellation screen; failed reads retry, never guess.
          const latestNight = await readNight(knownNightId);
          if (signal.aborted || !latestNight) return;
          if (!applyClosure(latestNight)) stopRoom("left");
          return;
        }
        verifiedRevision = nextNight.updated_at;
        retryPresence = false;
      }
      if (signal.aborted) return;
      const revisionChanged = venueNightRef.current?.updated_at !== nextNight.updated_at;
      venueNightRef.current = nextNight;
      setVenueNight(nextNight);
      setRoomCount(nextNight.participant_count);
      if (statusRef.current === "paused" || statusRef.current === "offHours" ||
          (nextNight.status === "live" && statusRef.current === "waiting")) {
        if (statusRef.current === "paused") reentryRequestedRef.current = true;
        // Every waiting phone sees the launch in the same second: spread the
        // re-entries so the bar's Wi-Fi does not take them all at once.
        const spread = window.setTimeout(() => { if (!signal.aborted) restartEntry(); }, LAUNCH_SPREAD_MS * Math.random());
        signal.addEventListener("abort", () => window.clearTimeout(spread), { once: true });
        return;
      }
      if (revisionChanged && !participantSyncAvailable()) { invalidatePhotos(); void resyncRoom(); }
    }, (error) => console.warn("Could not verify venue presence", error));

    const channel = supabase.channel(`venue-night-${venue.id}-${crypto.randomUUID()}`)
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "venue_night_public_state",
        filter: `venue_id=eq.${venue.id}`,
      }, () => { void loadState(); })
      .subscribe((subscriptionStatus) => {
        if (subscriptionStatus === "SUBSCRIBED") void loadState(true);
      });
    // Do not depend on a successful WebSocket connection for the first check.
    void loadState(true);
    const poll = window.setInterval(() => { void loadState(); }, VENUE_NIGHT_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") { void loadState(true); void resyncRoom(true); }
    };
    const onResume = () => { void loadState(true); void resyncRoom(true); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onResume);
    window.addEventListener("online", onResume);
    signal.addEventListener("abort", () => {
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onResume);
      removeVenueChannel(channel);
    }, { once: true });
    return scope.stop;
  }, [venue, me, activePresenceId, resources.lifecycle, status, resyncRoom, setRoomCount, stopRoom, restartEntry]);

  // Realtime: the room fills and empties as people check in / leave. Pure
  // heartbeats (only last_seen_at moved) are skipped — presence has REPLICA
  // IDENTITY FULL so the old row tells us whether anything visible changed;
  // otherwise 30 phones beating every 2 minutes means a full room reload every
  // few seconds on every client. A short trailing throttle coalesces arrival
  // bursts, and a re-subscribe after a socket drop triggers a full resync.
  useEffect(() => {
    if (!venue || !me || !resources.feed || session.current.signal.aborted) return;
    const scope = venueEffect(session.current.signal);
    const signal = scope.signal;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastRefetch = 0;
    const refetch = async () => {
      if (signal.aborted) return;
      lastRefetch = Date.now();
      await resyncRoom();
    };
    const scheduleRefetch = () => {
      if (signal.aborted || timer) return;
      const wait = Math.max(
        0,
        lastRefetch + PRESENCE_REFETCH_THROTTLE_MS - Date.now()
      );
      timer = setTimeout(() => {
        timer = null;
        refetch();
      }, wait);
    };
    let wasSubscribed = false;
    const channel = supabase
      .channel(`presence-${venue.id}-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "presence",
          filter: `venue_id=eq.${venue.id}`,
        },
        (payload) => {
          if (signal.aborted) return;
          if (participantSyncAvailable()) return;
          if (payload.eventType === "UPDATE") {
            const before = payload.old as Partial<PresenceChange>;
            const after = payload.new as PresenceChange;
            // Pure heartbeat: nothing the room can see changed. (Before the
            // replica-identity migration lands, `old` only carries the PK, the
            // comparison fails open and we refetch — the safe fallback.)
            if (
              "left_at" in before &&
              before.left_at === after.left_at &&
              before.is_visible === after.is_visible
            ) {
              return;
            }
          }
          scheduleRefetch();
        }
      )
      .subscribe((subscribeState) => {
        if (signal.aborted || subscribeState !== "SUBSCRIBED") return;
        if (wasSubscribed) resyncRoom(true);
        wasSubscribed = true;
      });
    signal.addEventListener("abort", () => {
      if (timer) clearTimeout(timer);
      removeVenueChannel(channel);
    }, { once: true });
    return scope.stop;
  }, [venue, me, resources.feed, loadCandidates, loadRoomCount, resyncRoom, setRoomCount]);

  // Realtime: a match unlocks the moment a reciprocal like lands (for either side).
  useEffect(() => {
    if (!venue || !resources.social || session.current.signal.aborted) return;
    const scope = venueEffect(session.current.signal);
    const signal = scope.signal;
    let wasSubscribed = false;
    const channel = supabase
      .channel(`matches-${venue.id}-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "matches",
          filter: `venue_id=eq.${venue.id}`,
        },
        () => {
          // A match is the one event worth cutting ahead of a routine reread.
          if (!signal.aborted) void resyncRoom(true);
        }
      )
      .subscribe((subscribeState) => {
        if (signal.aborted || subscribeState !== "SUBSCRIBED") return;
        if (wasSubscribed) resyncRoom(true);
        wasSubscribed = true;
      });

    signal.addEventListener("abort", () => removeVenueChannel(channel), { once: true });
    return scope.stop;
  }, [venue, resources.social, resyncRoom]);

  // Realtime: show a small unread badge when a new message lands in one of my
  // active conversations. This reduces uncertainty without adding read receipts.
  useEffect(() => {
    if (!me || matches.length === 0 || !resources.social || session.current.signal.aborted) {
      return;
    }

    const scope = venueEffect(session.current.signal);
    const signal = scope.signal;
    let wasSubscribed = false;
    const channel = supabase
      .channel(`room-messages-${me.id}-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        (payload) => {
          if (signal.aborted) return;
          const message = payload.new as RoomMessage;
          if (!matchIdsRef.current.has(message.match_id)) return;
          liveMessageEvents.current++;
          setMatches((current) =>
            current.map((match) =>
              match.id === message.match_id &&
              (!match.latestMessageAt ||
                Date.parse(message.created_at) > Date.parse(match.latestMessageAt))
                ? { ...match, latestMessageAt: message.created_at }
                : match,
            ),
          );
          if (message.sender_id === me.id) return;
          if (
            Date.parse(message.created_at) <=
            Date.parse(getReadMarker(message.match_id))
          ) {
            return;
          }
          if (!acceptLiveMessage(countedMessageIds.current, message.id)) return;

          setUnreadByMatchId((prev) => ({
            ...prev,
            [message.match_id]: (prev[message.match_id] ?? 0) + 1,
          }));
        }
      )
      .subscribe((subscribeState) => {
        if (signal.aborted || subscribeState !== "SUBSCRIBED") return;
        if (wasSubscribed) resyncRoom(true);
        wasSubscribed = true;
      });

    signal.addEventListener("abort", () => removeVenueChannel(channel), { once: true });
    return scope.stop;
  }, [matches.length, me, resources.social, resyncRoom]);

  // Realtime alone is not enough for the badges: on weak mobile data the socket
  // can fail to connect or stay half-open, and a guest in the room would never
  // learn their match wrote. Reread the unread counts of the matches already on
  // screen while visible, one request at a time. Matches themselves are not
  // touched here (the participant revision check and full rereads own them),
  // nor is the feed. A failed read stays silent; the next tick tries again.
  useEffect(() => {
    if (!me || matches.length === 0 || !resources.social || session.current.signal.aborted) return;
    const scope = venueEffect(session.current.signal);
    const signal = scope.signal;
    let polling = false;
    const stamp = () => [roomRevision.current, liveMessageEvents.current, participantGeneration()];
    const poll = window.setInterval(() => {
      if (polling || signal.aborted || document.visibilityState !== "visible") return;
      if (statusRef.current !== "ready" && statusRef.current !== "invisible") return;
      const matchIds = [...matchIdsRef.current];
      if (matchIds.length === 0) return;
      polling = true;
      const started = stamp();
      loadMatchMessages(matchIds, me.id, signal).then(({ latestMessageByMatchId, unread, messageIds }) => {
        if (signal.aborted || !pollIsCurrent({ stamp: started, matchIds }, { stamp: stamp(), matchIds: matchIdsRef.current })) return;
        countedMessageIds.current = new Set(messageIds);
        setUnreadByMatchId(current => nextUnread(current, unread));
        setMatches(current => {
          const next = current.map(match => {
            const latest = latestMessageByMatchId[match.id] ?? null;
            return latest && latest !== match.latestMessageAt ? { ...match, latestMessageAt: latest } : match;
          });
          return next.some((match, index) => match !== current[index]) ? next : current;
        });
      }, () => {}).finally(() => { polling = false; });
    }, ROOM_UNREAD_POLL_MS);
    signal.addEventListener("abort", () => window.clearInterval(poll), { once: true });
    return scope.stop;
  }, [matches.length, me, resources.social]);

  // Re-derive "just arrived" once a minute so tags expire even in a quiet room
  // (the clock is only read in callbacks — render stays pure).
  useEffect(() => {
    if (status !== "ready") return;
    const scope = venueEffect(session.current.signal);
    const id = setInterval(() => {
      if (scope.signal.aborted) return;
      const now = Date.now();
      setCandidates((prev) => {
        let changed = false;
        const next = prev.map((candidate) => {
          const fresh =
            now - Date.parse(candidate.checkedInAt) < JUST_ARRIVED_MS;
          if (fresh === candidate.justArrived) return candidate;
          changed = true;
          return { ...candidate, justArrived: fresh };
        });
        return changed ? next : prev;
      });
    }, 60_000);
    scope.signal.addEventListener("abort", () => clearInterval(id), { once: true });
    return scope.stop;
  }, [status]);

  // Scroll anchoring: when the list changes (someone above the thumb leaves,
  // someone new appends below), keep the profile currently in view exactly in
  // place — the feed must never move under the thumb — and cue fresh arrivals
  // instead of letting anything shift.
  const visibleFeedKey = candidates
    .filter((c) => !matchedIds.has(c.id))
    .map((c) => c.id)
    .join("|");
  useLayoutEffect(() => {
    const ids = visibleFeedKey ? visibleFeedKey.split("|") : [];
    const prevIds = feedIdsRef.current;
    feedIdsRef.current = ids;
    const el = feedRef.current;
    if (!el || el.clientHeight === 0) return;
    const anchorId = anchorIdRef.current;
    if (anchorId) {
      const idx = ids.indexOf(anchorId);
      if (idx >= 0) {
        const top = idx * el.clientHeight;
        if (Math.abs(el.scrollTop - top) > 2) el.scrollTop = top;
      } else {
        // The anchored person left: whoever slid into the slot is now on screen.
        anchorIdRef.current = ids[Math.round(el.scrollTop / el.clientHeight)] ?? null;
      }
    }
    const transition = feedTransition(prevIds, ids);
    if (transition === "arrival") {
      // The cue leads to the first profile not seen yet: keep an earlier target
      // while its cue is still showing and the profile is still here.
      const target = arrivalTargetRef.current;
      if (!target || !ids.includes(target)) arrivalTargetRef.current = firstArrival(prevIds, ids);
      setArrivalCue(true);
      if (arrivalCueTimerRef.current) clearTimeout(arrivalCueTimerRef.current);
      arrivalCueTimerRef.current = setTimeout(() => {
        arrivalTargetRef.current = null;
        setArrivalCue(false);
      }, 5_000);
    }
    // The other direction (#118): the feed drained under the thumb, because the
    // last profile left, blocked us, or turned into a match. The empty room
    // takes over, and it says so rather than appearing out of nowhere.
    if (transition === "drained") {
      setFeedDrained(true);
      if (feedDrainedTimerRef.current) clearTimeout(feedDrainedTimerRef.current);
      feedDrainedTimerRef.current = setTimeout(
        () => setFeedDrained(false),
        6_000
      );
    }
  }, [visibleFeedKey]);

  // Remember which profile is under the thumb; the anchoring effect restores it.
  function handleFeedScroll() {
    const el = feedRef.current;
    if (!el || el.clientHeight === 0) return;
    const index = Math.round(el.scrollTop / el.clientHeight);
    anchorIdRef.current = feedIdsRef.current[index] ?? null;
  }

  // The card on screen right now, from the feed's real scroll position. No
  // scroll event fires when a card leaves or the feed remounts, so a remembered
  // id can name someone else; an irreversible block must never rely on it.
  function toggleRoomMenu() {
    if (roomMenuOpen) {
      setRoomMenuOpen(false);
      return;
    }
    const el = feedRef.current;
    const onScreen = el && el.clientHeight > 0
      ? feedIdsRef.current[Math.round(el.scrollTop / el.clientHeight)] ?? null
      : null;
    if (onScreen) anchorIdRef.current = onScreen;
    setMenuTargetId(onScreen);
    setRoomMenuOpen(true);
  }

  function jumpToNewestArrival() {
    const el = feedRef.current;
    const index = arrivalTargetRef.current ? feedIdsRef.current.indexOf(arrivalTargetRef.current) : -1;
    if (el) el.scrollTo({ top: index >= 0 ? index * el.clientHeight : el.scrollHeight, behavior: "smooth" });
    arrivalTargetRef.current = null;
    setArrivalCue(false);
  }

  // A failed verification closes commands until a retry succeeds. One still in
  // progress does not: the last verified card stays actionable and the server
  // authorization decides, so a routine refresh never delays or drops a like.
  const likeBlocked = (!matchingConsent.verified && !matchingConsent.loading) || feedValidation === 'error';

  async function toggleLike(candidate: Candidate, fromQueue = false) {
    if (!matchingConsent.state?.active || likeBlocked) return;
    const signal = session.current.signal;
    if (signal.aborted || !photoState.state || photoState.state.correction_required) return;
    if (!me || !venue) return;
    const wasLiked = likedIds.has(candidate.id);
    if (pendingLikesRef.current.has(candidate.id) || pendingLikeIds.has(candidate.id)) {
      // A tap toggles what the heart shows, including an earlier held gesture.
      const held = fromQueue ? undefined : queuedLikes.get(candidate.id);
      const shown = held ? held === "like" : wasLiked;
      const action = shown ? "unlike" : "like";
      setQueuedLikes((prev) => new Map(prev).set(candidate.id, action));
      return;
    }
    setLikeNotice(null);
    // Capture exactly the authorization on the card the participant tapped.
    // Never replace a refused token and silently retry the same gesture.
    const command = {
      p_venue_night_id: candidate.venueNightId,
      p_target_id: candidate.id,
      p_action: wasLiked ? "unlike" : "like",
      p_request_id: crypto.randomUUID(),
      p_token: wasLiked ? undefined : candidate.likeToken,
    };
    const showLiked = (liked: boolean) => setLikedIds((prev) => {
      if (prev.has(candidate.id) === liked) return prev;
      const next = new Set(prev);
      if (liked) next.add(candidate.id); else next.delete(candidate.id);
      return next;
    });
    pendingLikesRef.current.add(candidate.id);
    setPendingLikeIds(new Set(pendingLikesRef.current));
    // Show the heart at once; the receipt and the resync below replace it with
    // the server's answer, and a failed resync restores the previous state.
    showLiked(!wasLiked);
    // A like may reveal a match at once: ready both round portraits (#640).
    if (!wasLiked) { prefetchProfilePhoto(me.id); prefetchProfilePhoto(candidate.id); }
    roomRevision.current++;
    let uncertain = false;
    try {
      const { data, error } = await supabase.rpc("write_like", command).abortSignal(signal).single();
      uncertain = Boolean(error) || !data?.accepted;
      if (!signal.aborted) {
        showLiked(data ? data.liked : wasLiked);
        // The receipt already names the match: reveal it now instead of after
        // the full room reread, which then confirms it or takes it down.
        if (data?.accepted && data.match_id && !revealedMatchIds.current.has(data.match_id)) {
          const match: ActiveMatch = {
            id: data.match_id,
            other: { id: candidate.id, first_name: candidate.first_name, bio: candidate.bio, photo_url: candidate.photo_url },
            createdAt: new Date().toISOString(),
            latestMessageAt: null,
          };
          setMatches((prev) => prev.some((item) => item.id === match.id) ? prev : [...prev, match]);
          setMatchedIds((prev) => new Set(prev).add(candidate.id));
          // A reveal already on screen keeps its turn; the queue shows this one next.
          setNewMatch((current) => current ?? match);
        }
      }
    } catch {
      uncertain = true;
      if (!signal.aborted) showLiked(wasLiked);
    } finally {
      if (!signal.aborted) {
        pendingLikesRef.current.delete(candidate.id);
        // Reconcile all three projections even when the network lost the receipt.
        const refreshed = await resyncRoom(true);
        if (!signal.aborted) {
          // A failed reread restores the last confirmed state. A deferred one
          // (another like still in flight, or a fresher signal such as this
          // like's own match) keeps the server receipt and shows no failure.
          if (refreshed === false) showLiked(wasLiked);
          setPendingLikeIds(new Set(pendingLikesRef.current));
          setLikeNotice(refreshed === false
            ? { message: s.likeRefreshFailed }
            : uncertain ? { message: s.likeRefreshNotice } : null);
        }
      }
    }
  }

  // Send held gestures once their card can take a command again, on the card
  // as it was just verified. A failed revalidation drops them; the retry prompt
  // takes over. A gesture that toggled back to the confirmed state sends nothing.
  const flushQueuedLikes = useEffectEvent(() => {
    const blocked = likeBlocked || !matchingConsent.state?.active;
    const ready = [...queuedLikes].filter(([id]) => blocked || !pendingLikeIds.has(id));
    if (!ready.length) return;
    setQueuedLikes((prev) => {
      const next = new Map(prev);
      for (const [id] of ready) next.delete(id);
      return next;
    });
    if (blocked) return;
    for (const [id, action] of ready) {
      const candidate = candidates.find((item) => item.id === id);
      if (!candidate || matchedIds.has(id) || likedIds.has(id) === (action === "like")) continue;
      void toggleLike(candidate, true);
    }
  });
  useEffect(() => {
    if (!queuedLikes.size) return;
    const timer = window.setTimeout(flushQueuedLikes, 0);
    return () => window.clearTimeout(timer);
  }, [queuedLikes, likeBlocked, pendingLikeIds]);

  // Everyone shown tonight stays reportable from "Report someone from tonight",
  // even after a block, a departure or a hidden profile removes them (#482).
  const seenMeId = me?.id, seenNightId = venueNight?.venue_night_id;
  useEffect(() => {
    if (!seenMeId || !seenNightId) return;
    rememberSeenTonight(seenMeId, seenNightId, [...candidates, ...matches.map((match) => match.other)]);
  }, [seenMeId, seenNightId, candidates, matches]);

  async function blockProfile(
    profile: PublicProfile,
    reason: ReportReason,
    note: string
  ) {
    const signal = session.current.signal;
    if (signal.aborted) return;
    if (!me) return;
    if (!isValidText(note, SAFETY_NOTE_MAX_LENGTH, false)) {
      setErrorMsg(s.noteTooLong);
      return;
    }
    roomRevision.current++;
    const { error } = await supabase.from("blocks").insert({
      blocker_id: me.id,
      blocked_id: profile.id,
      venue_id: venue?.id ?? null,
      reason,
      note: note.trim() || null,
    }).abortSignal(signal);
    if (signal.aborted) return;
    if (error && error.code !== "23505") {
      console.error(error);
      setErrorMsg(s.blockError);
      // The attempted block invalidated any in-flight reconciliation too.
      void resyncRoom(true);
      return;
    }

    roomRevision.current++;
    setCandidates((prev) => prev.filter((candidate) => candidate.id !== profile.id));
    setLikedIds((prev) => {
      const next = new Set(prev);
      next.delete(profile.id);
      return next;
    });
    setMatchedIds((prev) => {
      const next = new Set(prev);
      next.delete(profile.id);
      return next;
    });
    setMatches((prev) => prev.filter((match) => match.other.id !== profile.id));
    setNewMatch((current) => (current?.other.id === profile.id ? null : current));
    if (reportTarget?.id === profile.id) setReportTarget(null);
    if (blockTarget?.id === profile.id) setBlockTarget(null);
    setReportSubmitted(false);
    setErrorMsg("");
    // Replace reads invalidated by the safety action, even in a quiet room.
    void resyncRoom(true);
  }

  function openBlock(profile: PublicProfile) {
    setBlockTarget(profile);
    setBlockReason("unsafe_behavior");
    setBlockNote("");
    setBlockReasonOpen(false);
    setBlockAlsoReport(false);
    setErrorMsg("");
  }

  // The modal is itself the confirmation step now (no native window.confirm),
  // and the reason is optional — a default already sits in blockReason.
  async function submitBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!blockTarget || reportInFlight.current) return;
    // The report goes first: the block removes this person from the screen.
    if (blockAlsoReport) {
      if (!isValidText(blockNote, SAFETY_NOTE_MAX_LENGTH, false)) { setErrorMsg(s.noteTooLong); return; }
      if (blockReason === "other" && !blockNote.trim()) {
        setBlockReasonOpen(true);
        setErrorMsg(s.reportNoteRequiredError);
        return;
      }
      const outcome = await sendReport(blockTarget.id, blockReason, blockNote.trim());
      if (outcome === null) return;
      if (outcome !== "sent" && outcome !== "already") {
        setErrorMsg(outcome === "note_required" ? s.reportNoteRequiredError
          : outcome === "not_eligible" ? s.reportEligibilityError : s.reportError);
        return;
      }
    }
    await blockProfile(blockTarget, blockReason, blockNote);
  }

  // One report request at a time: a double tap or a retry on bar Wi-Fi must
  // not become a second report that the server refuses. Null when aborted.
  async function sendReport(reportedId: string, reason: ReportReason, note: string) {
    const signal = session.current.signal;
    const venueNightId = venueNightRef.current?.venue_night_id;
    if (signal.aborted || reportInFlight.current) return null;
    if (!venueNightId) return "failed" as const;
    const request = ++reportRequest.current;
    reportInFlight.current = true;
    setReportSending(true);
    try {
      const { error } = await supabase.rpc("submit_report", {
        p_reported_id: reportedId,
        p_venue_night_id: venueNightId,
        p_reason: reason,
        p_note: note || null,
      }).abortSignal(signal);
      if (signal.aborted) return null;
      if (error) console.error(error);
      return reportOutcome(error);
    } finally {
      if (request === reportRequest.current) {
        reportInFlight.current = false;
        setReportSending(false);
      }
    }
  }

  function openReportSomeone() {
    setRoomMenuOpen(false);
    const nightId = venueNightRef.current?.venue_night_id;
    // Who is on screen now comes first; then everyone seen earlier tonight.
    const onScreen: SeenPerson[] = [...candidates, ...matches.map((match) => match.other)];
    const seen = me && nightId ? readSeenTonight(me.id, nightId) : [];
    const ids = new Set(onScreen.map((person) => person.id));
    setReportSomeone([
      ...onScreen.filter((person, index) => person.id !== me?.id && onScreen.findIndex((other) => other.id === person.id) === index)
        .map(({ id, first_name, photo_url }) => ({ id, first_name, photo_url })),
      ...seen.filter((person) => !ids.has(person.id)),
    ]);
  }

  function openReport(profile: PublicProfile) {
    setReportTarget(profile);
    setReportReason("harassment");
    setReportNote("");
    setReportNoteError("");
    setReportSubmitted(false);
    setReportAlready(false);
    setErrorMsg("");
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    const signal = session.current.signal;
    if (signal.aborted) return;
    event.preventDefault();
    if (!me || !reportTarget) return;

    if (!isValidText(reportNote, SAFETY_NOTE_MAX_LENGTH, false)) {
      setReportNoteError(s.noteTooLong);
      return;
    }
    const trimmedNote = reportNote.trim();
    if (reportReason === "other" && !trimmedNote) {
      setReportNoteError(s.reportNoteRequiredError);
      reportNoteRef.current?.focus();
      return;
    }

    const outcome = await sendReport(reportTarget.id, reportReason, trimmedNote);
    if (outcome === null) return;
    if (outcome === "note_required") {
      setReportNoteError(s.reportNoteRequiredError);
      reportNoteRef.current?.focus();
      return;
    }
    if (outcome === "not_eligible" || outcome === "failed") {
      setErrorMsg(outcome === "not_eligible" ? s.reportEligibilityError : s.reportError);
      return;
    }

    setReportAlready(outcome === "already");
    setReportSubmitted(true);
    setErrorMsg("");
  }

  async function goInvisible() {
    const signal = session.current.signal;
    if (signal.aborted) return;
    if (!me) return;
    const { error } = await supabase
      .from("presence")
      .update({ is_visible: false })
      .eq("profile_id", me.id)
      .eq("id", activePresenceId ?? "")
      .is("left_at", null).abortSignal(signal);
    if (signal.aborted) return;
    if (error) {
      console.error(error);
      setErrorMsg(s.visibilityError);
      return;
    }
    roomRevision.current++;
    setCandidates([]);
    setStatus("invisible");
    setErrorMsg("");
  }

  async function becomeVisible() {
    const signal = session.current.signal;
    if (signal.aborted) return;
    if (!me || !venue) return;
    const { error } = await supabase
      .from("presence")
      .update({ is_visible: true })
      .eq("profile_id", me.id)
      .eq("venue_id", venue.id)
      .eq("id", activePresenceId ?? "")
      .is("left_at", null).abortSignal(signal);
    if (signal.aborted) return;
    if (error) {
      console.error(error);
      setErrorMsg(s.visibilityError);
      return;
    }
    setStatus("ready");
    await resyncRoom();
    if (!signal.aborted) setErrorMsg("");
  }

  // Explicit control over your own presence (women-first): leave the room and
  // disappear from it immediately, without waiting for the nightly rollover.
  function requestLeave() {
    setRoomMenuOpen(false);
    setErrorMsg("");
    setLeaveConfirmationOpen(true);
  }

  function openFeedback(fromLeave: boolean) {
    setRoomMenuOpen(false);
    setFeedbackFromLeave(fromLeave);
    setFeedbackSubmitted(false);
    setFeedbackError("");
    if (fromLeave) setLeaveConfirmationOpen(false);
    setFeedbackOpen(true);
  }

  function closeFeedback() {
    setFeedbackOpen(false);
    setFeedbackError("");
    if (feedbackFromLeave) setLeaveConfirmationOpen(true);
  }

  async function submitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const signal = session.current.signal;
    if (signal.aborted) return;
    if (feedbackPending || !activePresenceId) return;
    if (!isValidText(feedbackBody, VENUE_FEEDBACK_MAX_LENGTH)) {
      setFeedbackError(s.feedbackInvalid);
      return;
    }
    setFeedbackPending(true);
    setFeedbackError("");
    const { error } = await supabase.rpc("submit_venue_feedback", {
      p_presence_id: activePresenceId,
      p_body: feedbackBody,
    }).abortSignal(signal);
    if (signal.aborted) return;
    setFeedbackPending(false);
    if (error) {
      if (error.code === "23505") {
        setFeedbackAlreadySent(true);
        setFeedbackStatusKnown(true);
        setFeedbackError(s.feedbackAlreadySent);
      } else if (error.code === "42501") {
        setFeedbackError(s.feedbackPresenceError);
      } else {
        setFeedbackError(s.feedbackError);
      }
      return;
    }
    setFeedbackAlreadySent(true);
    setFeedbackStatusKnown(true);
    setFeedbackSubmitted(true);
    setFeedbackBody("");
  }

  useEffect(() => {
    if (!me?.id || !venueNight?.venue_night_id || !activePresenceId) return;
    const scope = venueEffect(session.current.signal);
    if (scope.signal.aborted) return scope.stop;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const loadFeedbackStatus = async () => {
      if (scope.signal.aborted) return;
      attempts += 1;
      const { data, error } = await supabase.rpc("has_submitted_venue_feedback", {
        p_venue_night_id: venueNight.venue_night_id,
      }).abortSignal(scope.signal);
      if (scope.signal.aborted) return;
      if (error) {
        console.warn("Could not check venue feedback status", error);
        if (attempts < 3) retry = setTimeout(() => { void loadFeedbackStatus(); }, 1_000);
        return;
      }
      setFeedbackAlreadySent((sent) => sent || data);
      setFeedbackStatusKnown(true);
    };
    void loadFeedbackStatus();
    scope.signal.addEventListener('abort', () => {
      if (retry) clearTimeout(retry);
    }, { once: true });
    return scope.stop;
  }, [me?.id, venueNight?.venue_night_id, activePresenceId]);

  async function leave() {
    const signal = session.current.signal;
    if (!me || !activePresenceId || leavePending || signal.aborted) return;
    setLeavePending(true);
    try {
      const { data, error } = await supabase.from("presence")
        .update({ left_at: new Date().toISOString() })
        .eq("id", activePresenceId).eq("profile_id", me.id).is("left_at", null)
        .select("id, left_at").abortSignal(signal).maybeSingle();
      if (signal.aborted) return;
      if (error) throw error;
      if (!data) {
        const { data: current, error: readError } = await supabase.from("presence")
          .select("id, left_at").eq("id", activePresenceId).eq("profile_id", me.id)
          .abortSignal(signal).maybeSingle();
        if (signal.aborted) return;
        if (readError) throw readError;
        if (!presenceHasEnded(current, activePresenceId)) throw new Error("Presence is still active");
      } else if (!presenceHasEnded(data, activePresenceId)) {
        throw new Error("Departure was not confirmed");
      }
      const offerFeedback = feedbackStatusKnown && !feedbackAlreadySent ? { presenceId: activePresenceId } : null;
      setJustLeftVenue(true);
      stopRoom("left");
      departedFeedbackRef.current = offerFeedback;
      setDepartedFeedback(offerFeedback);
    } catch (error) {
      if (signal.aborted) return;
      console.warn("Could not confirm departure", error);
      setErrorMsg(s.leaveError);
      setLeavePending(false);
    }
  }

  async function submitDepartedFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = departedFeedbackRef.current;
    if (!target || departedState !== "idle") return;
    if (!isValidText(departedBody, VENUE_FEEDBACK_MAX_LENGTH)) {
      setDepartedError(s.feedbackInvalid);
      return;
    }
    setDepartedState("sending");
    setDepartedError("");
    // The room session is stopped once the guest has left: this request has
    // no room signal, so its answer is dropped if the screen moved on.
    const { error } = await supabase.rpc("submit_venue_feedback", {
      p_presence_id: target.presenceId,
      p_body: departedBody,
    });
    if (departedFeedbackRef.current !== target) return;
    if (error) {
      setDepartedState(error.code === "23505" ? "sent" : "idle");
      if (error.code !== "23505") setDepartedError(s.feedbackError);
      return;
    }
    setDepartedState("sent");
    setDepartedBody("");
  }

  async function rejoin() {
    if (!venue || !me) return;
    // The bootstrap resolves whether this night is waiting or live and performs
    // the idempotent check-in. Reusing it prevents a waiting participant from
    // touching any live-room query during re-entry.
    reentryRequestedRef.current = true;
    setShowDoorway(false);
    restartEntry();
  }

  const leaveConfirmation = leaveConfirmationOpen && venue && (
    <Modal
      onClose={() => setLeaveConfirmationOpen(false)}
      dismissable={!leavePending}
      closeLabel={s.leaveStay}
      labelledById="leave-venue-title"
      overlayClassName="z-[70]"
    >
      <p className="night-kicker">{venue.name}</p>
      <h2
        id="leave-venue-title"
        className="font-display mt-3 pr-10 text-3xl font-medium text-cream"
      >
        {s.leaveConfirmTitle}
      </h2>
      <p className="night-muted mt-4 text-sm leading-relaxed">
        {s.leaveConfirmBody}
      </p>
      <p className="mt-3 text-sm leading-relaxed text-blush">
        {s.leavePreserved}
      </p>
      {feedbackStatusKnown && !feedbackAlreadySent && (
        <button type="button" onClick={() => openFeedback(true)} disabled={leavePending}
          className="night-button night-button-secondary mt-5 w-full px-5 py-3 disabled:opacity-60">
          {s.feedbackBeforeLeaving}
        </button>
      )}
      {errorMsg && <p className="night-alert mt-4" role="alert">{errorMsg}</p>}
      <div className="mt-6 grid gap-3">
        <button
          type="button"
          onClick={() => setLeaveConfirmationOpen(false)}
          disabled={leavePending}
          className="night-button night-button-primary px-5 py-4 disabled:opacity-60"
        >
          {s.leaveStay}
        </button>
        <button
          type="button"
          onClick={leave}
          disabled={leavePending}
          className="night-button night-button-secondary px-5 py-4 disabled:opacity-60"
        >
          {leavePending ? s.leaving : s.leave}
        </button>
      </div>
    </Modal>
  );

  const reportModal = reportTarget && (
    <Modal
      onClose={() => setReportTarget(null)}
      showClose={false}
      overlayClassName="z-50"
      labelledById="report-title"
    >
      <form onSubmit={submitReport} noValidate>
        <p className="night-kicker text-[10px]">{s.report}</p>
        <div className="mt-3 flex items-center gap-3">
          <ProfilePhoto profileId={reportTarget.id} src={reportTarget.photo_url}
            name={publishedName(reportTarget.first_name, locale)}
            className="night-photo-ring h-14 w-14 shrink-0 rounded-full object-cover"
          />
          <h2
            id="report-title"
            className="font-display min-w-0 text-2xl font-medium text-cream"
          >
            {s.reportTitle(publishedName(reportTarget.first_name, locale))}
          </h2>
        </div>
        {reportSubmitted ? (
          <>
            <p className="mt-4 text-taupe" aria-live="polite">
              {reportAlready ? s.reportAlready : s.reportSuccess}
            </p>
            <p className="mt-2 text-sm text-taupe">
              {s.reportBlockPrompt}
            </p>
            <div className="mt-6 grid gap-3">
              <button
                type="button"
                onClick={() =>
                  blockProfile(reportTarget, reportReason, reportNote)
                }
                className="night-button night-button-danger px-5 py-3"
              >
                {s.block}
              </button>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="night-button night-button-secondary px-5 py-3"
              >
                {s.reportClose}
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="mt-5 block text-sm font-medium text-taupe">
              {s.reportReason}
              <select
                value={reportReason}
                onChange={(event) => {
                  const reason = event.target.value as ReportReason;
                  setReportReason(reason);
                  if (reason !== "other") setReportNoteError("");
                }}
                className="night-input mt-2 px-4 py-3"
              >
                {REPORT_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {s.reportReasons[reason]}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-4 block text-sm font-medium text-taupe">
              {reportReason === "other"
                ? s.reportNoteRequired
                : s.reportNote}
              <textarea
                ref={reportNoteRef}
                value={reportNote}
                onChange={(event) => {
                  const note = event.target.value;
                  setReportNote(note);
                  if (note.trim()) setReportNoteError("");
                }}
                required={reportReason === "other"}
                aria-invalid={Boolean(reportNoteError) || !isValidText(reportNote, SAFETY_NOTE_MAX_LENGTH, false)}
                aria-describedby={
                  reportNoteError ? "report-note-error" : undefined
                }

                className="night-input mt-2 h-28 resize-none px-4 py-3"
              />
            </label>
            {reportNoteError && (
              <p
                id="report-note-error"
                className="mt-3 text-sm text-blush"
                role="alert"
              >
                {reportNoteError}
              </p>
            )}
            {errorMsg && (
              <p className="night-alert mt-3">{errorMsg}</p>
            )}
            <div className="mt-6 grid gap-3">
              {/* Safety action — never red. A cream-filled affirmative on bordeaux. */}
              <button
                type="submit"
                disabled={reportSending}
                aria-busy={reportSending}
                className="night-button bg-cream px-5 py-3 text-ink disabled:opacity-60"
              >
                {reportSending ? s.reportSending : s.reportSubmit}
              </button>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="night-button night-button-secondary px-5 py-3"
              >
                {s.reportCancel}
              </button>
            </div>
          </>
        )}
      </form>
    </Modal>
  );

  const reportSomeoneModal = reportSomeone && (
    <ReportSomeone
      people={reportSomeone}
      nameOf={(person) => publishedName(person.first_name, locale)}
      onPick={(person) => { setReportSomeone(null); openReport({ ...person, bio: null }); }}
      onClose={() => setReportSomeone(null)}
      s={s}
    />
  );

  const feedbackModal = feedbackOpen && (
    <Modal onClose={closeFeedback} dismissable={!feedbackPending}
      closeLabel={s.reportCancel} labelledById="venue-feedback-title" overlayClassName="z-[80]">
      <h2 id="venue-feedback-title" className="font-display pr-10 text-3xl text-cream">
        {s.feedbackTitle}
      </h2>
      {feedbackSubmitted ? (
        <div className="mt-5">
          <p className="night-muted text-sm" role="status">{s.feedbackThanks}</p>
          <button type="button" onClick={closeFeedback}
            className="night-button night-button-primary mt-6 w-full px-5 py-3">
            {s.feedbackDone}
          </button>
        </div>
      ) : (
        <form onSubmit={submitFeedback} className="mt-5 grid gap-4" noValidate>
          <p className="night-muted text-sm">{s.feedbackPrompt}</p>
          <label htmlFor="venue-feedback-body" className="sr-only">{s.feedbackPlaceholder}</label>
          <textarea id="venue-feedback-body" value={feedbackBody}
            onChange={(event) => setFeedbackBody(event.target.value)}
            placeholder={s.feedbackPlaceholder} rows={5}
            aria-describedby={`venue-feedback-count${feedbackError ? " venue-feedback-error" : ""}`}
            aria-invalid={feedbackError ? true : undefined}
            className="night-input w-full resize-y p-3 text-sm" />
          <p id="venue-feedback-count" className="night-muted text-xs">{Array.from(feedbackBody.trim()).length}/{VENUE_FEEDBACK_MAX_LENGTH}</p>
          {feedbackError && <p id="venue-feedback-error" className="night-alert" role="alert">{feedbackError}</p>}
          <button type="submit" disabled={feedbackPending || feedbackAlreadySent}
            className="night-button night-button-primary px-5 py-3 disabled:opacity-60">
            {feedbackPending ? s.feedbackSending : s.feedbackSubmit}
          </button>
        </form>
      )}
    </Modal>
  );

  if (status === "loading") {
    // Anything short of a confirmed entry stays the ambient night, never
    // room-entry copy: a re-entry (bouncing back from the profile editor, a
    // re-boot), a bootstrap whose prerequisites are still unresolved — a
    // first-ever scanner about to be sent to onboarding lives here (#135) —
    // and a night the authoritative state has not confirmed `live`.
    if (!showDoorway || !entryEligible || !venue || venueNight?.status !== "live") {
      return (
        <main
          className="night-shell flex min-h-[100dvh] flex-col items-center justify-center px-8 py-12 text-cream"
          aria-busy="true"
        >
          <BrandLogo variant="vertical" tone="cream" className="entry-standby w-full max-w-[340px]" />
        </main>
      );
    }
    // Entering = a designed doorway (#103), not a spinner: the check-in RPC and
    // the room load run while this shows, so the threshold names the place
    // before it hands off to the feed. The live-dot beats red because the room
    // really is live. Held for a readable minimum (ARRIVAL_MIN_MS) from the
    // moment it paints, so a fast load still reads as a threshold.
    return (
      <EntryThreshold ember>
        <BrandLogo />
        <p className="night-kicker mt-14">{s.enterKicker}</p>
        <h1 className="font-display mt-3 text-[2.5rem] font-medium leading-[1.03] text-cream">
          {venue.name}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-kicker mt-5 inline-flex items-center gap-2.5">
          <LiveDot />
          {venue.city ? `${venue.city} · ${s.enterLiveTag}` : s.enterLiveTag}
        </p>
        <p className="night-muted mt-7 max-w-[17rem] leading-relaxed">
          {s.enterReassure}
        </p>
      </EntryThreshold>
    );
  }

  if (status === "error") {
    // A real technical failure (anonymous sign-in off, etc.) — neutral tone,
    // no live-dot, no ember: nothing here is live.
    return (
      <EntryThreshold>
        <BrandLogo />
        <hr className="hairline mt-16 w-28" />
        <h1 className="font-display mt-6 text-3xl font-medium leading-tight text-cream">
          {s.errorTitle}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[17rem] leading-relaxed">
          {s.loadError}
        </p>
        <button type="button" onClick={restartEntry} className="night-button night-button-primary mt-8 px-6 py-3">
          {s.retry}
        </button>
      </EntryThreshold>
    );
  }

  if (status === "notfound") {
    // The slug matches no venue. Same threshold language, neutral tone, and a
    // nudge back to the real entry point (the QR at the door).
    return (
      <EntryThreshold>
        <BrandLogo />
        <hr className="hairline mt-16 w-28" />
        <h1 className="font-display mt-6 text-3xl font-medium leading-tight text-cream">
          {s.notFoundTitle}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[17rem] leading-relaxed">
          {s.venueNotFound}
        </p>
      </EntryThreshold>
    );
  }

  if (status === "offHours") {
    return (
      <EntryThreshold ember>
        <BrandLogo />
        <p className="night-kicker mt-14 inline-flex items-center gap-2.5">
          <LiveDot dormant />
          {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
        </p>
        <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
          {s.closedTitle}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[18rem] leading-relaxed">
          {s.closedBody}
        </p>
      </EntryThreshold>
    );
  }

  if (status === "removed") {
    // Neutral on purpose: no reason, no way back in tonight (#517).
    return (
      <EntryThreshold>
        <BrandLogo />
        <p className="night-kicker mt-14">
          {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
        </p>
        <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
          {s.removedTitle}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[18rem] leading-relaxed">
          {s.removedBody}
        </p>
      </EntryThreshold>
    );
  }

  if (status === "waiting" && venue && venueNight) {
    const guaranteedLaunchTime = new Intl.DateTimeFormat(locale, {
      timeZone: venue.timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(venueNight.guaranteed_launch_at));
    return (
      <>
      <PreLaunchWaitingRoom
        venueName={venue.name}
        participantCount={venueNight.participant_count}
        guaranteedLaunchAt={venueNight.guaranteed_launch_at}
        guaranteedLaunchTime={guaranteedLaunchTime}
        hasBio={Boolean(me?.bio)}
        polishPath={`/profile?edit=1&venue=${encodeURIComponent(venueSlug)}`}
        errorMessage={errorMsg}
        onLeave={requestLeave}
        s={s}
      />
      {leaveConfirmation}
      {feedbackModal}
      </>
    );
  }

  if (status === "paused") {
    return (
      <VenueNightNotice
        venue={venue}
        title={s.pausedTitle}
        body={s.pausedBody}
      />
    );
  }

  if (status === "cancelled" || status === "ended") {
    return (
      <VenueNightNotice
        venue={venue}
        title={status === "cancelled" ? s.cancelledTitle : s.endedTitle}
        body={status === "cancelled" ? s.cancelledBody : s.endedBody}
        backHome={s.backHome}
      >
        {/* Every phone in the bar lands here at closing time: say where the
            next dates are announced, as the screen after leaving does (#617). */}
        {status === "ended" && <InstagramCard s={s} />}
      </VenueNightNotice>
    );
  }

  if (status === "left") {
    // Presence ended explicitly or by joining another venue. Re-entry stays an
    // intentional action, but the threshold welcomes the participant back.
    return (
      <EntryThreshold ember>
        <BrandLogo />
        <p className="night-kicker mt-14 inline-flex items-center gap-2.5">
          <LiveDot dormant />
          {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
        </p>
        <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
          {justLeftVenue ? s.departedTitle : s.leftTitle}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[17rem] leading-relaxed">
          {justLeftVenue ? s.departedBody : s.leftBody}
        </p>
        {justLeftVenue ? (
          <>
            <Link
              href="/"
              className="night-button night-button-primary mt-8 w-full max-w-xs px-5 py-4"
            >
              {s.backHome}
            </Link>
            {venue && (
              <button
                onClick={rejoin}
                className="night-button night-button-secondary mt-3 w-full max-w-xs px-5 py-4"
              >
                {s.rejoin}
              </button>
            )}
            {departedFeedback && (
              departedState === "sent" ? (
                <p className="night-muted mt-8 w-full max-w-xs text-sm" role="status">{s.feedbackThanks}</p>
              ) : (
                <form onSubmit={submitDepartedFeedback} className="mt-8 grid w-full max-w-xs gap-3 text-left" noValidate>
                  <h2 className="font-display text-xl text-cream">{s.feedbackTitle}</h2>
                  <p className="night-muted text-sm">{s.feedbackPrompt}</p>
                  <label htmlFor="departed-feedback-body" className="sr-only">{s.feedbackPlaceholder}</label>
                  <textarea id="departed-feedback-body" value={departedBody}
                    onChange={(event) => setDepartedBody(event.target.value)}
                    placeholder={s.feedbackPlaceholder} rows={4}
                    aria-describedby={`departed-feedback-count${departedError ? " departed-feedback-error" : ""}`}
                    aria-invalid={departedError ? true : undefined}
                    className="night-input w-full resize-y p-3 text-sm" />
                  <p id="departed-feedback-count" className="night-muted text-xs">{Array.from(departedBody.trim()).length}/{VENUE_FEEDBACK_MAX_LENGTH}</p>
                  {departedError && <p id="departed-feedback-error" className="night-alert" role="alert">{departedError}</p>}
                  <button type="submit" disabled={departedState === "sending"}
                    className="night-button night-button-secondary px-5 py-3 disabled:opacity-60">
                    {departedState === "sending" ? s.feedbackSending : s.feedbackSubmit}
                  </button>
                </form>
              )
            )}
            {/* #617: where the next dates are announced, once the night is over for them. */}
            <div className="mt-8 w-full max-w-xs">
              <InstagramCard s={s} />
            </div>
          </>
        ) : venue ? (
          <>
          <button
            onClick={rejoin}
            className="night-button night-button-primary mt-8 w-full max-w-xs px-5 py-4"
          >
            {s.rejoin}
          </button>
            <Link
              href="/"
              className="night-button night-button-secondary mt-3 w-full max-w-xs px-5 py-4"
            >
              {s.backHome}
            </Link>
          </>
        ) : null}
      </EntryThreshold>
    );
  }

  if (status === "invisible") {
    // Not a real threshold (you're still checked into the venue), but it
    // shares the same visual language as the other paused/away states:
    // dormant live-dot, hairline, centered header block. The matches list
    // below is the one thing those screens never carry, so it breaks out to
    // the wider room-card column instead of staying pinned to the narrow
    // threshold width.
    return (
      <>
      <main className="night-shell flex min-h-[100dvh] flex-col items-center gap-12 px-6 py-12 text-cream sm:px-8">
        <div className="night-content animate-curtain flex w-full max-w-sm flex-col items-center text-center">
          <BrandLogo />
          <p className="night-kicker mt-14 inline-flex items-center gap-2.5">
            <LiveDot dormant />
            {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
          </p>
          <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
            {s.invisibleTitle}
          </h1>
          <OwnerProfileReview state={profileReview} locale={locale} href={`/profile?edit=1&venue=${encodeURIComponent(venueSlug)}`} />
          {!profileReview.review && <TextCorrectionStatus rows={textCorrections.rows} locale={locale} href={`/profile?edit=1&venue=${encodeURIComponent(venueSlug)}`} />}
          <PhotoStatus sheet consolidated={Boolean(profileReview.review) || profileReview.error} state={photoState.state} locale={locale} href={`/profile?edit=1&venue=${encodeURIComponent(venueSlug)}`} />
          <hr className="hairline mt-6 w-28" />
          <p className="night-muted mt-6 max-w-[18rem] leading-relaxed">
            {s.invisibleBody}
          </p>
          <button
            type="button"
            onClick={becomeVisible}
            className="night-button night-button-primary mt-8 w-full max-w-xs px-5 py-4"
          >
            {s.becomeVisible}
          </button>
          <button
            type="button"
            onClick={requestLeave}
            className="inline-flex min-h-11 items-center px-3 text-xs text-taupe/70 transition-colors hover:text-taupe"
          >
            {s.leave}
          </button>
          <button
            type="button"
            onClick={openReportSomeone}
            className="inline-flex min-h-11 items-center px-3 text-xs text-taupe/70 underline underline-offset-4 transition-colors hover:text-taupe"
          >
            {s.reportSomeone}
          </button>
          {errorMsg && (
            <p className="night-alert mt-4" role="alert">
              {errorMsg}
            </p>
          )}
        </div>
        {matches.length > 0 && (
          <section className="w-full max-w-md text-left">
            <h2 className="night-kicker">{s.activeMatches}</h2>
            <p className="night-muted mt-2 text-sm">{s.conversationHint}</p>
            <div className="mt-4 grid gap-3">
              {matches.map((match) => (
                <div
                  key={match.id}
                  className="night-card-hot relative rounded-2xl p-3"
                >
                  {(unreadByMatchId[match.id] ?? 0) > 0 && (
                    <span className="absolute right-3 top-3 flex h-6 min-w-6 items-center justify-center rounded-full bg-blush px-2 text-xs font-semibold text-ink">
                      {unreadByMatchId[match.id]}
                    </span>
                  )}
                  <Link
                    href={`/chat/${match.id}`}
                    className="flex items-center gap-3"
                    aria-label={s.openConversation(publishedName(match.other.first_name, locale))}
                  >
                    <ProfilePhoto profileId={match.other.id} src={match.other.photo_url}
                      name={publishedName(match.other.first_name, locale)}
                      className="night-photo-ring h-12 w-12 rounded-full object-cover"
                    />
                    <span>
                      <span className="wordmark block text-lg font-semibold text-cream">
                        {publishedName(match.other.first_name, locale)}
                      </span>
                      <span className="block text-sm text-taupe">
                        {s.chat}
                      </span>
                    </span>
                  </Link>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      {leaveConfirmation}
      {feedbackModal}
      {reportModal}
      {reportSomeoneModal}
      </>
    );
  }

  const visible = candidates.filter((c) => !matchedIds.has(c.id));
  const emptyVariant = emptyRoomVariant({ roomCount, roomHadCrowd });
  const showEmptyRoom = visible.length === 0;
  // The person the open ⋯ menu acts on, never a fallback: if they left the feed
  // while the menu was open, their safety actions disappear rather than move to
  // someone else.
  const currentCandidate =
    nameRestricted || profileReview.error || photoState.state?.correction_required || showEmptyRoom ? null :
      visible.find((c) => c.id === menuTargetId) ?? null;
  const totalUnread = matches.reduce(
    (sum, m) => sum + (unreadByMatchId[m.id] ?? 0),
    0
  );
  const orderedMatches = orderMatchesByAttention(matches, unreadByMatchId);
  // The "polish your profile" / "edit my profile" doors are for an already-
  // onboarded user, so they must open the editor (edit=1); without it, /profile
  // sees a complete profile and bounces straight back to the room.
  const polishPath = `/profile?edit=1&venue=${encodeURIComponent(venueSlug)}`;
  const nightEnd = nightEndTime(venueNight?.closes_at, venue?.timezone, locale);

  return (
    <main className="night-shell flex h-dvh min-h-0 flex-col text-cream">
      {!nameRestricted && !profileReview.error && <div className="night-content shrink-0 px-5"><TextCorrectionStatus rows={textCorrections.rows} locale={locale} href={polishPath} /></div>}
      {/* Phone-width column, centered on desktop (the room is a phone in a bar,
          never a grid). The chrome (brand, venue, live count, the single context
          menu, matches) floats over the full-bleed feed as overlays, so the
          photo is always full-screen and the matches pill never shrinks it. */}
      <div className="night-content relative mx-auto min-h-0 w-full max-w-md flex-1 sm:border-x sm:border-champagne/10">
        {/* Floating header: brand + venue + live count (left), one context menu
            (right). pointer-events-none so a swipe over the text still scrolls
            the feed; only the menu re-enables pointer events. */}
        {/* The header and the matches below it share one column, so the matches
            always start under the live count however tall the header grows. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
        <div className="relative z-10 flex items-start justify-between gap-3 p-5">
          <div className="min-w-0">
            <BrandLogo align="start" />
            {/* Venue on its own line so a long name truncates without ever eating
                the live count on the line below. */}
            {venue?.name && (
              <p
                className="mt-1 flex min-w-0 gap-1.5 font-label text-[10px] uppercase tracking-[0.24em] text-cream"
                style={{ textShadow: "0 1px 18px rgba(18,10,15,.95)" }}
              >
                <span data-testid="room-venue-name" className="truncate">{venue.name}</span>
                {nightEnd && <span data-testid="room-night-end" className="shrink-0 text-taupe">· {endsAtVenueMidnight(venueNight?.closes_at, venue?.timezone) ? s.nightEndMidnight : s.nightEnd(nightEnd)}</span>}
              </p>
            )}
            {roomCount !== null && roomCount > 0 && (
              <div
                data-testid="room-live-count"
                className="mt-1 flex items-center gap-2"
                style={{ textShadow: "0 1px 18px rgba(18,10,15,.95)" }}
              >
                <span className="h-[5px] w-[5px] rounded-full bg-red shadow-[0_0_10px_rgba(204,20,54,.85)]" />
                <span className="font-label text-[10px] uppercase tracking-[0.24em] text-taupe">
                  {s.liveStatus(roomCount)}
                </span>
              </div>
            )}
          </div>
          {/* The single, context-aware menu: the visible person's safety actions
              on top, then the room/self actions. Closes on ANY outside tap (the
              old bug was a backdrop stuck behind the sticky bar). */}
          <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="pointer-events-auto relative">
            <button
              type="button"
              aria-label={s.roomActions}
              aria-controls="room-overflow-menu"
              aria-expanded={roomMenuOpen}
              onClick={toggleRoomMenu}
              className={`relative z-50 flex h-10 w-10 items-center justify-center rounded-full border text-cream backdrop-blur transition-[background-color,border-color,transform] duration-200 ease-out active:scale-[0.96] motion-reduce:transition-none ${
                roomMenuOpen
                  ? "border-champagne/45 bg-velvet/90"
                  : "border-champagne/25 bg-velvet/60"
              }`}
            >
              <MoreHorizontal
                aria-hidden
                strokeWidth={1.75}
                className={`h-5 w-5 transition-transform duration-200 ease-out motion-reduce:transition-none ${
                  roomMenuOpen ? "rotate-90" : "rotate-0"
                }`}
              />
            </button>
            <div
              aria-hidden={!roomMenuOpen}
              className={`fixed inset-0 z-40 ${
                roomMenuOpen ? "pointer-events-auto" : "pointer-events-none"
              }`}
              onClick={() => setRoomMenuOpen(false)}
            />
            <div
              id="room-overflow-menu"
              inert={!roomMenuOpen}
              aria-hidden={!roomMenuOpen}
              className={`night-panel absolute right-0 z-50 mt-2 grid max-h-[calc(100dvh-7rem)] w-56 max-w-[calc(100vw-2rem)] origin-top-right overflow-y-auto overscroll-contain gap-2 p-2 transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none ${
                roomMenuOpen
                  ? "visible translate-y-0 scale-100 opacity-100"
                  : "invisible pointer-events-none -translate-y-1 scale-[0.96] opacity-0"
              }`}
            >
              {/* This person, safety (blush, never red). */}
              {currentCandidate && (
                <>
                  <p
                    data-testid="room-menu-profile-name"
                    className="min-w-0 whitespace-normal px-2 pt-1 font-label [overflow-wrap:anywhere] text-[10px] leading-snug uppercase tracking-[0.2em] text-taupe"
                  >
                    {publishedName(currentCandidate.first_name, locale)}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setRoomMenuOpen(false);
                      openReport(currentCandidate);
                    }}
                    className="night-button night-button-danger px-4 py-3 text-xs"
                  >
                    {s.report}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRoomMenuOpen(false);
                      openBlock(currentCandidate);
                    }}
                    className="night-button night-button-danger px-4 py-3 text-xs"
                  >
                    {s.block}
                  </button>
                  <hr className="hairline my-1" />
                </>
              )}
              {/* Never depends on the feed or a match (#482). */}
              <button
                type="button"
                onClick={openReportSomeone}
                className="night-button night-button-secondary px-4 py-3 text-xs"
              >
                {s.reportSomeone}
              </button>
              {/* You and the room. */}
              {me && (
                <Link
                  href={polishPath}
                  onClick={() => setRoomMenuOpen(false)}
                  className="night-button night-button-secondary px-4 py-3 text-center text-xs"
                >
                  {s.editProfile}
                </Link>
              )}
              <LanguageSelector className="justify-center" />
              {feedbackStatusKnown && !feedbackAlreadySent && (
                <button type="button" onClick={() => openFeedback(false)}
                  className="night-button night-button-secondary px-4 py-3 text-xs">
                  {s.giveFeedback}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setRoomMenuOpen(false);
                  goInvisible();
                }}
                className="night-button night-button-secondary px-4 py-3 text-xs"
              >
                {s.goInvisible}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRoomMenuOpen(false);
                  requestLeave();
                }}
                className="mt-1 min-h-11 border-t border-champagne/20 px-4 py-3 text-left text-xs text-taupe transition-colors hover:text-cream"
              >
                {s.leave}
              </button>
            </div>
          </div>
          </div>
        </div>

        {/* Matches: a single match shows the person directly (photo + name),
            tap opens the conversation — no expand step for one person (#173).
            Two or more collapse into a pill (overlapping avatars + count +
            unread) that expands to the full strip on tap; both float over the
            photo and never push it. Tap outside the strip to collapse. */}
        {matches.length > 0 && (
          <div
            ref={matchStackRef}
            data-testid="match-stack"
            className="pointer-events-auto -mt-3 px-5"
          >
            {orderedMatches.length === 1 ? (
              <Link
                href={`/chat/${orderedMatches[0].id}`}
                aria-label={s.openConversation(publishedName(orderedMatches[0].other.first_name, locale))}
                className="night-card-hot inline-flex max-w-full items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 backdrop-blur"
              >
                <span className="relative shrink-0">
                  <ProfilePhoto profileId={orderedMatches[0].other.id} src={orderedMatches[0].other.photo_url}
                    name={publishedName(orderedMatches[0].other.first_name, locale)}
                    className="night-photo-ring h-8 w-8 rounded-full object-cover"
                  />
                  {(unreadByMatchId[orderedMatches[0].id] ?? 0) > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blush px-1 text-[10px] font-semibold text-ink">
                      {unreadByMatchId[orderedMatches[0].id]}
                    </span>
                  )}
                </span>
                <span className="max-w-[9rem] truncate text-sm font-medium text-cream">
                  {publishedName(orderedMatches[0].other.first_name, locale)}
                </span>
              </Link>
            ) : matchesExpanded ? (
              <>
                <div data-testid="match-strip" className="flex items-center gap-2 overflow-x-auto pb-1">
                  {orderedMatches.map((match) => (
                    <div
                      key={match.id}
                      className="night-card-hot flex max-w-full shrink-0 items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 backdrop-blur"
                    >
                      <Link
                        href={`/chat/${match.id}`}
                        className="flex min-w-0 items-center gap-2 transition hover:opacity-80"
                        aria-label={s.openConversation(publishedName(match.other.first_name, locale))}
                      >
                        <span className="relative shrink-0">
                          <ProfilePhoto profileId={match.other.id} src={match.other.photo_url}
                            name={publishedName(match.other.first_name, locale)}
                            className="night-photo-ring h-9 w-9 rounded-full object-cover"
                          />
                          {(unreadByMatchId[match.id] ?? 0) > 0 && (
                            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blush px-1 text-[10px] font-semibold text-ink">
                              {unreadByMatchId[match.id]}
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 truncate text-sm font-medium text-cream">
                          {publishedName(match.other.first_name, locale)}
                        </span>
                      </Link>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setMatchesExpanded(true)}
                aria-label={s.matchesCount(matches.length)}
                className="night-card-hot inline-flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 backdrop-blur"
              >
                <span className="flex items-center">
                  {orderedMatches.slice(0, 3).map((match, i) => (
                    <ProfilePhoto
                      key={match.id}
                      profileId={match.other.id}
                      src={match.other.photo_url}
                      name={publishedName(match.other.first_name, locale)}
                      className={`night-photo-ring h-8 w-8 rounded-full object-cover ${i > 0 ? "-ml-3" : ""}`}
                    />
                  ))}
                </span>
                <span className="text-sm font-medium text-cream">
                  {s.matchesCount(matches.length)}
                </span>
                {totalUnread > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-blush px-1.5 text-[11px] font-semibold text-ink">
                    {totalUnread}
                  </span>
                )}
              </button>
            )}
          </div>
        )}
        {/* Someone new appended below: a cue, never a shift under the thumb.
            It sits in the header column, so it always starts under the live
            count and the match row however tall they grow. */}
        {arrivalCue && !showRoomHint && visible.length > 0 && (
          <div className={`flex justify-center px-5 ${matches.length > 0 ? "mt-2" : "-mt-2"}`}>
            <button
              type="button"
              onClick={jumpToNewestArrival}
              className="night-pill pointer-events-auto max-w-full rounded-full bg-velvet/70 px-3 py-1.5 backdrop-blur"
            >
              {s.newArrivalCue}
            </button>
          </div>
        )}
        </div>

        {/* Transient error, floated below the chrome so nothing shifts layout. */}
        {!profileReview.review && !nameRestricted && !photoState.state?.correction_required && photoState.state?.last_action !== "submitted" && <PhotoStatus sheet consolidated={profileReview.error} state={photoState.state} locale={locale} href={polishPath} />}

        {roomFeedback && !reportTarget && (
          <div className="pointer-events-none absolute inset-x-0 top-[150px] z-20 flex justify-center px-5">
            <p role="status" data-testid={errorMsg ? undefined : "like-notice"} className="night-pill pointer-events-auto rounded-full bg-velvet/80 px-3 py-1.5 text-blush backdrop-blur">
              {roomFeedback}
            </p>
          </div>
        )}

        {matchingConsent.state?.active && ((!matchingConsent.verified && !matchingConsent.loading) || feedValidation === 'error') && (
          <div className="absolute inset-x-0 top-40 z-20 mx-auto max-w-sm rounded-2xl bg-velvet p-4 text-center">
            <p role="status">{!matchingConsent.verified && !matchingConsent.loading
              ? matchingConsentStrings[locale].error : s.likeRefreshFailed}</p>
            <button className="night-button mt-3 px-4 py-3" onClick={() => { void matchingConsent.refresh(); void resyncRoom(); }}>{matchingConsentStrings[locale].retry}</button>
          </div>
        )}

        {!matchingConsent.state?.active ? (
          <div className="flex h-full items-center justify-center px-6"><div className="night-panel max-w-sm rounded-[2rem] p-6 text-center">
            <p role="status" className="text-sm leading-relaxed text-taupe">{matchingConsent.loading
              ? matchingConsentStrings[locale].loading : matchingConsent.verified
                ? matchingConsentStrings[locale].inactive : matchingConsentStrings[locale].error}</p>
            {matchingConsent.verified ? <Link href={polishPath} className="night-button night-button-primary mt-5 flex min-h-11 items-center justify-center px-4 py-3">{matchingConsentStrings[locale].title}</Link>
              : !matchingConsent.loading && <button className="night-button mt-5 px-4 py-3" onClick={() => void matchingConsent.refresh()}>{matchingConsentStrings[locale].retry}</button>}
          </div></div>
        ) : nameRestricted || profileReview.error ? (
          profileReview.review && !profileReview.error
            ? <OwnerProfileReview variant="room" state={profileReview} locale={locale} href={polishPath} />
            : <div className="flex h-full items-center justify-center overflow-y-auto px-5"><div><OwnerProfileReview variant="room" state={profileReview} locale={locale} href={polishPath} />{!profileReview.review && !profileReview.error && <><TextCorrectionStatus rows={textCorrections.rows} locale={locale} href={polishPath} /><PhotoStatus sheet state={photoState.state} locale={locale} href={polishPath} /></>}</div></div>
        ) : photoState.state?.correction_required ? (
          <PhotoStatus variant="room" state={photoState.state} locale={locale} href={polishPath} />
        ) : showEmptyRoom ? (
          /* An empty feed is a moment in the night, not a dead end (#118): an
             honest reframe of what is happening, the bio lever, and where
             the next dates are announced. The feed takes over on its own as soon as
             someone eligible shows up. */
          <EmptyLiveRoom
            variant={emptyVariant}
            hasBio={Boolean(me?.bio)}
            polishPath={polishPath}
            /* A match reveal is acknowledgement enough on its own. */
            notice={feedDrained && !newMatch ? s.empty.feedDrained : null}
            onLeave={requestLeave}
            withMatches={matches.length > 0}
            s={s}
          />
        ) : (
          /* One profile per viewport: recognition, not evaluation. Scrolling
             past someone stores and shows nothing — you can always come back. */
          <div
            ref={feedRef}
            data-testid="profile-feed"
            aria-busy={!matchingConsent.verified || feedValidation !== 'verified'}
            onScroll={handleFeedScroll}
            className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain"
          >
            {visible.map((c) => {
              const heldLike = queuedLikes.get(c.id);
              const liked = heldLike ? heldLike === "like" : likedIds.has(c.id);
              const likePending = pendingLikeIds.has(c.id) || heldLike !== undefined;
              const expanded = expandedId === c.id;
              return (
                <RoomFeedCard
                  locale={locale}
                  key={c.id}
                  candidate={c}
                  liked={liked}
                  likePending={likePending}
                  likeDisabled={likeBlocked}
                  expanded={expanded}
                  s={s}
                  onToggleBio={() =>
                    c.bio &&
                    setExpandedId((current) => (current === c.id ? null : c.id))
                  }
                  onLike={() => !liked && toggleLike(c)}
                  onToggleLike={() => toggleLike(c)}
                />
              );
            })}
          </div>
        )}

      </div>

      {/* First-entry primer: a one-time modal (localStorage-gated) that lands
          right after the arrival ceremony to spell out the discreet double
          opt-in before anyone taps. Shown only once there is a room to explain. */}
      {showRoomHint && visible.length > 0 && (
        <Modal
          onClose={dismissRoomHint}
          showClose={false}
          labelledById="room-hint-title"
          overlayClassName="room-hint-overlay"
          panelClassName="room-hint-panel mt-0"
        >
          <h2
            id="room-hint-title"
            className="font-display text-2xl font-medium text-cream"
          >
            {s.firstTimeHintTitle}
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-taupe">
            {s.firstTimeHintBody}
          </p>
          <button
            type="button"
            onClick={dismissRoomHint}
            className="night-button mt-4 w-full bg-cream px-5 py-2.5 text-ink"
          >
            {s.firstTimeHintDismiss}
          </button>
        </Modal>
      )}

      {newMatch && (
        // Hero #2 — the match reveal. One of the only two full-red screens
        // (docs/design.md): full red-deep radial ground, two overlapping
        // portraits (the match in front behind a fine champagne ring, you
        // receding behind), a low champagne spark where the faces meet. It
        // rises like a curtain, never a jackpot.
        <div className="animate-curtain fixed inset-0 z-50 flex flex-col overflow-hidden bg-red-deep text-cream">
          <div className="reveal-ground pointer-events-none absolute inset-0" />
          <div className="room-grain pointer-events-none absolute inset-0" />

          {/* Scrolls when the text is very large, so both exits stay reachable. */}
          <div data-testid="match-reveal-content" className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 pt-10 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
            <BrandLogo className="mx-auto" />

            <div className="flex flex-1 flex-col items-center justify-center text-center">
              {/* Two overlapping portraits: back = you, front = the match. */}
              <div className="relative mb-9 h-32 w-[13.5rem]">
                <div
                  aria-hidden
                  className="reveal-spark reveal-spark-bloom pointer-events-none absolute -bottom-1.5 left-1/2 h-[9.5rem] w-[13.75rem] -translate-x-1/2 rounded-full"
                />
                {/* Back — you: recedes behind. */}
                <div className="reveal-face-back reveal-portrait-enter absolute left-0 top-0 h-32 w-32 overflow-hidden rounded-full bg-bordeaux">
                  {me?.photo_url && (
                    <ProfilePhoto profileId={me.id} src={me.photo_url}
                      name={publishedName(me.first_name, locale)}
                      className="h-full w-full rounded-full object-cover"
                      initialClassName="text-4xl"
                    />
                  )}
                  <div
                    aria-hidden
                    className="reveal-face-key pointer-events-none absolute inset-0 rounded-full"
                  />
                  <div
                    aria-hidden
                    className="reveal-face-recede pointer-events-none absolute inset-0 rounded-full"
                  />
                </div>
                {/* Front — the match: fine champagne ring, lifted forward. */}
                <div className="reveal-face-front reveal-portrait-enter absolute right-0 top-0 z-10 h-32 w-32 overflow-hidden rounded-full bg-bordeaux [animation-delay:80ms]">
                  <ProfilePhoto profileId={newMatch.other.id} src={newMatch.other.photo_url}
                    name={publishedName(newMatch.other.first_name, locale)}
                    className="h-full w-full rounded-full object-cover"
                    initialClassName="text-4xl"
                  />
                  <div
                    aria-hidden
                    className="reveal-face-key pointer-events-none absolute inset-0 rounded-full"
                  />
                </div>
              </div>

              <p className="night-kicker text-blush">{s.matchKicker}</p>
              <h2 className="wordmark mt-4 text-[min(2.75rem,12vw)] font-medium italic leading-none text-cream">
                {s.matchTitle}
              </h2>
              <hr className="hairline my-6 w-[60px]" />
              <p className="max-w-xs text-sm leading-relaxed text-blush">
                {s.matchBody}
              </p>
            </div>

            <div className="grid w-full max-w-xs shrink-0 gap-3 self-center">
              <Link
                href={`/chat/${newMatch.id}`}
                onClick={() => markRevealSeen(newMatch)}
                className="night-button w-full bg-cream px-5 py-4 text-center text-red-deep transition-transform active:scale-[0.97]"
              >
                {s.openChat}
              </Link>
              <button
                onClick={() => { markRevealSeen(newMatch); setNewMatch(null); }}
                className="night-button w-full border border-cream/40 px-5 py-4 text-cream transition-transform active:scale-[0.97]"
              >
                {s.matchDismiss}
              </button>
            </div>
          </div>
        </div>
      )}

      {reportModal}
      {reportSomeoneModal}

      {blockTarget && (
        <Modal
          onClose={() => setBlockTarget(null)}
          showClose={false}
          overlayClassName="z-50"
          labelledById="block-title"
        >
          <form onSubmit={submitBlock}>
            <p className="night-kicker text-[10px]">{s.block}</p>
            <div className="mt-3 flex items-center gap-3">
              <ProfilePhoto profileId={blockTarget.id} src={blockTarget.photo_url}
                name={publishedName(blockTarget.first_name, locale)}
                className="night-photo-ring h-14 w-14 shrink-0 rounded-full object-cover"
              />
              <h2
                id="block-title"
                className="font-display min-w-0 text-2xl font-medium text-cream"
              >
                {s.blockTitle(publishedName(blockTarget.first_name, locale))}
              </h2>
            </div>
            <p className="mt-3 leading-relaxed text-taupe">{s.blockBody}</p>

            {/* The reason is a moderation signal, not a gate: folded away by
                default (a valid default already sits in blockReason) and only
                revealed if the user wants to say why. */}
            {blockReasonOpen ? (
              <>
                <label className="mt-5 block text-sm font-medium text-taupe">
                  {s.blockReason}
                  <select
                    value={blockReason}
                    onChange={(event) =>
                      setBlockReason(event.target.value as ReportReason)
                    }
                    className="night-input mt-2 px-4 py-3"
                  >
                    {REPORT_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {s.reportReasons[reason]}
                      </option>
                    ))}
                  </select>
                </label>
                <textarea
                  value={blockNote}
                  onChange={(event) => setBlockNote(event.target.value)}
                  aria-invalid={!isValidText(blockNote, SAFETY_NOTE_MAX_LENGTH, false)}
                  placeholder={s.reportNote}
                  className="night-input mt-4 h-28 resize-none px-4 py-3"
                />
              </>
            ) : (
              <button
                type="button"
                onClick={() => setBlockReasonOpen(true)}
                className="mt-4 text-sm text-taupe underline underline-offset-4 transition-colors hover:text-cream"
              >
                {s.blockReasonOptional}
              </button>
            )}

            <label className="mt-4 flex items-start gap-3 text-sm text-taupe">
              <input
                type="checkbox"
                checked={blockAlsoReport}
                onChange={(event) => setBlockAlsoReport(event.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-blush"
              />
              <span>{s.blockAlsoReport}</span>
            </label>
            {errorMsg && <p className="night-alert mt-3">{errorMsg}</p>}
            <div className="mt-6 grid gap-3">
              <button
                type="submit"
                disabled={reportSending}
                className="night-button night-button-danger px-5 py-3 disabled:opacity-60"
              >
                {s.blockSubmit}
              </button>
              <button
                type="button"
                onClick={() => setBlockTarget(null)}
                className="night-button night-button-secondary px-5 py-3"
              >
                {s.reportCancel}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {leaveConfirmation}
      {feedbackModal}
    </main>
  );
}

type RoomStrings = (typeof t)["en"]["room"];

// Room feed card — hero #1, "Sous les projecteurs" (docs/design.md). One
// full-viewport card per person: the photo IS the card, the person emerges
// from a warm key light on near-black, and a layered night treatment (grade →
// key → vignette → grain, in .room-* classes) keeps any photo legible and
// pulls every face into the same venue darkness. The room count lives once, in
// the on-photo header; the ♥ stays discreet until a button tap or double tap on
// the photo. Presentational: all data + state come through props.
function RoomFeedCard({
  candidate,
  liked,
  likePending,
  likeDisabled,
  expanded,
  locale,
  s,
  onToggleBio,
  onLike,
  onToggleLike,
}: {
  candidate: Candidate;
  liked: boolean;
  likePending: boolean;
  likeDisabled: boolean;
  expanded: boolean;
  locale: Locale;
  s: RoomStrings;
  onToggleBio: () => void;
  onLike: () => void;
  onToggleLike: () => void;
}) {
  const c = candidate;
  const lastTapAtRef = useRef(0);
  const heartPressRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const heartReleasedAtRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gestureHeartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [gestureHeart, setGestureHeart] = useState<GestureHeart | null>(null);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (gestureHeartTimerRef.current) clearTimeout(gestureHeartTimerRef.current);
    };
  }, []);

  function handleCardTap(event: ReactMouseEvent<HTMLElement>) {
    const now = Date.now();
    const isDoubleTap = now - lastTapAtRef.current <= DOUBLE_TAP_MS;

    if (isDoubleTap) {
      lastTapAtRef.current = 0;
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      // Double-tap is additive only. A profile that is already liked stays
      // quiet: repeated feedback would imply that another action occurred.
      if (liked || likeDisabled) return;
      onLike();

      // Keep the acknowledgement discreet and consistent with the explicit
      // heart control: one small heart at the touch point for the state change.
      const bounds = event.currentTarget.getBoundingClientRect();
      setGestureHeart({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });
      if (gestureHeartTimerRef.current) clearTimeout(gestureHeartTimerRef.current);
      gestureHeartTimerRef.current = setTimeout(() => {
        setGestureHeart(null);
        gestureHeartTimerRef.current = null;
      }, 700);
      return;
    }

    lastTapAtRef.current = now;
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = setTimeout(() => {
      lastTapAtRef.current = 0;
      singleTapTimerRef.current = null;
      onToggleBio();
    }, DOUBLE_TAP_MS);
  }

  return (
    <section
      onClick={handleCardTap}
      className="relative h-full touch-manipulation snap-start snap-always overflow-hidden bg-bordeaux"
    >
      {/* Full-bleed cinematic photo: the photo IS the card. bg-bordeaux under
          it is the loading/empty ground — never a white flash. */}
      <ProfilePhoto profileId={c.id} src={c.photo_url}
        name={publishedName(c.first_name, locale)}
        className="absolute inset-0 h-full w-full object-cover"
        initialClassName="text-7xl"
      />
      {/* Layered night treatment: grade crushes highlights so even a bright
          selfie stays legible, key lifts the face out of shadow, then vignette
          + grain. All inert so taps fall through to the card. */}
      <div className="room-grade pointer-events-none absolute inset-0" />
      <div className="room-key pointer-events-none absolute inset-0" />
      <div className="room-vignette pointer-events-none absolute inset-0" />
      <div className="room-grain pointer-events-none absolute inset-0" />
      {/* Scrims guarantee text never sits on the raw photo. */}
      <div className="room-top-scrim pointer-events-none absolute inset-x-0 top-0 h-40" />
      <div className="room-identity-scrim pointer-events-none absolute inset-0" />
      {/* Reading the full bio deserves a calmer photo behind it. */}
      {expanded && (
        <div className="pointer-events-none absolute inset-0 bg-velvet/55 transition-opacity" />
      )}
      {gestureHeart && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-10"
          style={{
            left: gestureHeart.x,
            top: gestureHeart.y,
            transform: "translate(-50%, -50%)",
          }}
        >
          <Heart
            aria-hidden
            strokeWidth={0}
            className="gesture-heart h-[52px] w-[52px] fill-red text-red"
          />
        </div>
      )}
      {/* No on-photo header: brand, venue, live count and the single context
          menu (with this person's safety actions) all live in the persistent
          room chrome now, so the card is pure identity. */}
      {/* Centered identity block: arrival kicker, name, bio, one short champagne
          hairline, then the discreet heart pill. Rises softly on mount. */}
      <div className="room-card-enter @container absolute inset-x-6 bottom-11 text-center">
        {c.justArrived && (
          <p className="night-kicker mb-3 text-[10px]">{s.justArrived}</p>
        )}
        <h2
          data-testid="room-profile-name"
          className="wordmark mx-auto line-clamp-2 max-w-full overflow-hidden pb-[0.1em] [overflow-wrap:anywhere] leading-[1.02] text-cream"
          style={{
            fontSize: nameFontSize(publishedName(c.first_name, locale), cardNameRem(publishedName(c.first_name, locale))),
            textShadow: "0 1px 22px rgba(18,10,15,.7)",
          }}
        >
          {publishedName(c.first_name, locale)}
        </h2>
        {c.bio && (
          // Clamped to 2 lines by default so a long bio can never push the
          // heart off-screen; tap anywhere on the card to unfold.
          <p
            className={`mx-auto mt-3 max-w-[250px] wrap-anywhere font-body text-sm font-light leading-relaxed ${
              expanded
                ? "max-h-[45dvh] overflow-y-auto whitespace-pre-line text-cream"
                : "line-clamp-2 text-taupe"
            }`}
            style={{ textShadow: "0 1px 16px rgba(18,10,15,.6)" }}
          >
            {c.bio}
          </p>
        )}
        <hr className="hairline mx-auto my-5 w-16" />
        <button
          // A touch that lands while the feed is still settling stops the
          // scroll and never becomes a click. Act on the finger's release
          // instead, and let the click that may follow pass silently.
          onPointerDown={(event) => {
            heartPressRef.current = event.pointerType === "touch"
              ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
          }}
          onPointerCancel={() => { heartPressRef.current = null; }}
          onPointerUp={(event) => {
            const press = heartPressRef.current;
            heartPressRef.current = null;
            if (!press || press.id !== event.pointerId || likeDisabled) return;
            if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > HEART_TAP_SLOP_PX) return;
            heartReleasedAtRef.current = Date.now();
            onToggleLike();
          }}
          onClick={(event) => {
            event.stopPropagation();
            if (Date.now() - heartReleasedAtRef.current < HEART_CLICK_ECHO_MS) return;
            onToggleLike();
          }}
          disabled={likeDisabled}
          aria-busy={likePending}
          aria-label={liked ? s.removeLike(publishedName(c.first_name, locale)) : s.like}
          className={`heart-button px-8 py-[15px] text-xs ${
            liked ? "heart-liked" : "heart-idle"
          } ${
            likeDisabled ? "cursor-wait" : "cursor-pointer"
          }`}
        >
          <span aria-hidden className="text-base leading-none">
            {liked ? "♥" : "♡"}
          </span>
          {liked ? s.liked : s.like}
        </button>
      </div>
    </section>
  );
}

// A profile photo that can never be a broken full-screen image: on load error
// it falls back to the person's initial on bordeaux. Lazy by default — the
// whole feed is in the DOM and off-screen full-res photos must not all load
// at once on bar wifi.
function ProfilePhoto({ src, name, className, profileId }: {
  src: string | null; name: string; className: string; initialClassName?: string; profileId?: string;
}) {
  return <AuthorizedPhoto circular={className.includes("rounded-full")} src={src} profileId={profileId} alt={name} className={className} loading="lazy" decoding="async" />;
}

// The entry threshold (#103): the full-bleed night as a doorway, shared by
// every pre-feed state (loading, closed, left, error, not-found). The venue is
// the hero on a warm ember; the calm centred column fades in (curtain), then
// hands off to the live feed. Each state composes its own inner content.
function EntryThreshold({
  ember = false,
  children,
}: {
  ember?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="night-shell flex min-h-[100dvh] flex-col items-center justify-center px-8 py-12 text-cream">
      {ember && <div className="entry-ember" aria-hidden />}
      <div className="night-content animate-curtain flex w-full max-w-sm flex-col items-center text-center">
        {children}
      </div>
    </main>
  );
}

function VenueNightNotice({
  venue,
  title,
  body,
  backHome,
  children,
}: {
  venue: Venue | null;
  title: string;
  body: string;
  backHome?: string;
  children?: React.ReactNode;
}) {
  return (
    <EntryThreshold ember>
      <BrandLogo />
      <p className="night-kicker mt-14 inline-flex items-center gap-2.5">
        <LiveDot dormant />
        {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
      </p>
      <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
        {title}
      </h1>
      <hr className="hairline mt-6 w-28" />
      <p
        className="night-muted mt-6 max-w-[18rem] leading-relaxed"
        aria-live="polite"
      >
        {body}
      </p>
      {backHome && (
        <Link
          href="/"
          className="night-button night-button-secondary mt-8 w-full max-w-xs px-5 py-4 text-center"
        >
          {backHome}
        </Link>
      )}
      {children && <div className="mt-8 w-full max-w-xs">{children}</div>}
    </EntryThreshold>
  );
}

// The live signal at the threshold: a red seed with a slow single ping when the
// room is live; a dormant taupe breath when nothing is (closed / after leaving).
function LiveDot({ dormant = false }: { dormant?: boolean }) {
  return (
    <span className={`entry-live${dormant ? " is-dormant" : ""}`} aria-hidden>
      <span className="entry-live-ring" />
      <span className="entry-live-seed" />
    </span>
  );
}
