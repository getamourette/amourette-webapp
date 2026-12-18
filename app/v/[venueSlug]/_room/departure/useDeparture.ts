import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import { presenceHasEnded } from "@/lib/venue-session";
import type { RoomEntry } from "../entry/useRoomEntry";
import type { Visit } from "../entry/useVisit";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import type { RoomStrings } from "../types";
import { useDepartedFeedback } from "./useDepartedFeedback";
import { useNightFeedback } from "./useNightFeedback";

// Explicit control over your own presence (women-first): leave the room and
// disappear from it immediately, without waiting for the nightly rollover.
export function useDeparture(
  session: RoomSession,
  visit: Pick<Visit, "me" | "night" | "presenceId">,
  { stopRoom, s, onError }: Pick<RoomEntry, "stopRoom"> & {
    s: RoomStrings;
    onError: (message: string) => void;
  },
) {
  const { me, presenceId } = visit;
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  // This guest left from this page, as opposed to coming back to a night they
  // had already left: the two departure screens differ.
  const [justLeft, setJustLeft] = useState(false);
  const [feedbackFromLeave, setFeedbackFromLeave] = useState(false);
  const feedback = useNightFeedback(session, visit, s);
  const departedFeedback = useDepartedFeedback(session, s);

  function request() {
    onError("");
    setConfirming(true);
  }

  function openFeedback(fromLeave: boolean) {
    setFeedbackFromLeave(fromLeave);
    if (fromLeave) setConfirming(false);
    feedback.open();
  }

  function closeFeedback() {
    feedback.close();
    if (feedbackFromLeave) setConfirming(true);
  }

  async function leave() {
    const signal = session.signal;
    if (!me || !presenceId || pending || signal.aborted) return;
    setPending(true);
    try {
      const { data, error } = await supabase.from("presence")
        .update({ left_at: new Date().toISOString() })
        .eq("id", presenceId).eq("profile_id", me.id).is("left_at", null)
        .select("id, left_at").abortSignal(signal).maybeSingle();
      if (signal.aborted) return;
      if (error) throw error;
      if (!data) {
        const { data: current, error: readError } = await supabase.from("presence")
          .select("id, left_at").eq("id", presenceId).eq("profile_id", me.id)
          .abortSignal(signal).maybeSingle();
        if (signal.aborted) return;
        if (readError) throw readError;
        if (!presenceHasEnded(current, presenceId)) throw new Error("Presence is still active");
      } else if (!presenceHasEnded(data, presenceId)) {
        throw new Error("Departure was not confirmed");
      }
      // Stopping the room clears it, this hook included: what the departure
      // screen shows is set after.
      stopRoom("left");
      setJustLeft(true);
      departedFeedback.offerFor(feedback.offered ? presenceId : null);
    } catch (error) {
      if (signal.aborted) return;
      console.warn("Could not confirm departure", error);
      onError(s.leaveError);
      setPending(false);
    }
  }

  const clear = useCallback(() => {
    setConfirming(false);
    setPending(false);
    setFeedbackFromLeave(false);
    setJustLeft(false);
  }, []);
  useRoomCleared(session, clear);

  return {
    confirming, pending, request, stay: () => setConfirming(false), leave, justLeft,
    feedback, openFeedback, closeFeedback, departedFeedback,
  };
}
export type Departure = ReturnType<typeof useDeparture>;
