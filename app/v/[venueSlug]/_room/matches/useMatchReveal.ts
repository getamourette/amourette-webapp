import { useCallback, useEffect, useRef, useState } from "react";
import { readRevealedMatches, storeRevealedMatches } from "@/lib/revealed-matches";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import type { ActiveMatch } from "./match-reads";

// Reveal queue (#479): every match this browser has not revealed yet gets its
// reveal once the room is on screen, one at a time, including a match that
// landed while the guest was on another page or the tab was reloaded.
// It waits behind the first-entry primer, which explains the room first.
// A reveal counts as seen only when the guest leaves it by one of its two
// exits: a page reloaded while it is on screen shows it again on the next
// entry instead of losing it.
export function useMatchReveal(
  session: RoomSession,
  { myId, matches, onScreen, primerOpen }: {
    myId: string | undefined;
    matches: ActiveMatch[];
    onScreen: boolean;
    primerOpen: boolean;
  },
) {
  const [newMatch, setNewMatch] = useState<ActiveMatch | null>(null);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!myId || !onScreen || newMatch) return;
    const next = !primerOpen && matches.find(match => !seen.current.has(match.id));
    if (next) setNewMatch(next);
  }, [myId, onScreen, newMatch, matches, primerOpen]);

  // What this browser revealed on earlier pages. Unreadable storage keeps the
  // old rule rather than replaying every reveal.
  const recall = useCallback((userId: string, current: ActiveMatch[]) => {
    for (const id of readRevealedMatches(userId) ?? current.map(match => match.id)) seen.current.add(id);
  }, []);
  const wasSeen = useCallback((matchId: string) => seen.current.has(matchId), []);
  // A reveal already on screen keeps its turn; the queue shows this one next.
  const show = useCallback((match: ActiveMatch) => setNewMatch((current) => current ?? match), []);
  // A match gone from a reread takes its reveal down; one still there updates it.
  const reconcile = useCallback((confirmed: ActiveMatch[]) => {
    setNewMatch(current => current && (confirmed.find(match => match.id === current.id) ?? null));
  }, []);
  const remove = useCallback((profileId: string) => {
    setNewMatch((current) => (current?.other.id === profileId ? null : current));
  }, []);
  const markSeen = (match: ActiveMatch) => {
    seen.current.add(match.id);
    if (myId) storeRevealedMatches(myId, seen.current);
  };
  const dismiss = (match: ActiveMatch) => { markSeen(match); setNewMatch(null); };

  const clear = useCallback(() => {
    seen.current.clear();
    setNewMatch(null);
  }, []);
  useRoomCleared(session, clear);

  return { newMatch, recall, wasSeen, show, reconcile, remove, markSeen, dismiss };
}
export type MatchReveal = ReturnType<typeof useMatchReveal>;
