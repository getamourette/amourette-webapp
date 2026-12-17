import { useMatchingConsent } from "@/lib/useMatchingConsent";
import { usePhotoState } from "@/lib/usePhotoState";
import { useProfileReview } from "@/lib/useProfileReview";
import { useTextCorrections } from "@/lib/useTextCorrections";

// What the guest's own account still owes before it can take part: matching
// consent, then a name the founders accept, then a photo they accept.
export function useOwnerChecks(myId: string | null) {
  const consent = useMatchingConsent(myId);
  const photo = usePhotoState(myId);
  const corrections = useTextCorrections(myId);
  const review = useProfileReview(myId, true);
  const nameRestricted = Boolean(review.review) || corrections.rows.some(row => row.field === "first_name" && row.required);
  const photoRefused = Boolean(photo.state?.correction_required);
  const profileHeld = nameRestricted || review.error || photoRefused;
  return {
    consent, photo, corrections, review, nameRestricted, photoRefused, profileHeld,
    // The feed stays closed until all three are settled.
    held: !consent.state?.active || profileHeld,
    // A verification that failed, not one still in progress.
    consentUnverified: !consent.verified && !consent.loading,
  };
}
export type OwnerChecks = ReturnType<typeof useOwnerChecks>;
