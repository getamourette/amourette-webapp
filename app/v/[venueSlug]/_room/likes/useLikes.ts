import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { prefetchProfilePhoto } from "@/components/ProfilePhoto";
import { supabase } from "@/lib/supabase";
import type { Visit } from "../entry/useVisit";
import type { Candidate } from "../feed/candidates";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import type { RoomStrings } from "../types";

// The guest's own likes: what each heart shows, the command behind a tap, and
// the one line that says a like could not be confirmed.
export function useLikes(
  session: RoomSession,
  refresh: RoomRefresh,
  { me, venue, candidates, matchedIds, allowed, blocked, s, onMatch }: Pick<Visit, "me" | "venue"> & {
    candidates: Candidate[];
    matchedIds: Set<string>;
    // Consent is active and the guest's own photo is not waiting for a correction.
    allowed: { consent: boolean; photo: boolean };
    // A failed verification closes commands until a retry succeeds. One still in
    // progress does not: the last verified card stays actionable and the server
    // authorization decides, so a routine refresh never delays or drops a like.
    blocked: boolean;
    s: RoomStrings;
    // The receipt already names the match: reveal it now instead of after
    // the full room reread, which then confirms it or takes it down.
    onMatch: (matchId: string, candidate: Candidate) => void;
  },
) {
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const pendingRef = useRef(new Set<string>());
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  // The state each participant last asked for while their card could not take
  // a command: during a revalidation, or while an earlier command for the same
  // card is still being confirmed. Held, never dropped, and sent once possible.
  const [queued, setQueued] = useState<Map<string, "like" | "unlike">>(new Map());
  const [notice, setNotice] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice(current => current === notice ? null : current);
    }, 6_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function toggleLike(candidate: Candidate, fromQueue = false) {
    if (!allowed.consent || blocked) return;
    const signal = session.signal;
    if (signal.aborted || !allowed.photo) return;
    if (!me || !venue) return;
    const wasLiked = likedIds.has(candidate.id);
    if (pendingRef.current.has(candidate.id) || pendingIds.has(candidate.id)) {
      // A tap toggles what the heart shows, including an earlier held gesture.
      const held = fromQueue ? undefined : queued.get(candidate.id);
      const shown = held ? held === "like" : wasLiked;
      const action = shown ? "unlike" : "like";
      setQueued((prev) => new Map(prev).set(candidate.id, action));
      return;
    }
    setNotice(null);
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
    pendingRef.current.add(candidate.id);
    setPendingIds(new Set(pendingRef.current));
    // Show the heart at once; the receipt and the resync below replace it with
    // the server's answer, and a failed resync restores the previous state.
    showLiked(!wasLiked);
    // A like may reveal a match at once: ready both round portraits (#640).
    if (!wasLiked) { prefetchProfilePhoto(me.id); prefetchProfilePhoto(candidate.id); }
    refresh.invalidateReads();
    let uncertain = false;
    try {
      const { data, error } = await supabase.rpc("write_like", command).abortSignal(signal).single();
      uncertain = Boolean(error) || !data?.accepted;
      if (!signal.aborted) {
        showLiked(data ? data.liked : wasLiked);
        if (data?.accepted && data.match_id) onMatch(data.match_id, candidate);
      }
    } catch {
      uncertain = true;
      if (!signal.aborted) showLiked(wasLiked);
    } finally {
      if (!signal.aborted) {
        pendingRef.current.delete(candidate.id);
        // Reconcile all three projections even when the network lost the receipt.
        const refreshed = await refresh.resync(true);
        if (!signal.aborted) {
          // A failed reread restores the last confirmed state. A deferred one
          // (another like still in flight, or a fresher signal such as this
          // like's own match) keeps the server receipt and shows no failure.
          if (refreshed === false) showLiked(wasLiked);
          setPendingIds(new Set(pendingRef.current));
          setNotice(refreshed === false
            ? { message: s.likeRefreshFailed }
            : uncertain ? { message: s.likeRefreshNotice } : null);
        }
      }
    }
  }

  // Send held gestures once their card can take a command again, on the card
  // as it was just verified. A failed revalidation drops them; the retry prompt
  // takes over. A gesture that toggled back to the confirmed state sends nothing.
  const flushQueued = useEffectEvent(() => {
    const drop = blocked || !allowed.consent;
    const ready = [...queued].filter(([id]) => drop || !pendingIds.has(id));
    if (!ready.length) return;
    setQueued((prev) => {
      const next = new Map(prev);
      for (const [id] of ready) next.delete(id);
      return next;
    });
    if (drop) return;
    for (const [id, action] of ready) {
      const candidate = candidates.find((item) => item.id === id);
      if (!candidate || matchedIds.has(id) || likedIds.has(id) === (action === "like")) continue;
      void toggleLike(candidate, true);
    }
  });
  useEffect(() => {
    if (!queued.size) return;
    const timer = window.setTimeout(flushQueued, 0);
    return () => window.clearTimeout(timer);
  }, [queued, blocked, pendingIds]);

  const showRead = useCallback((ids: string[]) => setLikedIds(new Set(ids)), []);
  // A command whose receipt has not landed: a reread must not overwrite it.
  const hasPending = useCallback(() => pendingRef.current.size > 0, []);
  const remove = useCallback((profileId: string) => {
    setLikedIds((prev) => {
      const next = new Set(prev);
      next.delete(profileId);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setLikedIds(new Set());
    setPendingIds(new Set());
    setQueued(new Map());
    pendingRef.current.clear();
    setNotice(null);
  }, []);
  useRoomCleared(session, clear);

  // What one card's heart shows: a held gesture first, then the confirmed like.
  const heartOf = (profileId: string) => {
    const held = queued.get(profileId);
    return {
      liked: held ? held === "like" : likedIds.has(profileId),
      pending: pendingIds.has(profileId) || held !== undefined,
    };
  };

  return { heartOf, toggleLike, notice: notice?.message ?? "", showRead, hasPending, remove };
}
export type Likes = ReturnType<typeof useLikes>;
