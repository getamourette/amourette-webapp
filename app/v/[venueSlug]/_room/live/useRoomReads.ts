import { useCallback, useEffect } from "react";
import { feedOrder, feedSeed } from "@/lib/empty-room";
import { combineAbortSignals, participantGeneration, PARTICIPANT_EVENT, REFRESH_DEFERRED, type RefreshOutcome } from "@/lib/participant-refresh";
import { knowsProfile } from "@/lib/photo-cache";
import { supabase } from "@/lib/supabase";
import { PHOTO_REFRESH_EVENT, photoGeneration } from "@/lib/usePhotoState";
import { prefetchProfilePhoto } from "@/components/ProfilePhoto";
import { loadRoomCount } from "../entry/night";
import type { Visit } from "../entry/useVisit";
import { loadCandidates } from "../feed/candidates";
import { rememberedFeed, type Feed } from "../feed/useFeed";
import type { Likes } from "../likes/useLikes";
import { loadMatches } from "../matches/match-reads";
import type { MatchReveal } from "../matches/useMatchReveal";
import type { Matches } from "../matches/useMatches";
import type { PublicProfile, VenueNightState } from "../types";
import { loadProfileById } from "./profile-read";
import type { RoomRefresh } from "./room-refresh";
import type { RoomSession } from "./room-session";

// How long the bootstrap keeps re-reading an invalidated feed before the room
// opens without one and lets the live resync fill it.
const FEED_SETTLE_MS = 2000;

