import { supabase } from "@/lib/supabase";
import type { VenueNightState } from "../types";

export const NIGHT_COLUMNS =
  "venue_night_id, status, participant_count, launch_threshold, guaranteed_launch_at, closes_at, terminal_reason, updated_at";

// The screen of a night that no longer takes anyone in, or null while it does.
export function closedNightScreen(night: Pick<VenueNightState, "status" | "terminal_reason">) {
  if (night.terminal_reason === "cancelled") return "cancelled";
  if (night.terminal_reason === "scheduled_end") return "ended";
  if (night.status === "closed") return "paused";
  return null;
}

// Aggregate eligible attendance comes from the participant-safe projection,
// never from other participants' presence rows. Invisible participants count
// because visibility controls discovery, not whether someone is at the bar.
export async function loadRoomCount(venueId: string, nightId: string, signal: AbortSignal) {
  const { data, error } = await supabase
    .from("venue_night_public_state")
    .select("participant_count")
    .eq("venue_id", venueId)
    .eq("venue_night_id", nightId)
    .abortSignal(signal)
    .maybeSingle();
  if (error && !signal.aborted) throw error;
  return data?.participant_count ?? null;
}
