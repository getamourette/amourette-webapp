import Link from "next/link";
import { OwnerProfileReview } from "@/components/OwnerProfileReview";
import { PhotoStatus } from "@/components/PhotoStatus";
import { TextCorrectionStatus } from "@/components/TextCorrectionStatus";
import { matchingConsentStrings } from "@/lib/matching-consent-strings";
import type { Locale } from "@/lib/strings";
import type { OwnerChecks } from "./useOwnerChecks";

// What stands in place of the feed while the guest's own account is held.
export function OwnerHold({ checks, polishPath, locale }: {
  checks: OwnerChecks;
  polishPath: string;
  locale: Locale;
}) {
  const { consent, photo, corrections, review, nameRestricted } = checks;
  if (!consent.state?.active) {
    return (
      <div className="flex h-full items-center justify-center px-6"><div className="night-panel max-w-sm rounded-[2rem] p-6 text-center">
        <p role="status" className="text-sm leading-relaxed text-taupe">{consent.loading
          ? matchingConsentStrings[locale].loading : consent.verified
            ? matchingConsentStrings[locale].inactive : matchingConsentStrings[locale].error}</p>
        {consent.verified ? <Link href={polishPath} className="night-button night-button-primary mt-5 flex min-h-11 items-center justify-center px-4 py-3">{matchingConsentStrings[locale].title}</Link>
          : !consent.loading && <button className="night-button mt-5 px-4 py-3" onClick={() => void consent.refresh()}>{matchingConsentStrings[locale].retry}</button>}
      </div></div>
    );
  }
  if (nameRestricted || review.error) {
    return review.review && !review.error
      ? <OwnerProfileReview variant="room" state={review} locale={locale} href={polishPath} />
      : <div className="flex h-full items-center justify-center overflow-y-auto px-5"><div><OwnerProfileReview variant="room" state={review} locale={locale} href={polishPath} />{!review.review && !review.error && <><TextCorrectionStatus rows={corrections.rows} locale={locale} href={polishPath} /><PhotoStatus sheet state={photo.state} locale={locale} href={polishPath} /></>}</div></div>;
  }
  return <PhotoStatus variant="room" state={photo.state} locale={locale} href={polishPath} />;
}
