import { supabase } from "@/lib/supabase";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";
import type { RoomStrings } from "../types";
import type { Visit } from "./useVisit";

// Hiding from the room and coming back, without leaving the venue.
export function useVisibility(
  session: RoomSession,
  refresh: RoomRefresh,
  { me, venue, presenceId, setStatus }: Pick<Visit, "me" | "venue" | "presenceId" | "setStatus">,
  { emptyFeed, s, onError }: { emptyFeed: () => void; s: RoomStrings; onError: (message: string) => void },
) {
  async function goInvisible() {
    const signal = session.signal;
    if (signal.aborted) return;
    if (!me) return;
    const { error } = await supabase
      .from("presence")
      .update({ is_visible: false })
      .eq("profile_id", me.id)
      .eq("id", presenceId ?? "")
      .is("left_at", null).abortSignal(signal);
    if (signal.aborted) return;
    if (error) {
      console.error(error);
      onError(s.visibilityError);
      return;
    }
    refresh.invalidateReads();
    emptyFeed();
    setStatus("invisible");
    onError("");
  }

  async function becomeVisible() {
    const signal = session.signal;
    if (signal.aborted) return;
    if (!me || !venue) return;
    const { error } = await supabase
      .from("presence")
      .update({ is_visible: true })
      .eq("profile_id", me.id)
      .eq("venue_id", venue.id)
      .eq("id", presenceId ?? "")
      .is("left_at", null).abortSignal(signal);
    if (signal.aborted) return;
    if (error) {
      console.error(error);
      onError(s.visibilityError);
      return;
    }
    setStatus("ready");
    await refresh.resync();
    if (!signal.aborted) onError("");
  }

  return { goInvisible, becomeVisible };
}
