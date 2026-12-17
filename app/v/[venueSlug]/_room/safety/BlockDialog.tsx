import { Modal } from "@/components/ui/modal";
import { isValidText, SAFETY_NOTE_MAX_LENGTH } from "@/lib/input-validation";
import { REPORT_REASONS, type ReportReason } from "@/lib/report";
import type { Locale } from "@/lib/strings";
import { publishedName } from "@/lib/text-moderation";
import type { PublicProfile, RoomStrings } from "../types";
import { ProfilePhoto } from "../ui/ProfilePhoto";
import type { Block } from "./useBlock";

export function BlockDialog({ target, block, sending, errorMessage, locale, s }: {
  target: PublicProfile;
  block: Block;
  // A report is on its way: the block waits for it.
  sending: boolean;
  errorMessage: string;
  locale: Locale;
  s: RoomStrings;
}) {
  const { reason, setReason, note, setNote, reasonOpen, openReason, alsoReport, setAlsoReport, submit, close } = block;
  return (
    <Modal
      onClose={close}
      showClose={false}
      overlayClassName="z-50"
      labelledById="block-title"
    >
      <form onSubmit={submit}>
        <p className="night-kicker text-[10px]">{s.block}</p>
        <div className="mt-3 flex items-center gap-3">
          <ProfilePhoto profileId={target.id} src={target.photo_url}
            name={publishedName(target.first_name, locale)}
            className="night-photo-ring h-14 w-14 shrink-0 rounded-full object-cover"
          />
          <h2
            id="block-title"
            className="font-display min-w-0 text-2xl font-medium text-cream"
          >
            {s.blockTitle(publishedName(target.first_name, locale))}
          </h2>
        </div>
        <p className="mt-3 leading-relaxed text-taupe">{s.blockBody}</p>

        {/* The reason is a moderation signal, not a gate: folded away by
            default (a valid default already sits in `reason`) and only
            revealed if the user wants to say why. */}
        {reasonOpen ? (
          <>
            <label className="mt-5 block text-sm font-medium text-taupe">
              {s.blockReason}
              <select
                value={reason}
                onChange={(event) =>
                  setReason(event.target.value as ReportReason)
                }
                className="night-input mt-2 px-4 py-3"
              >
                {REPORT_REASONS.map((option) => (
                  <option key={option} value={option}>
                    {s.reportReasons[option]}
                  </option>
                ))}
              </select>
            </label>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              aria-invalid={!isValidText(note, SAFETY_NOTE_MAX_LENGTH, false)}
              placeholder={s.reportNote}
              className="night-input mt-4 h-28 resize-none px-4 py-3"
            />
          </>
        ) : (
          <button
            type="button"
            onClick={openReason}
            className="mt-4 text-sm text-taupe underline underline-offset-4 transition-colors hover:text-cream"
          >
            {s.blockReasonOptional}
          </button>
        )}

        <label className="mt-4 flex items-start gap-3 text-sm text-taupe">
          <input
            type="checkbox"
            checked={alsoReport}
            onChange={(event) => setAlsoReport(event.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-blush"
          />
          <span>{s.blockAlsoReport}</span>
        </label>
        {errorMessage && <p className="night-alert mt-3">{errorMessage}</p>}
        <div className="mt-6 grid gap-3">
          <button
            type="submit"
            disabled={sending}
            className="night-button night-button-danger px-5 py-3 disabled:opacity-60"
          >
            {s.blockSubmit}
          </button>
          <button
            type="button"
            onClick={close}
            className="night-button night-button-secondary px-5 py-3"
          >
            {s.reportCancel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
