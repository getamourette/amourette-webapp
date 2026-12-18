import { useCallback, useEffect, useState } from "react";
import { FEED_ORDER_KEY_PREFIX, FEED_ORDER_MAX_IDS, feedOrder, feedOrderKey, feedSeed, parseFeedOrder } from "@/lib/empty-room";
import { storageGet, storageKeys, storageRemove, storageSet } from "@/lib/safe-storage";
import { venueEffect } from "@/lib/venue-session";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import { justArrived, type Candidate } from "./candidates";

// The order this guest's feed showed last for this night, or none.
export function rememberedFeed(viewerId: string, nightId: string): string[] {
  return nightId ? parseFeedOrder(storageGet("localStorage", feedOrderKey(viewerId, nightId))) : [];
}

// The cards of the room: who is on them, in which order, whether the last read
// can be trusted, and which bio is unfolded.
export function useFeed(session: RoomSession, viewerId: string | null, onScreen: boolean) {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [validation, setValidation] = useState<"verified" | "loading" | "error">("verified");
  // The night whose feed was loaded and shown at least once, for the arrival.
  const [loadedNightId, setLoadedNightId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Remember this guest's feed order for the night, so the next page finds
  // the same cards in the same places. An empty feed (hidden, left) is not
  // written: it would erase the order the guest comes back to. Older nights'
  // and other accounts' orders are dropped.
  useEffect(() => {
    const nightId = candidates[0]?.venueNightId;
    if (!viewerId || !nightId) return;
    const key = feedOrderKey(viewerId, nightId);
    for (const stored of storageKeys("localStorage")) {
      if (stored.startsWith(FEED_ORDER_KEY_PREFIX) && stored !== key) storageRemove("localStorage", stored);
    }
    storageSet("localStorage", key, JSON.stringify(candidates.slice(0, FEED_ORDER_MAX_IDS).map(candidate => candidate.id)));
  }, [candidates, viewerId]);

  // Re-derive "just arrived" once a minute so tags expire even in a quiet room
  // (the clock is only read in callbacks — render stays pure).
  useEffect(() => {
    if (!onScreen) return;
    const scope = venueEffect(session.signal);
    const id = setInterval(() => {
      if (scope.signal.aborted) return;
      const now = Date.now();
      setCandidates((prev) => {
        let changed = false;
        const next = prev.map((candidate) => {
          const fresh = justArrived(candidate.checkedInAt, now);
          if (fresh === candidate.justArrived) return candidate;
          changed = true;
          return { ...candidate, justArrived: fresh };
        });
        return changed ? next : prev;
      });
    }, 60_000);
    scope.signal.addEventListener("abort", () => clearInterval(id), { once: true });
    return scope.stop;
  }, [onScreen, session]);

  const showRead = useCallback((rows: Candidate[], viewer: string, nightId: string) => {
    const remembered = rememberedFeed(viewer, nightId);
    setCandidates(previous => feedOrder(previous, rows, feedSeed(viewer, nightId), remembered));
  }, []);
  const empty = useCallback(() => setCandidates([]), []);
  const remove = useCallback((profileId: string) => {
    setCandidates((prev) => prev.filter((candidate) => candidate.id !== profileId));
  }, []);
  const toggleBio = useCallback((profileId: string) => {
    setExpandedId((current) => (current === profileId ? null : profileId));
  }, []);

  const clear = useCallback(() => {
    setCandidates([]);
    setValidation("verified");
    setExpandedId(null);
  }, []);
  useRoomCleared(session, clear);

  return {
    candidates, showRead, empty, remove,
    validation, setValidation,
    loadedNightId, setLoadedNightId,
    expandedId, toggleBio,
  };
}
export type Feed = ReturnType<typeof useFeed>;
