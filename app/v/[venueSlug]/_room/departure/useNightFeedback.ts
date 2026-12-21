import { useCallback, useEffect, useState, type SubmitEvent } from "react";
import { isValidText, VENUE_FEEDBACK_MAX_LENGTH } from "@/lib/input-validation";
import { supabase } from "@/lib/supabase";
import { venueEffect } from "@/lib/venue-session";
import type { Visit } from "../entry/useVisit";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import type { RoomStrings } from "../types";

// Feedback about tonight, sent from inside the room, once per night.
export function useNightFeedback(
  session: RoomSession,
  { me, night, presenceId }: Pick<Visit, "me" | "night" | "presenceId">,
  s: RoomStrings,
) {
  const [isOpen, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [alreadySent, setAlreadySent] = useState(false);
  const [statusKnown, setStatusKnown] = useState(false);

  const meId = me?.id, nightId = night?.venue_night_id;
  useEffect(() => {
    if (!meId || !nightId || !presenceId) return;
    const scope = venueEffect(session.signal);
    if (scope.signal.aborted) return scope.stop;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const loadStatus = async () => {
      if (scope.signal.aborted) return;
      attempts += 1;
      const { data, error: statusError } = await supabase.rpc("has_submitted_venue_feedback", {
        p_venue_night_id: nightId,
      }).abortSignal(scope.signal);
      if (scope.signal.aborted) return;
      if (statusError) {
        console.warn("Could not check venue feedback status", statusError);
        if (attempts < 3) retry = setTimeout(() => { void loadStatus(); }, 1_000);
        return;
      }
      setAlreadySent((sent) => sent || data);
      setStatusKnown(true);
    };
    void loadStatus();
    scope.signal.addEventListener("abort", () => {
      if (retry) clearTimeout(retry);
    }, { once: true });
    return scope.stop;
  }, [session, meId, nightId, presenceId]);

  function open() {
    setSubmitted(false);
    setError("");
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setError("");
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const signal = session.signal;
    if (signal.aborted) return;
    if (pending || !presenceId) return;
    if (!isValidText(body, VENUE_FEEDBACK_MAX_LENGTH)) {
      setError(s.feedbackInvalid);
      return;
    }
    setPending(true);
    setError("");
    const { error: submitError } = await supabase.rpc("submit_venue_feedback", {
      p_presence_id: presenceId,
      p_body: body,
    }).abortSignal(signal);
    if (signal.aborted) return;
    setPending(false);
    if (submitError) {
      if (submitError.code === "23505") {
        setAlreadySent(true);
        setStatusKnown(true);
        setError(s.feedbackAlreadySent);
      } else if (submitError.code === "42501") {
        setError(s.feedbackPresenceError);
      } else {
        setError(s.feedbackError);
      }
      return;
    }
    setAlreadySent(true);
    setStatusKnown(true);
    setSubmitted(true);
    setBody("");
  }

  const clear = useCallback(() => {
    setOpen(false);
    setAlreadySent(false);
    setStatusKnown(false);
    setSubmitted(false);
    setBody("");
    setError("");
    setPending(false);
  }, []);
  useRoomCleared(session, clear);

  return {
    isOpen, body, setBody, error, pending, submitted, alreadySent,
    // Offered only once the server said this night has none from this guest.
    offered: statusKnown && !alreadySent,
    open, close, submit,
  };
}
export type NightFeedback = ReturnType<typeof useNightFeedback>;
