import type { ReactNode } from "react";
import { BrandLogo } from "@/app/BrandLogo";
import { OwnerProfileReview } from "@/components/OwnerProfileReview";
import { PhotoStatus } from "@/components/PhotoStatus";
import { TextCorrectionStatus } from "@/components/TextCorrectionStatus";
import type { Locale } from "@/lib/strings";
import type { RoomStrings, Venue } from "../types";
import { LiveDot } from "../ui/LiveDot";
import type { OwnerChecks } from "./useOwnerChecks";

// Not a real threshold (you're still checked into the venue), but it
// shares the same visual language as the other paused/away states:
// dormant live-dot, hairline, centered header block. The matches list
// (`children`) is the one thing those screens never carry, so it breaks out
// to the wider room-card column instead of staying pinned to the narrow
// threshold width.
export function HiddenScreen({ venue, checks, polishPath, errorMessage, onShow, onLeave, onReportSomeone, children, locale, s }: {
  venue: Venue | null;
  checks: OwnerChecks;
  polishPath: string;
  errorMessage: string;
  onShow: () => void;
  onLeave: () => void;
  onReportSomeone: () => void;
  children?: ReactNode;
  locale: Locale;
  s: RoomStrings;
}) {
  const { review, corrections, photo } = checks;
  return (
    <main className="night-shell flex min-h-[100dvh] flex-col items-center gap-12 px-6 py-12 text-cream sm:px-8">
      <div className="night-content animate-curtain flex w-full max-w-sm flex-col items-center text-center">
        <BrandLogo />
        <p className="night-kicker mt-14 inline-flex items-center gap-2.5">
          <LiveDot dormant />
          {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
        </p>
        <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
          {s.invisibleTitle}
        </h1>
        <OwnerProfileReview state={review} locale={locale} href={polishPath} />
        {!review.review && <TextCorrectionStatus rows={corrections.rows} locale={locale} href={polishPath} />}
        <PhotoStatus sheet consolidated={Boolean(review.review) || review.error} state={photo.state} locale={locale} href={polishPath} />
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[18rem] leading-relaxed">
          {s.invisibleBody}
        </p>
        <button
          type="button"
          onClick={onShow}
          className="night-button night-button-primary mt-8 w-full max-w-xs px-5 py-4"
        >
          {s.becomeVisible}
        </button>
        <button
          type="button"
          onClick={onLeave}
          className="inline-flex min-h-11 items-center px-3 text-xs text-taupe/70 transition-colors hover:text-taupe"
        >
          {s.leave}
        </button>
        <button
          type="button"
          onClick={onReportSomeone}
          className="inline-flex min-h-11 items-center px-3 text-xs text-taupe/70 underline underline-offset-4 transition-colors hover:text-taupe"
        >
          {s.reportSomeone}
        </button>
        {errorMessage && (
          <p className="night-alert mt-4" role="alert">
            {errorMessage}
          </p>
        )}
      </div>
      {children}
    </main>
  );
}
