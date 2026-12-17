import { useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { venueEffect } from "@/lib/venue-session";
import { removeVenueChannel } from "../live/channel";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";
import type { Venue } from "../types";

// Realtime: a match unlocks the moment a reciprocal like lands (for either side).
export function useMatchInserts(session: RoomSession, refresh: RoomRefresh, venue: Venue | null, active: boolean) {
  useEffect(() => {
    if (!venue || !active || session.signal.aborted) return;
    const scope = venueEffect(session.signal);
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
          if (!signal.aborted) void refresh.resync(true);
        }
      )
      .subscribe((subscribeState) => {
        if (signal.aborted || subscribeState !== "SUBSCRIBED") return;
        if (wasSubscribed) void refresh.resync(true);
        wasSubscribed = true;
      });

    signal.addEventListener("abort", () => removeVenueChannel(channel), { once: true });
    return scope.stop;
  }, [session, refresh, venue, active]);
}
