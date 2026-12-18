import { useEffect } from "react";
import type { Database } from "@/lib/database.types";
import { participantSyncAvailable } from "@/lib/participant-refresh";
import { supabase } from "@/lib/supabase";
import { venueEffect } from "@/lib/venue-session";
import type { Visit } from "../entry/useVisit";
import { removeVenueChannel } from "../live/channel";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";

type PresenceChange = Pick<
  Database["public"]["Tables"]["presence"]["Row"],
  "left_at" | "is_visible"
>;

// Coalesce realtime presence bursts into a single room reload.
const PRESENCE_REFETCH_THROTTLE_MS = 2_500;

// Realtime: the room fills and empties as people check in / leave. Pure
// heartbeats (only last_seen_at moved) are skipped — presence has REPLICA
// IDENTITY FULL so the old row tells us whether anything visible changed;
// otherwise 30 phones beating every 2 minutes means a full room reload every
// few seconds on every client. A short trailing throttle coalesces arrival
// bursts, and a re-subscribe after a socket drop triggers a full resync.
export function usePresenceChanges(
  session: RoomSession,
  refresh: RoomRefresh,
  { venue, me }: Pick<Visit, "venue" | "me">,
  active: boolean,
) {
  useEffect(() => {
    if (!venue || !me || !active || session.signal.aborted) return;
    const scope = venueEffect(session.signal);
    const signal = scope.signal;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastRefetch = 0;
    const refetch = async () => {
      if (signal.aborted) return;
      lastRefetch = Date.now();
      await refresh.resync();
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
        if (wasSubscribed) void refresh.resync(true);
        wasSubscribed = true;
      });
    signal.addEventListener("abort", () => {
      if (timer) clearTimeout(timer);
      removeVenueChannel(channel);
    }, { once: true });
    return scope.stop;
  }, [session, refresh, venue, me, active]);
}
