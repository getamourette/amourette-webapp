import { useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase";
import type { Feed } from "../feed/useFeed";
import type { RoomSession } from "../live/room-session";
import type { Visit } from "./useVisit";

// Count the first successfully loaded live feed that reaches the room. The
// server deduplicates across reloads and devices; a failed load is missing.
export function useArrivalRecord(
  session: RoomSession,
  { night, status }: Pick<Visit, "night" | "status">,
  { candidates, loadedNightId, validation }: Pick<Feed, "candidates" | "loadedNightId" | "validation">,
  { matchedIds, showDoorway, consentVerified }: { matchedIds: Set<string>; showDoorway: boolean; consentVerified: boolean },
) {
  const recorded = useRef(new Set<string>());
  const pending = useRef(new Set<string>());
  useEffect(() => {
    const signal = session.signal;
    const nightId = night?.venue_night_id;
    if (signal.aborted || !nightId || status !== "ready" || showDoorway || loadedNightId !== nightId ||
        validation !== "verified" || !consentVerified ||
        recorded.current.has(nightId) || pending.current.has(nightId)) return;
    pending.current.add(nightId);
    void supabase.rpc("record_room_arrival", {
      p_venue_night_id: nightId,
      p_visible_count: candidates.filter((candidate) => !matchedIds.has(candidate.id)).length,
    }).abortSignal(signal).then(({ error }) => {
      if (signal.aborted) return;
      pending.current.delete(nightId);
      if (!error) recorded.current.add(nightId);
    });
    // `night` itself, not its id: the watch publishes a new object on every
    // poll, and that is what retries a record the network lost.
  }, [session, candidates, matchedIds, night, status, showDoorway, loadedNightId, validation, consentVerified]);
}
