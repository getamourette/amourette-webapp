import { useCallback, useState, type SubmitEvent } from "react";
import { isValidText, SAFETY_NOTE_MAX_LENGTH } from "@/lib/input-validation";
import type { ReportReason } from "@/lib/report";
import { supabase } from "@/lib/supabase";
import type { Visit } from "../entry/useVisit";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import type { PublicProfile, RoomStrings } from "../types";
import type { Report } from "./useReport";

// Blocking someone, with an optional report sent first.
export function useBlock(
  session: RoomSession,
  refresh: RoomRefresh,
  { me, venue, report, s, onError, onBlocked }: Pick<Visit, "me" | "venue"> & {
    report: Pick<Report, "send" | "isSending" | "closeFor">;
    s: RoomStrings;
    onError: (message: string) => void;
    // Takes this person out of everything on screen, before any reread.
    onBlocked: (profileId: string) => void;
  },
) {
  const [target, setTarget] = useState<PublicProfile | null>(null);
  const [reason, setReason] = useState<ReportReason>("unsafe_behavior");
  const [note, setNote] = useState("");
  // Blocking is a one-tap safety action: the reason (a moderation signal) is
  // folded away behind an optional disclosure, defaulted so the insert stays a
  // valid signal without asking anything of the user.
  const [reasonOpen, setReasonOpen] = useState(false);
  const [alsoReport, setAlsoReport] = useState(false);

  async function block(profile: PublicProfile, blockReason: ReportReason, blockNote: string) {
    const signal = session.signal;
    if (signal.aborted) return;
    if (!me) return;
    if (!isValidText(blockNote, SAFETY_NOTE_MAX_LENGTH, false)) {
      onError(s.noteTooLong);
      return;
    }
    refresh.invalidateReads();
    const { error } = await supabase.from("blocks").insert({
      blocker_id: me.id,
      blocked_id: profile.id,
      venue_id: venue?.id ?? null,
      reason: blockReason,
      note: blockNote.trim() || null,
    }).abortSignal(signal);
    if (signal.aborted) return;
    if (error && error.code !== "23505") {
      console.error(error);
      onError(s.blockError);
      // The attempted block invalidated any in-flight reconciliation too.
      void refresh.resync(true);
      return;
    }

    refresh.invalidateReads();
    onBlocked(profile.id);
    report.closeFor(profile.id);
    if (target?.id === profile.id) setTarget(null);
    onError("");
    // Replace reads invalidated by the safety action, even in a quiet room.
    void refresh.resync(true);
  }

  function open(profile: PublicProfile) {
    setTarget(profile);
    setReason("unsafe_behavior");
    setNote("");
    setReasonOpen(false);
    setAlsoReport(false);
    onError("");
  }

  // The modal is itself the confirmation step now (no native window.confirm),
  // and the reason is optional — a default already sits in `reason`.
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || report.isSending()) return;
    // The report goes first: the block removes this person from the screen.
    if (alsoReport) {
      if (!isValidText(note, SAFETY_NOTE_MAX_LENGTH, false)) { onError(s.noteTooLong); return; }
      if (reason === "other" && !note.trim()) {
        setReasonOpen(true);
        onError(s.reportNoteRequiredError);
        return;
      }
      const outcome = await report.send(target.id, reason, note.trim());
      if (outcome === null) return;
      if (outcome !== "sent" && outcome !== "already") {
        onError(outcome === "note_required" ? s.reportNoteRequiredError
          : outcome === "not_eligible" ? s.reportEligibilityError : s.reportError);
        return;
      }
    }
    await block(target, reason, note);
  }

  const refreshTarget = useCallback((refreshed: (profile: PublicProfile) => PublicProfile) => {
    setTarget((current) => current && refreshed(current));
  }, []);

  const clear = useCallback(() => setTarget(null), []);
  useRoomCleared(session, clear);

  return {
    target, reason, setReason, note, setNote, alsoReport, setAlsoReport,
    reasonOpen, openReason: () => setReasonOpen(true),
    open, submit, close: () => setTarget(null), block, refreshTarget,
  };
}
export type Block = ReturnType<typeof useBlock>;
