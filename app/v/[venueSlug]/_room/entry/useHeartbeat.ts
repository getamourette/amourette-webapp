import { useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { venueEffect } from "@/lib/venue-session";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";

// How often we bump our presence heartbeat. Presence does not expire on this
// timer (the room lasts the night, closed by the rollover cron) — the heartbeat
// just keeps last_seen_at fresh while the tab is open.
const HEARTBEAT_MS = 120_000;

// The heartbeat only updates this entry; it never creates a presence.
export function useHeartbeat(session: RoomSession, refresh: RoomRefresh, presenceId: string | null, active: boolean) {
  useEffect(() => {
    if (!presenceId || !active) return;
    const scope = venueEffect(session.signal);
    const beat = async () => {
      if (scope.signal.aborted || document.visibilityState !== "visible") return;
      await supabase.from("presence")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("id", presenceId).is("left_at", null).abortSignal(scope.signal);
    };
    const id = window.setInterval(() => { void beat(); }, HEARTBEAT_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible" || scope.signal.aborted) return;
      void beat();
      void refresh.resync(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    scope.signal.addEventListener("abort", () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    }, { once: true });
    return scope.stop;
  }, [session, refresh, presenceId, active]);
}
