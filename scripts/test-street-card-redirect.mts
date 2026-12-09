import assert from "node:assert/strict";
// @ts-expect-error Node's direct TypeScript runner requires the file extension.
import { REDIRECT_LEGACY_STREET_LANDING, STREET_CARD_REDIRECT_HEADERS, STREET_CARD_REDIRECT_STATUS, STREET_CARD_REDIRECT_TARGET, legacyStreetLandingRedirect } from "../lib/street-card-redirect.ts";

assert.equal(STREET_CARD_REDIRECT_STATUS, 307, "must be a temporary 307 redirect, never 301/308");
assert.equal(STREET_CARD_REDIRECT_HEADERS["Cache-Control"], "no-store", "must forbid browser and shared caching");
assert.equal(STREET_CARD_REDIRECT_TARGET, "https://www.instagram.com/amouretteapp/");
assert.equal(REDIRECT_LEGACY_STREET_LANDING, true);

// Legacy printed street cards: exact root path with single exact via=street.
for (const [pathname, search, method] of [
  ["/", "?via=street", "GET"],
  ["/", "?via=street", "HEAD"],
  ["/", "?via=street&utm_source=story", "GET"],
  ["/", "?utm_source=card&via=street", "GET"],
] as const) {
  assert.equal(
    legacyStreetLandingRedirect(pathname, new URLSearchParams(search), method),
    STREET_CARD_REDIRECT_TARGET,
    `${method} ${pathname}${search}`,
  );
}

// Non-root paths, other channels, malformed/repeated values, and non-GET/HEAD methods stay untouched.
for (const [pathname, search, method] of [
  ["/", "", "GET"],
  ["/", "?via=", "GET"],
  ["/", "?via=instagram", "GET"],
  ["/", "?via=friends", "GET"],
  ["/", "?via=luma", "GET"],
  ["/", "?via=creator", "GET"],
  ["/", "?via=groups", "GET"],
  ["/", "?via=venue_flyer", "GET"],
  ["/", "?via=venue_story", "GET"],
  ["/", "?via=tiktok", "GET"],
  ["/", "?via=Street", "GET"],
  ["/", "?via=STREET", "GET"],
  ["/", "?via=%20street", "GET"],
  ["/", "?via=street%20", "GET"],
  ["/", "?via=instagram&via=street", "GET"],
  ["/", "?via=street&via=instagram", "GET"],
  ["/", "?via=street&via=street", "GET"],
  ["/", "?via=street", "POST"],
  ["/", "?via=street", "PUT"],
  ["/", "?via=street", "DELETE"],
  ["/events/7f9c1e9a-3b1d-4c55-9a51-2f7d3c1b8e10", "?via=street", "GET"],
  ["/reserver", "?via=street", "GET"],
  ["/carte", "?via=street", "GET"],
  ["/legal", "?via=street", "GET"],
] as const) {
  assert.equal(
    legacyStreetLandingRedirect(pathname, new URLSearchParams(search), method),
    null,
    `must not redirect ${method} ${pathname}${search}`,
  );
}

// Disabling the legacy switch stops redirecting /?via=street in one toggle.
assert.equal(
  legacyStreetLandingRedirect("/", new URLSearchParams("?via=street"), "GET", false),
  null,
  "disabled toggle must not redirect",
);

console.log("street-card-redirect: all assertions passed");
