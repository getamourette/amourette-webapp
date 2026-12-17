import { Modal } from "@/components/ui/modal";
import type { RoomStrings, Venue } from "../types";

export function LeaveDialog({ venue, pending, offerFeedback, errorMessage, onStay, onFeedback, onLeave, s }: {
  venue: Venue;
  pending: boolean;
  offerFeedback: boolean;
  errorMessage: string;
  onStay: () => void;
  onFeedback: () => void;
  onLeave: () => void;
  s: RoomStrings;
}) {
  return (
    <Modal
      onClose={onStay}
      dismissable={!pending}
      closeLabel={s.leaveStay}
      labelledById="leave-venue-title"
      overlayClassName="z-[70]"
    >
      <p className="night-kicker">{venue.name}</p>
      <h2
        id="leave-venue-title"
        className="font-display mt-3 pr-10 text-3xl font-medium text-cream"
      >
        {s.leaveConfirmTitle}
      </h2>
      <p className="night-muted mt-4 text-sm leading-relaxed">
        {s.leaveConfirmBody}
      </p>
      <p className="mt-3 text-sm leading-relaxed text-blush">
        {s.leavePreserved}
      </p>
      {offerFeedback && (
        <button type="button" onClick={onFeedback} disabled={pending}
          className="night-button night-button-secondary mt-5 w-full px-5 py-3 disabled:opacity-60">
          {s.feedbackBeforeLeaving}
        </button>
      )}
      {errorMessage && <p className="night-alert mt-4" role="alert">{errorMessage}</p>}
      <div className="mt-6 grid gap-3">
        <button
          type="button"
          onClick={onStay}
          disabled={pending}
          className="night-button night-button-primary px-5 py-4 disabled:opacity-60"
        >
          {s.leaveStay}
        </button>
        <button
          type="button"
          onClick={onLeave}
          disabled={pending}
          className="night-button night-button-secondary px-5 py-4 disabled:opacity-60"
        >
          {pending ? s.leaving : s.leave}
        </button>
      </div>
    </Modal>
  );
}
