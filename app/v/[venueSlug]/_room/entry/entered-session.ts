import { storageGet, storageSet } from "@/lib/safe-storage";

const ENTERED_SESSION_PREFIX = "amourette-entered";
const VENUE_NIGHT_SESSION_PREFIX = "amourette-venue-night";

const enteredSessionKey = (slug: string) => `${ENTERED_SESSION_PREFIX}:${slug}`;
const venueNightSessionKey = (slug: string) => `${VENUE_NIGHT_SESSION_PREFIX}:${slug}`;

// Per-tab-session marker that this venue has already been entered, so the
// arrival ceremony plays once and re-entries stay quiet (#103).
export function hasEnteredThisSession(slug: string) {
  if (typeof window === "undefined") return false;
  return storageGet("sessionStorage", enteredSessionKey(slug)) === "1";
}
export const rememberEntered = (slug: string) =>
  storageSet("sessionStorage", enteredSessionKey(slug), "1");

// sessionStorage binds a refreshed tab to the exact night it entered.
export const rememberedNight = (slug: string) =>
  storageGet("sessionStorage", venueNightSessionKey(slug));
export const rememberNight = (slug: string, nightId: string) =>
  storageSet("sessionStorage", venueNightSessionKey(slug), nightId);
