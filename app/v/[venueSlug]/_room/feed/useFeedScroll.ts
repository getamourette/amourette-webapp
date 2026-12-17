import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { feedTransition, firstArrival } from "@/lib/empty-room";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";

// What it takes to keep the profile under the thumb in place across list
// changes, and to cue arrivals instead of moving the feed.
export function useFeedScroll(session: RoomSession, visible: readonly { id: string }[]) {
  const feedRef = useRef<HTMLDivElement | null>(null);
  const feedIdsRef = useRef<string[]>([]);
  const anchorIdRef = useRef<string | null>(null);
  const arrivalCueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arrivalTargetRef = useRef<string | null>(null);
  const feedDrainedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [arrivalCue, setArrivalCue] = useState(false);
  // Transient acknowledgement when the feed drains under the participant
  // (the last profile left, blocked us, or turned into a match).
  const [feedDrained, setFeedDrained] = useState(false);
  useEffect(
    () => () => {
      if (arrivalCueTimerRef.current) clearTimeout(arrivalCueTimerRef.current);
      if (feedDrainedTimerRef.current) clearTimeout(feedDrainedTimerRef.current);
    },
    []
  );

  const clear = useCallback(() => {
    setArrivalCue(false);
    arrivalTargetRef.current = null;
    setFeedDrained(false);
    if (arrivalCueTimerRef.current) clearTimeout(arrivalCueTimerRef.current);
    if (feedDrainedTimerRef.current) clearTimeout(feedDrainedTimerRef.current);
  }, []);
  useRoomCleared(session, clear);

  // Scroll anchoring: when the list changes (someone above the thumb leaves,
  // someone new appends below), keep the profile currently in view exactly in
  // place — the feed must never move under the thumb — and cue fresh arrivals
  // instead of letting anything shift.
  const visibleFeedKey = visible.map((c) => c.id).join("|");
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

  // The card on screen right now, from the feed's real scroll position, held in
  // place from here on. No scroll event fires when a card leaves or the feed
  // remounts, so a remembered id can name someone else; an irreversible block
  // must never rely on it.
  function holdCardOnScreen() {
    const el = feedRef.current;
    const onScreen = el && el.clientHeight > 0
      ? feedIdsRef.current[Math.round(el.scrollTop / el.clientHeight)] ?? null
      : null;
    if (onScreen) anchorIdRef.current = onScreen;
    return onScreen;
  }

  function jumpToNewestArrival() {
    const el = feedRef.current;
    const index = arrivalTargetRef.current ? feedIdsRef.current.indexOf(arrivalTargetRef.current) : -1;
    if (el) el.scrollTo({ top: index >= 0 ? index * el.clientHeight : el.scrollHeight, behavior: "smooth" });
    arrivalTargetRef.current = null;
    setArrivalCue(false);
  }

  return { feedRef, handleFeedScroll, holdCardOnScreen, jumpToNewestArrival, arrivalCue, feedDrained };
}
