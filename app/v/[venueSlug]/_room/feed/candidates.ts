import { supabase } from "@/lib/supabase";
import type { PublicProfile } from "../types";

// A room candidate is a public profile plus its check-in time. "Just arrived"
// is computed at fetch time (render must stay pure) and re-derived on a slow
// interval so the tag expires even in a quiet room. The first read is in this
// guest's own order for the night (feedOrder: a hash of ids only, remembered
// across reloads); later reads keep the profiles already shown in place and
// append anyone new, including a guest who comes back visible with an early
// check-in, so the list never reshuffles under the thumb.
export type Candidate = PublicProfile & { checkedInAt: string; justArrived: boolean; venueNightId: string; likeToken: string };

// A candidate checked in within this window gets a "just arrived" tag —
// arrivals are the heartbeat of the room, they should be felt.
const JUST_ARRIVED_MS = 10 * 60_000;

export const justArrived = (checkedInAt: string, now: number) =>
  now - Date.parse(checkedInAt) < JUST_ARRIVED_MS;

// Who is checked in here right now and mutually compatible with me. Scoped to
// active presence (left_at IS NULL) — this is the live room, not the user table.
// Ordered by check-in time (oldest first) so the feed is stable across
// refetches: arrivals append at the bottom, nobody reshuffles mid-scroll.
export async function loadCandidates(venueId: string, myId: string, signal: AbortSignal): Promise<Candidate[]> {
  const { data, error } = await supabase.rpc("room_candidates", { p_venue_id: venueId }).abortSignal(signal);
  if (signal.aborted) return [];
  if (error) throw error;
  const now = Date.now();
  return (data ?? []).filter(row => row.id !== myId).map(row => ({
    id: row.id, first_name: row.first_name, bio: row.bio, photo_url: row.photo_url,
    checkedInAt: row.checked_in_at,
    justArrived: justArrived(row.checked_in_at, now),
    venueNightId: row.venue_night_id,
    likeToken: row.like_token,
  }));
}
