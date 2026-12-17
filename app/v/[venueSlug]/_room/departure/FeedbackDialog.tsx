import { Modal } from "@/components/ui/modal";
import { VENUE_FEEDBACK_MAX_LENGTH } from "@/lib/input-validation";
import type { RoomStrings } from "../types";
import type { NightFeedback } from "./useNightFeedback";

export function FeedbackDialog({ feedback, onClose, s }: {
  feedback: NightFeedback;
  onClose: () => void;
  s: RoomStrings;
}) {
  return (
    <Modal onClose={onClose} dismissable={!feedback.pending}
      closeLabel={s.reportCancel} labelledById="venue-feedback-title" overlayClassName="z-[80]">
      <h2 id="venue-feedback-title" className="font-display pr-10 text-3xl text-cream">
        {s.feedbackTitle}
      </h2>
      {feedback.submitted ? (
        <div className="mt-5">
          <p className="night-muted text-sm" role="status">{s.feedbackThanks}</p>
          <button type="button" onClick={onClose}
            className="night-button night-button-primary mt-6 w-full px-5 py-3">
            {s.feedbackDone}
          </button>
        </div>
      ) : (
        <form onSubmit={feedback.submit} className="mt-5 grid gap-4" noValidate>
          <p className="night-muted text-sm">{s.feedbackPrompt}</p>
          <label htmlFor="venue-feedback-body" className="sr-only">{s.feedbackPlaceholder}</label>
          <textarea id="venue-feedback-body" value={feedback.body}
            onChange={(event) => feedback.setBody(event.target.value)}
            placeholder={s.feedbackPlaceholder} rows={5}
            aria-describedby={`venue-feedback-count${feedback.error ? " venue-feedback-error" : ""}`}
            aria-invalid={feedback.error ? true : undefined}
            className="night-input w-full resize-y p-3 text-sm" />
          <p id="venue-feedback-count" className="night-muted text-xs">{Array.from(feedback.body.trim()).length}/{VENUE_FEEDBACK_MAX_LENGTH}</p>
          {feedback.error && <p id="venue-feedback-error" className="night-alert" role="alert">{feedback.error}</p>}
          <button type="submit" disabled={feedback.pending || feedback.alreadySent}
            className="night-button night-button-primary px-5 py-3 disabled:opacity-60">
            {feedback.pending ? s.feedbackSending : s.feedbackSubmit}
          </button>
        </form>
      )}
    </Modal>
  );
}