// The two reads of the whole room: the first one, behind the doorway, and the
// reread that repairs everything afterwards. Feed, likes, matches and presence
// are read together and published together on purpose: a card, its heart and
// its match must never come from two different moments of the night. Each part
// decides how it shows its share; this is the only place that knows them all.
export function useRoomReads(
  session: RoomSession,
  refresh: RoomRefresh,
  visit: Visit,
  parts: {
    feed: Feed;
    likes: Pick<Likes, "showRead" | "hasPending">;
    matches: Matches;
    reveal: MatchReveal;
    refreshReportTarget: (refreshed: RefreshProfile) => void;
    refreshBlockTarget: (refreshed: RefreshProfile) => void;
  },
  active: boolean,
) {
  const { venue, presenceId, meRef, nightRef, statusRef, setMe, setStatus, setRoomCount } = visit;
  const { showRead: showFeed, empty: emptyFeed, setValidation, setLoadedNightId } = parts.feed;
  const { showRead: showLikes, hasPending: hasPendingLikes } = parts.likes;
  const { showRead: showMatches } = parts.matches;
  const { recall: recallReveals, reconcile: reconcileReveal } = parts.reveal;
  const { refreshReportTarget, refreshBlockTarget } = parts;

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
    const cancellation = combineAbortSignals([session.signal, refreshSignal]);
    const signal = cancellation.signal;
    if (signal.aborted) { cancellation.dispose(); return true; }
    const revision = refresh.invalidateReads();
    const generation = photoGeneration();
    const participantRevision = participantGeneration();
    setValidation("loading");
    try {
      const [nextCandidates, count, matchState, likesState, ownerState, presenceState] = await Promise.all([
        loadCandidates(venue.id, myProfile.id, signal),
        loadRoomCount(venue.id, nightRef.current?.venue_night_id ?? "", signal),
        loadMatches(venue.id, myProfile.id, signal),
        supabase.from("likes").select("liked_id").eq("venue_id", venue.id).eq("liker_id", myProfile.id).abortSignal(signal),
        loadProfileById(myProfile.id, signal),
        supabase.from("presence").select("id,left_at,is_visible").eq("id", presenceId ?? "").eq("profile_id", myProfile.id).abortSignal(signal).maybeSingle(),
      ]);
      if (signal.aborted || !current()) return false;
      // Newer local work superseded this read; it is skipped, not failed (#483).
      if (participantRevision !== participantGeneration() || generation !== photoGeneration() || revision !== refresh.revision()) return REFRESH_DEFERRED;
      if (likesState.error) throw likesState.error;
      if (presenceState.error) throw presenceState.error;
      if (!presenceState.data || presenceState.data.left_at) {
        // The lifecycle watcher owns the precise closed-night screen.
        emptyFeed();
        return true;
      }
      if (ownerState) setMe(previous => previous && previous.first_name === ownerState.first_name && previous.bio === ownerState.bio && previous.photo_url === ownerState.photo_url ? previous : ownerState);
      setStatus(presenceState.data.is_visible ? "ready" : "invisible");
      if (presenceState.data.is_visible) {
        showFeed(nextCandidates, myProfile.id, nightRef.current?.venue_night_id ?? nextCandidates[0]?.venueNightId ?? "");
        setLoadedNightId(nightRef.current?.venue_night_id ?? null);
      } else {
        emptyFeed();
      }
      setRoomCount(count);
      // A pending gesture must not keep an ineligible discovery card on screen.
      // Its social projections are reconciled after the command settles (#231).
      if (hasPendingLikes()) return REFRESH_DEFERRED;
      showLikes(likesState.data.map(row => row.liked_id));
      // Safety dialogs keep their stable target, but must discard rejected text too.
      const refreshedProfiles = new Map<string, PublicProfile>([...nextCandidates, ...matchState.matches.map(item => item.other)].map(item => [item.id, item]));
      const refreshed: RefreshProfile = (target) => refreshedProfiles.get(target.id) ?? { ...target, first_name: null, bio: null };
      refreshReportTarget(refreshed);
      refreshBlockTarget(refreshed);
      showMatches(matchState);
      // A match not revealed yet is picked up by the reveal queue.
      reconcileReveal(matchState.matches);
      setValidation("verified");
      return true;
    } catch {
      // An uncertain refresh must not preserve an actionable stale authorization.
      if (!signal.aborted && current() && revision === refresh.revision()) {
        setValidation("error");
        setLoadedNightId(null);
      }
      return false;
    } finally {
      cancellation.dispose();
    }
  }, [session, refresh, venue, presenceId, meRef, nightRef, statusRef, setMe, setStatus, setRoomCount,
      showFeed, emptyFeed, setValidation, setLoadedNightId, showLikes, hasPendingLikes,
      showMatches, reconcileReveal, refreshReportTarget, refreshBlockTarget]);

  useEffect(() => refresh.connect(readRoom), [refresh, readRoom]);

  useEffect(() => {
    if (!active) return;
    const reread = () => { void refresh.resync(); };
    window.addEventListener(PHOTO_REFRESH_EVENT, reread);
    window.addEventListener(PARTICIPANT_EVENT, reread);
    reread(); // Close the subscription/bootstrap gap, including a hidden-tab edit.
    return () => {
      window.removeEventListener(PHOTO_REFRESH_EVENT, reread);
      window.removeEventListener(PARTICIPANT_EVENT, reread);
    };
  }, [refresh, active]);

  // The first read of an entry. Publishes nothing once `signal` is aborted.
  const openRoom = useCallback(async (
    { venueId, myId, night, nightId, isVisible }: {
      venueId: string; myId: string; night: VenueNightState; nightId: string; isVisible: boolean;
    },
    signal: AbortSignal,
  ) => {
    // A feed read that a participant invalidation overlapped may list
    // someone no longer authorized, so it is never shown. This entry's own
    // check-in is one of those invalidations: on a first entry its signal
    // routinely lands during this load (#385). Read the feed again behind
    // the doorway until a read is not overlapped, instead of opening the
    // room on its empty state and swapping the feed in a moment later.
    let feedGeneration = participantGeneration();
    const [firstFeed, { data: myLikes }, matchState] = await Promise.all([
      isVisible ? loadCandidates(venueId, myId, signal) : Promise.resolve([]),
      supabase
        .from("likes")
        .select("liked_id")
        .eq("venue_id", venueId)
        .gt("expires_at", new Date().toISOString()).abortSignal(signal),
      loadMatches(venueId, myId, signal),
    ]);
    if (signal.aborted) return;
    // On arrival, start the first card's photo before the room renders:
    // the first card of this guest's own order (feedOrder), not of the
    // server's check-in order, or a card off screen would share the slow
    // network with the one on screen. A match is not a card: its portrait
    // is not loaded for nothing (#640).
    const firstCard = feedOrder([], firstFeed, feedSeed(myId, nightId), rememberedFeed(myId, nightId))
      .find(candidate => !matchState.matches.some(match => match.other.id === candidate.id));
    if (firstCard && !knowsProfile(firstCard.id)) prefetchProfilePhoto(firstCard.id, false);
    let candidates = firstFeed;
    // Counted from the end of the first load: a slow network must not use
    // the allowance up before a single re-read.
    const settleDeadline = Date.now() + FEED_SETTLE_MS;
    while (isVisible && feedGeneration !== participantGeneration() && Date.now() < settleDeadline) {
      feedGeneration = participantGeneration();
      candidates = await loadCandidates(venueId, myId, signal);
      if (signal.aborted) return;
    }
    const feedSettled = feedGeneration === participantGeneration();

    if (feedSettled) showFeed(candidates, myId, nightId); else emptyFeed();
    if (isVisible && feedSettled) setLoadedNightId(nightId);
    setRoomCount(night.participant_count);
    showLikes((myLikes ?? []).map((l) => l.liked_id));
    recallReveals(myId, matchState.matches);
    showMatches(matchState);
  }, [showFeed, emptyFeed, setLoadedNightId, setRoomCount, showLikes, recallReveals, showMatches]);

  return { openRoom };
}
export type RefreshProfile = (target: PublicProfile) => PublicProfile;
export type OpenRoom = ReturnType<typeof useRoomReads>["openRoom"];
