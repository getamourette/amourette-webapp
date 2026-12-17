import { Modal } from "@/components/ui/modal";
import { isValidText, SAFETY_NOTE_MAX_LENGTH } from "@/lib/input-validation";
import { REPORT_REASONS, type ReportReason } from "@/lib/report";
import type { Locale } from "@/lib/strings";
import { publishedName } from "@/lib/text-moderation";
import type { PublicProfile, RoomStrings } from "../types";
import { ProfilePhoto } from "../ui/ProfilePhoto";
import type { Report } from "./useReport";

export function ReportDialog({ target, report, errorMessage, onBlock, locale, s }: {
  target: PublicProfile;
  report: Report;
  errorMessage: string;
  onBlock: () => void;
  locale: Locale;
  s: RoomStrings;
}) {
  const { reason, setReason, note, setNote, noteError, noteRef, submitted, already, sending, submit, close } = report;
  return (
    <Modal
      onClose={close}
      showClose={false}
      overlayClassName="z-50"
      labelledById="report-title"
    >
      <form onSubmit={submit} noValidate>
        <p className="night-kicker text-[10px]">{s.report}</p>
        <div className="mt-3 flex items-center gap-3">
          <ProfilePhoto profileId={target.id} src={target.photo_url}
            name={publishedName(target.first_name, locale)}
            className="night-photo-ring h-14 w-14 shrink-0 rounded-full object-cover"
          />
          <h2
            id="report-title"
            className="font-display min-w-0 text-2xl font-medium text-cream"
          >
            {s.reportTitle(publishedName(target.first_name, locale))}
          </h2>
        </div>
        {submitted ? (
          <>
            <p className="mt-4 text-taupe" aria-live="polite">
              {already ? s.reportAlready : s.reportSuccess}
            </p>
            <p className="mt-2 text-sm text-taupe">
              {s.reportBlockPrompt}
            </p>
            <div className="mt-6 grid gap-3">
              <button
                type="button"
                onClick={onBlock}
                className="night-button night-button-danger px-5 py-3"
              >
                {s.block}
              </button>
              <button
                type="button"
                onClick={close}
                className="night-button night-button-secondary px-5 py-3"
              >
                {s.reportClose}
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="mt-5 block text-sm font-medium text-taupe">
              {s.reportReason}
              <select
                value={reason}
                onChange={(event) => setReason(event.target.value as ReportReason)}
                className="night-input mt-2 px-4 py-3"
              >
                {REPORT_REASONS.map((option) => (
                  <option key={option} value={option}>
                    {s.reportReasons[option]}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-4 block text-sm font-medium text-taupe">
              {reason === "other"
                ? s.reportNoteRequired
                : s.reportNote}
              <textarea
                ref={noteRef}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                required={reason === "other"}
                aria-invalid={Boolean(noteError) || !isValidText(note, SAFETY_NOTE_MAX_LENGTH, false)}
                aria-describedby={
                  noteError ? "report-note-error" : undefined
                }
                className="night-input mt-2 h-28 resize-none px-4 py-3"
              />
            </label>
            {noteError && (
              <p
                id="report-note-error"
                className="mt-3 text-sm text-blush"
                role="alert"
              >
                {noteError}
              </p>
            )}
            {errorMessage && (
              <p className="night-alert mt-3">{errorMessage}</p>
            )}
            <div className="mt-6 grid gap-3">
              {/* Safety action — never red. A cream-filled affirmative on bordeaux. */}
              <button
                type="submit"
                disabled={sending}
                aria-busy={sending}
                className="night-button bg-cream px-5 py-3 text-ink disabled:opacity-60"
              >
                {sending ? s.reportSending : s.reportSubmit}
              </button>
              <button
                type="button"
                onClick={close}
                className="night-button night-button-secondary px-5 py-3"
              >
                {s.reportCancel}
              </button>
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}
