import { useCallback, useEffect, useRef, useState, type SubmitEvent } from "react";
import { isValidText, SAFETY_NOTE_MAX_LENGTH } from "@/lib/input-validation";
import { readSeenTonight, rememberSeenTonight, reportOutcome, type ReportReason, type SeenPerson } from "@/lib/report";
import { supabase } from "@/lib/supabase";
import type { Visit } from "../entry/useVisit";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import type { PublicProfile, RoomStrings } from "../types";

// Reporting someone, from their card or from the list of people seen tonight.
export function useReport(
  session: RoomSession,
  { me, night, nightRef, onScreen, s, onError }: Pick<Visit, "me" | "night" | "nightRef"> & {
    // Everyone on screen now, cards first, then matches. Must keep its
    // identity while nobody changes.
    onScreen: PublicProfile[];
    s: RoomStrings;
    onError: (message: string) => void;
  },
) {
  const [target, setTarget] = useState<PublicProfile | null>(null);
  const [reason, setReasonState] = useState<ReportReason>("harassment");
  const [note, setNoteState] = useState("");
  const [noteError, setNoteError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [already, setAlready] = useState(false);
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  // Bumped when the room session is cleared, so a stale request cannot settle
  // a newer session's sending state, and a cleared one never stays "Sending…".
  const requestRef = useRef(0);
  // "Report someone from tonight" (#482): the people offered, read when it opens.
  const [someone, setSomeone] = useState<SeenPerson[] | null>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  // Everyone shown tonight stays reportable from "Report someone from tonight",
  // even after a block, a departure or a hidden profile removes them (#482).
  const meId = me?.id, nightId = night?.venue_night_id;
  useEffect(() => {
    if (!meId || !nightId) return;
    rememberSeenTonight(meId, nightId, onScreen);
  }, [meId, nightId, onScreen]);

  // One report request at a time: a double tap or a retry on bar Wi-Fi must
  // not become a second report that the server refuses. Null when aborted.
  async function send(reportedId: string, reportReason: ReportReason, reportNote: string) {
    const signal = session.signal;
    const venueNightId = nightRef.current?.venue_night_id;
    if (signal.aborted || inFlight.current) return null;
    if (!venueNightId) return "failed" as const;
    const request = ++requestRef.current;
    inFlight.current = true;
    setSending(true);
    try {
      const { error } = await supabase.rpc("submit_report", {
        p_reported_id: reportedId,
        p_venue_night_id: venueNightId,
        p_reason: reportReason,
        p_note: reportNote || null,
      }).abortSignal(signal);
      if (signal.aborted) return null;
      if (error) console.error(error);
      return reportOutcome(error);
    } finally {
      if (request === requestRef.current) {
        inFlight.current = false;
        setSending(false);
      }
    }
  }

  function open(profile: PublicProfile) {
    setTarget(profile);
    setReasonState("harassment");
    setNoteState("");
    setNoteError("");
    setSubmitted(false);
    setAlready(false);
    onError("");
  }

  function openSomeone() {
    const currentNightId = nightRef.current?.venue_night_id;
    // Who is on screen now comes first; then everyone seen earlier tonight.
    const seen = me && currentNightId ? readSeenTonight(me.id, currentNightId) : [];
    const ids = new Set(onScreen.map((person) => person.id));
    setSomeone([
      ...onScreen.filter((person, index) => person.id !== me?.id && onScreen.findIndex((other) => other.id === person.id) === index)
        .map(({ id, first_name, photo_url }) => ({ id, first_name, photo_url })),
      ...seen.filter((person) => !ids.has(person.id)),
    ]);
  }

  function pickSomeone(person: SeenPerson) {
    setSomeone(null);
    open({ ...person, bio: null });
  }

  function setReason(next: ReportReason) {
    setReasonState(next);
    if (next !== "other") setNoteError("");
  }

  function setNote(next: string) {
    setNoteState(next);
    if (next.trim()) setNoteError("");
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    if (session.signal.aborted) return;
    event.preventDefault();
    if (!me || !target) return;

    if (!isValidText(note, SAFETY_NOTE_MAX_LENGTH, false)) {
      setNoteError(s.noteTooLong);
      return;
    }
    const trimmedNote = note.trim();
    if (reason === "other" && !trimmedNote) {
      setNoteError(s.reportNoteRequiredError);
      noteRef.current?.focus();
      return;
    }

    const outcome = await send(target.id, reason, trimmedNote);
    if (outcome === null) return;
    if (outcome === "note_required") {
      setNoteError(s.reportNoteRequiredError);
      noteRef.current?.focus();
      return;
    }
    if (outcome === "not_eligible" || outcome === "failed") {
      onError(outcome === "not_eligible" ? s.reportEligibilityError : s.reportError);
      return;
    }

    setAlready(outcome === "already");
    setSubmitted(true);
    onError("");
  }

  const refreshTarget = useCallback((refreshed: (profile: PublicProfile) => PublicProfile) => {
    setTarget((current) => current && refreshed(current));
  }, []);

  const clear = useCallback(() => {
    setTarget(null);
    setSomeone(null);
    requestRef.current++;
    inFlight.current = false;
    setSending(false);
  }, []);
  useRoomCleared(session, clear);

  return {
    target, reason, setReason, note, setNote, noteError, noteRef, submitted, already, sending,
    open, submit, close: () => setTarget(null),
    someone, openSomeone, pickSomeone, closeSomeone: () => setSomeone(null),
    send, isSending: () => inFlight.current,
    // The reported person was just blocked: their report has nothing left to say.
    closeFor: (profileId: string) => {
      if (target?.id === profileId) setTarget(null);
      setSubmitted(false);
    },
    refreshTarget,
  };
}
export type Report = ReturnType<typeof useReport>;
