// Dynamic QR destination for printed street cards (/carte) and the temporary
// redirect for already-printed cards pointing to /?via=street.
// Always use 307 + Cache-Control: no-store so browsers and shared caches never
// pin the current destination when it changes.

export const STREET_CARD_REDIRECT_TARGET = "https://www.instagram.com/amouretteapp/";
export const REDIRECT_LEGACY_STREET_LANDING = true;
export const STREET_CARD_REDIRECT_STATUS = 307;
export const STREET_CARD_REDIRECT_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export function legacyStreetLandingRedirect(
  pathname: string,
  searchParams: URLSearchParams,
  method = "GET",
  enabled = REDIRECT_LEGACY_STREET_LANDING,
): string | null {
  if (!enabled) return null;
  if (pathname !== "/") return null;
  if (method !== "GET" && method !== "HEAD") return null;
  const values = searchParams.getAll("via");
  if (values.length !== 1 || values[0] !== "street") return null;
  return STREET_CARD_REDIRECT_TARGET;
}
