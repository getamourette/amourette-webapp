import { useEffect } from "react";
import { participantSyncAvailable } from "@/lib/participant-refresh";
import { supabase } from "@/lib/supabase";
import { invalidatePhotos } from "@/lib/usePhotoState";
import { coalesceVenueChecks, presenceHasEnded, venueEffect } from "@/lib/venue-session";
import { removeVenueChannel } from "../live/channel";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";
import type { VenueNightState } from "../types";
import { closedNightScreen, NIGHT_COLUMNS } from "./night";
import type { RoomEntry } from "./useRoomEntry";
import type { Visit } from "./useVisit";

// Realtime is the fast path; this slow poll repairs a missed lifecycle event.
const VENUE_NIGHT_POLL_MS = 5_000;
// The spread of re-entries at launch.
const LAUNCH_SPREAD_MS = 1_500;

// Public revisions invalidate the exact owner presence as well as discovery.
// One queue serializes polling, Realtime and foreground/reconnect repair.
export function useNightWatch(
  session: RoomSession,
  refresh: RoomRefresh,
  { venue, me, presenceId, status, statusRef, nightRef, showNight }: Visit,
  { stopRoom, restartEntry, requestReentry }: Pick<RoomEntry, "stopRoom" | "restartEntry" | "requestReentry">,
  active: boolean,
) {
  useEffect(() => {
    if (!venue || !active || session.signal.aborted) return;
    const scope = venueEffect(session.signal);
    const signal = scope.signal;
    let verifiedRevision: string | null = null;
    let retryPresence = false;
    const readNight = async (nightId: string) => {
      const { data, error } = await supabase.from("venue_night_public_state")
        .select(NIGHT_COLUMNS)
        .eq("venue_id", venue.id).eq("venue_night_id", nightId)
        .abortSignal(signal).maybeSingle();
      if (error) throw error;
      return data;
    };
    const applyClosure = (night: VenueNightState) => {
      const closure = closedNightScreen(night);
      if (closure && !(closure === "paused" && statusRef.current === "paused")) stopRoom(closure);
      return closure !== null;
    };
    const loadState = coalesceVenueChecks(signal, async (force) => {
      retryPresence ||= force;
      const knownNightId = nightRef.current?.venue_night_id;
      if (!knownNightId) {
        if (statusRef.current !== "offHours") return;
        const { data } = await supabase.rpc("venue_night_state", { p_venue_id: venue.id }).abortSignal(signal);
        if (!signal.aborted && data?.some(night => night.status !== "closed")) restartEntry();
        return;
      }
      const nextNight = await readNight(knownNightId);
      if (signal.aborted || !nextNight) return;
      if (applyClosure(nextNight)) return;

      if (presenceId && me && (force || retryPresence || verifiedRevision !== nextNight.updated_at)) {
        // A failed forced check also retries on the existing poll, even when
        // the public revision itself has not changed.
        retryPresence = true;
        const { data: presence, error } = await supabase.from("presence")
          .select("id, left_at").eq("id", presenceId).eq("profile_id", me.id)
          .abortSignal(signal).maybeSingle();
        if (signal.aborted) return;
        if (error) throw error;
        if (presenceHasEnded(presence, presenceId)) {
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
      const revisionChanged = nightRef.current?.updated_at !== nextNight.updated_at;
      showNight(nextNight);
      if (statusRef.current === "paused" || statusRef.current === "offHours" ||
          (nextNight.status === "live" && statusRef.current === "waiting")) {
        if (statusRef.current === "paused") requestReentry();
        // Every waiting phone sees the launch in the same second: spread the
        // re-entries so the bar's Wi-Fi does not take them all at once.
        const spread = window.setTimeout(() => { if (!signal.aborted) restartEntry(); }, LAUNCH_SPREAD_MS * Math.random());
        signal.addEventListener("abort", () => window.clearTimeout(spread), { once: true });
        return;
      }
      if (revisionChanged && !participantSyncAvailable()) { invalidatePhotos(); void refresh.resync(); }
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
      if (document.visibilityState === "visible") { void loadState(true); void refresh.resync(true); }
    };
    const onResume = () => { void loadState(true); void refresh.resync(true); };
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
    // A new screen starts a new watch, with a fresh check at once.
  }, [session, refresh, venue, me, presenceId, active, status, statusRef, nightRef, showNight,
      stopRoom, restartEntry, requestReentry]);
}
