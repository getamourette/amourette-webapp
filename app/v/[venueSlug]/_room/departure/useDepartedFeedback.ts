import { useCallback, useRef, useState, type SubmitEvent } from "react";
import { isValidText, VENUE_FEEDBACK_MAX_LENGTH } from "@/lib/input-validation";
import { supabase } from "@/lib/supabase";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import type { RoomStrings } from "../types";

// #617: after leaving, the night's feedback form is offered on the departure
// screen. Leaving comes first and stays one tap; the form only remembers which
// presence it is for, since leaving stops the room session.
export function useDepartedFeedback(session: RoomSession, s: RoomStrings) {
  const [offer, setOffer] = useState<{ presenceId: string } | null>(null);
  const offerRef = useRef<{ presenceId: string } | null>(null);
  const [body, setBody] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  // Call it after the room was cleared: clearing withdraws the offer.
  function offerFor(presenceId: string | null) {
    const next = presenceId ? { presenceId } : null;
    offerRef.current = next;
    setOffer(next);
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = offerRef.current;
    if (!target || state !== "idle") return;
    if (!isValidText(body, VENUE_FEEDBACK_MAX_LENGTH)) {
      setError(s.feedbackInvalid);
      return;
    }
    setState("sending");
    setError("");
    // The room session is stopped once the guest has left: this request has
    // no room signal, so its answer is dropped if the screen moved on.
    const { error: submitError } = await supabase.rpc("submit_venue_feedback", {
      p_presence_id: target.presenceId,
      p_body: body,
    });
    if (offerRef.current !== target) return;
    if (submitError) {
      setState(submitError.code === "23505" ? "sent" : "idle");
      if (submitError.code !== "23505") setError(s.feedbackError);
      return;
    }
    setState("sent");
    setBody("");
  }

  const clear = useCallback(() => {
    offerRef.current = null;
    setOffer(null);
    setBody("");
    setState("idle");
    setError("");
  }, []);
  useRoomCleared(session, clear);

  return { offered: offer !== null, offerFor, body, setBody, state, error, submit };
}
export type DepartedFeedback = ReturnType<typeof useDepartedFeedback>;
