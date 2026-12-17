import Link from "next/link";
import { BrandLogo } from "@/app/BrandLogo";
import { VENUE_FEEDBACK_MAX_LENGTH } from "@/lib/input-validation";
import { InstagramCard } from "../../RoomCards";
import type { RoomStrings, Venue } from "../types";
import { EntryThreshold } from "../ui/EntryThreshold";
import { LiveDot } from "../ui/LiveDot";
import type { DepartedFeedback } from "./useDepartedFeedback";

// Presence ended explicitly or by joining another venue. Re-entry stays an
// intentional action, but the threshold welcomes the participant back.
export function DepartedScreen({ venue, justLeft, feedback, onRejoin, s }: {
  venue: Venue | null;
  justLeft: boolean;
  feedback: DepartedFeedback;
  onRejoin: () => void;
  s: RoomStrings;
}) {
  return (
    <EntryThreshold ember>
      <BrandLogo />
      <p className="night-kicker mt-14 inline-flex items-center gap-2.5">
        <LiveDot dormant />
        {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
      </p>
      <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
        {justLeft ? s.departedTitle : s.leftTitle}
      </h1>
      <hr className="hairline mt-6 w-28" />
      <p className="night-muted mt-6 max-w-[17rem] leading-relaxed">
        {justLeft ? s.departedBody : s.leftBody}
      </p>
      {justLeft ? (
        <>
          <Link
            href="/"
            className="night-button night-button-primary mt-8 w-full max-w-xs px-5 py-4"
          >
            {s.backHome}
          </Link>
          {venue && (
            <button
              onClick={onRejoin}
              className="night-button night-button-secondary mt-3 w-full max-w-xs px-5 py-4"
            >
              {s.rejoin}
            </button>
          )}
          {feedback.offered && (
            feedback.state === "sent" ? (
              <p className="night-muted mt-8 w-full max-w-xs text-sm" role="status">{s.feedbackThanks}</p>
            ) : (
              <form onSubmit={feedback.submit} className="mt-8 grid w-full max-w-xs gap-3 text-left" noValidate>
                <h2 className="font-display text-xl text-cream">{s.feedbackTitle}</h2>
                <p className="night-muted text-sm">{s.feedbackPrompt}</p>
                <label htmlFor="departed-feedback-body" className="sr-only">{s.feedbackPlaceholder}</label>
                <textarea id="departed-feedback-body" value={feedback.body}
                  onChange={(event) => feedback.setBody(event.target.value)}
                  placeholder={s.feedbackPlaceholder} rows={4}
                  aria-describedby={`departed-feedback-count${feedback.error ? " departed-feedback-error" : ""}`}
                  aria-invalid={feedback.error ? true : undefined}
                  className="night-input w-full resize-y p-3 text-sm" />
                <p id="departed-feedback-count" className="night-muted text-xs">{Array.from(feedback.body.trim()).length}/{VENUE_FEEDBACK_MAX_LENGTH}</p>
                {feedback.error && <p id="departed-feedback-error" className="night-alert" role="alert">{feedback.error}</p>}
                <button type="submit" disabled={feedback.state === "sending"}
                  className="night-button night-button-secondary px-5 py-3 disabled:opacity-60">
                  {feedback.state === "sending" ? s.feedbackSending : s.feedbackSubmit}
                </button>
              </form>
            )
          )}
          {/* #617: where the next dates are announced, once the night is over for them. */}
          <div className="mt-8 w-full max-w-xs">
            <InstagramCard s={s} />
          </div>
        </>
      ) : venue ? (
        <>
        <button
          onClick={onRejoin}
          className="night-button night-button-primary mt-8 w-full max-w-xs px-5 py-4"
        >
          {s.rejoin}
        </button>
          <Link
            href="/"
            className="night-button night-button-secondary mt-3 w-full max-w-xs px-5 py-4"
          >
            {s.backHome}
          </Link>
        </>
      ) : null}
    </EntryThreshold>
  );
}
