# Input validation contract and audit — #77

Date: 2026-09-09. Branch: `feature/input-validation-constraints`, commit `3d5bd33`.
Status: implemented; all nine #77 migrations applied remotely on 2026-09-11; local gate passed. The preview server-credential gap was fixed on 2026-09-14, with successful anonymous photo onboarding verified on #77 and #208. Final PR checks and review state are tracked in #250.

## Current maintained contract

Implementation authorized on 2026-09-09, resumed on 2026-09-11. The earlier pause
statements below describe the historical audit session and are superseded by that
authorization. **All nine #77 migrations are applied remotely; local validation and successful deployed preview photo onboarding have passed**.
On September 11, Marwane authorized integrating the delivered #194 code. The branch
was fast-forwarded to `main` at `6add2da` (including #243/#194 and #247), then the
uncommitted #77 work was reapplied and conflicts resolved. No new commit or push
was made during that integration. Final delivery was subsequently authorized on
September 11, including commits, branch publication and a PR. The private uploader,
rendering, moderation and generated types now come
from that merged baseline.

Maintain this section whenever an input changes. The inventory and approved rule
blocks below remain the original audit evidence; do not silently revise historical
findings to look like deployed behavior.

### Venue-night load tooling (#262, 2026-12-03)

Developer tooling, not an application input; listed because #262 asks for it.
No participant can reach it. Refusals happen before any client or effect.

| Input | Contract | Enforcement and feedback |
| --- | --- | --- |
| `scripts/venue-night-load.mjs` options | Strict `parseArgs` (an unknown option is refused). `--participants` integer 2 to 200; `--arrival-seconds` 1 to 3600; `--onboarding-seconds` 0 to 600; `--steady-seconds` 0 to 3600; `--launch-threshold` 1 to 200; `--like-probability` decimal 0 to 1, at most three decimals; `--label` 1 to 40 of `[a-z0-9-]`; `--out` optional relative path of word characters, dots, slashes and dashes ending in `.json`. Integers are plain ASCII digits, no sign or exponent. | Throws with the option name and bounds. |
| `scripts/venue-night-429-capture.mjs` options | `--max-sign-ins` integer 1 to 1000; `--refill-seconds` 1 to 600; `--out-dir` a plain relative directory name of 1 to 40 word characters or dashes. | Throws with the option name and bounds. |
| `NEXT_PUBLIC_SUPABASE_URL` and `--app-url` for both scripts | Supabase must be exactly `http://127.0.0.1:54321` (no credentials, no path); the development and production projects are refused. The application must be `http://127.0.0.1:<port>` with no credentials, path, query or fragment. | `localStackTargetRefusal` and `localAppRefusal` in `scripts/development-target.mjs`, checked before the first Supabase client; tested in `scripts/test-development-target.mjs`. |

### Landing page next night (#603, 2026-11-28)

The landing page's booking button opens the next upcoming night, read from the
data, and relays the posted link it was opened from. Coverage: isolated
PostgreSQL (`scripts/test-launch-next-event.mjs`), the built HTTP routes
(`scripts/test-launch-http.mjs`) and mocked-browser Playwright
(`tests/onboarding/landing.spec.ts`), plus the admin night page
(`tests/admin/night-page.spec.ts`) for the founder's landing setting. No cookie, no new storage.

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| `/?via=<channel>` | Optional URL parameter. On `GET` or `HEAD` to exact `/` with a single exact `via=street` value (no trimming, casing or repeated `via`; other query parameters may be present), `proxy.ts` temporarily answers `307` to `https://www.instagram.com/amouretteapp/` with `Cache-Control: no-store` while already-printed street cards remain in circulation (toggled by `REDIRECT_LEGACY_STREET_LANDING` in `lib/street-card-redirect.ts`); query parameters are never copied to `Location`. All other channels (`instagram`, `venue_flyer`, `venue_story`, `friends`, `luma`, `creator`, `groups`), non-root paths (including `/events/<night>?via=street`), repeated/malformed `via` values and non-`GET`/`HEAD` requests stay on their normal route: the landing page relays a single known channel as `/events/<night>?via=<channel>` and drops anything else without feedback. Not stored. | `legacyStreetLandingRedirect` in `lib/street-card-redirect.ts` (invoked by `proxy.ts`), and `landingBookingHref` in `lib/landing-night.ts` reusing `bookingChannel`. Tested in `scripts/test-street-card-redirect.mts`, `scripts/test-launch-http.mjs`, `tests/onboarding/landing.spec.ts` and `tests/security/headers.spec.ts`. |
| `GET /carte` | Dynamic QR address printed on timeless street cards. Takes no input: any query parameters are ignored and never copied into `Location`. Only `GET` and `HEAD` are served (`405` for other methods). Always answers `307` to `STREET_CARD_REDIRECT_TARGET` (currently `https://www.instagram.com/amouretteapp/`) with `Cache-Control: no-store`, and inherits baseline security headers plus `X-Robots-Tag: noindex, nofollow` in production via `next.config.ts`. Not stored. | `app/carte/route.ts` with constants in `lib/street-card-redirect.ts` (`runtime = "nodejs"`, `dynamic = "force-dynamic"`). The path is French on purpose: a public address printed on French street cards chosen by the founder. Tested in `scripts/test-street-card-redirect.mts`, `scripts/test-launch-http.mjs`, `tests/onboarding/landing.spec.ts` and `tests/security/headers.spec.ts`. |
| `GET /api/launch/next` | Takes no input: any query parameter answers `400 invalid_request`. Rate-limited with the existing `availability` bucket (`429 request_refused`). Answers `{ event: null }` when no night can be booked, `503 event_unavailable` when the read fails. | `app/api/launch/next/route.ts`. The page treats `null`, `503`, a refusal or a payload `parseBookingEvent` rejects the same way: it shows the waitlist instead of a booking button. |
| `GET /reserver?via=<channel>` (#620) | The stable link posted on Instagram, a story or a flyer. Optional `via`, same contract as `/?via=`: relayed only as a single value exactly equal to `street`, `instagram`, `venue_flyer`, `venue_story`, `friends`, `luma`, `creator` or `groups` (#627); missing, repeated, empty, other casing or any other value is dropped, never copied. Every other parameter is dropped. No body, no other input. Answers `307` to `/events/<night>[?via=<channel>]` for the night `launch_next_booking_event()` returns (landing visibility included), or to `/[?via=<channel>]` when it returns `null`, fails, or returns a payload `parseBookingEvent` rejects. Always `Cache-Control: private, no-store`, so a cancelled and recreated night is followed at the next request. No address budget, like the event page's server read. Not stored. | `app/reserver/route.ts` with `landingBookingHref` and `landingHref` in `lib/landing-night.ts`, reusing `bookingChannel`. No feedback: the destination page validates `via` again. The path is French on purpose: a public address for French visitors chosen by the founder. Tested in `scripts/test-launch-http.mjs` on the production build. |
| `launch_next_booking_event()` | `service_role` only, no argument. Returns the `launch_booking_event` payload of the upcoming night whose waiting room opens first: not cancelled, not terminal and more than 30 minutes before its waiting room opens (ties broken by night id). A night is offered before its bookings open (`status` `not_open`): the landing announces it and its own page says when bookings open. A night a founder hid from the landing page (`private.launch_landing_hidden`) is skipped, so a test night that starts sooner never takes the real one's place. A full night stays the next night; its own page then says it is full. | `revoke all` from `public`, `anon`, `authenticated`. Read-only; no venue id or private column in the payload. |
| `admin_set_launch_landing_visibility(p_night, p_visible)` | Founder command, any time (also after bookings open). `p_night`: required uuid of an existing launch night; `p_visible`: required boolean. Null or unknown night raises `unknown night` before any write. Every night is shown by default; `false` adds the night to `private.launch_landing_hidden`, `true` removes it. Idempotent: a repeated value writes nothing. Each real change logs `landing_hidden` or `landing_shown` in the night's audit. Returns the value set. Changes nothing else about the night: its own page and reservations stay as they are. | `SECURITY DEFINER`, fixed `search_path`, `private.is_admin()` check (`42501 not authorized`); `EXECUTE` to `authenticated` only. Admin night overview, "Landing page" block; a refusal shows "The setting could not be saved. Try again." and keeps the current state. Tested in `scripts/test-launch-next-event.mjs` and `tests/admin/night-page.spec.ts`. |
| `admin_launch_landing_visible(p_night)` | Founder read. `p_night`: required uuid of an existing launch night; null or unknown raises `unknown night`. Returns whether the night can appear on the landing page. | Same guards and grants as the command. A failed read shows "The landing page setting could not load. Refresh to try again." |
| Language buttons in the landing footer | Existing preference: writes one of `fr`, `en`, `es` to the existing `amourette-locale` key through `setPreferredLocale`. | Same contract as the existing language selector; unknown stored values fall back to the browser language. |

### Search indexing and link previews (#277, 2026-11-26)

| Input | Contract | Enforcement and feedback |
| --- | --- | --- |
| `VERCEL_ENV` as the indexing switch | Existing build-time string set by Vercel. Only the exact value `production` (no trimming, no case folding) makes the landing page `/` indexable, lets robots.txt allow crawling with a `Sitemap:` line and fills sitemap.xml with `https://getamourette.com/`. Missing, empty, `preview`, `development` or any other value (including `Production`) is treated as a non-production deployment: every path answers `X-Robots-Tag: noindex, nofollow`, robots.txt is `Disallow: /` and the sitemap is empty. | `lib/search-indexing.ts`, read at build by `next.config.ts` (header), `app/robots.ts` and `app/sitemap.ts`; a deployment never changes it at request time. In production, every path but `/` still answers noindex. Fails closed: an unexpected value can only hide the site, never expose a private page. `scripts/test-search-indexing.mts`, `tests/security/search-indexing.spec.ts`. |
| Link-preview metadata | No request input. The French launch title and description and the image from `public/brand/amourette-vertical-cream.svg` are fixed at build. The copy names the launch city. No venue, night, profile or query value reaches the preview. Canonical URL only on `/`, no `og:url` anywhere. | `lib/site-metadata.ts`, `app/opengraph-image.tsx`, same browser spec. |

### Founder account deletion (#258, 2026-11-25)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| `POST /api/admin/account-deletion` body `{profileId}` | Same-origin JSON only, body at most 1,024 bytes, `Authorization: Bearer <founder access token>` at most 8,192 characters. `profileId` required, a UUID string (`isUuid`), folded to lower case (the Storage folder spelling; Storage prefixes are case-sensitive); anything else is 400 "Invalid profile reference." before any database call. The id comes from the profile the founder has open in profile review, never typed. | The route verifies the token remotely (`getUser`, non-anonymous), then `am_i_admin()` (401/403 otherwise), then runs `admin_delete_guest_account` with the founder's own session; a refusal is 409 with a fixed sentence per reason. Only after `deleted` or `gone` does the service role remove the photo files; a sweep failure is 502 "press Delete again". Any other failure is 502 with a fixed sentence and no provider message. `scripts/test-account-deletion.mts`, `tests/admin/account-deletion.spec.ts`. |
| `admin_delete_guest_account(p_profile)` | New founder-only command. `p_profile` required UUID (NULL refused with `profile required`). Returns exactly one of `deleted`, `gone`, `self`, `founder`, `open_report`, `open_case`, `removed`; only `deleted` changes anything. Check and deletion run under row locks on the account and profile. | `private.is_admin()` in SQL (`not authorized`), `EXECUTE` granted to `authenticated` only; `anon` and `service_role` get permission denied. The route refuses any other return value. `scripts/test-account-deletion-sql.mjs`. |
| Confirmation word in the deletion dialog | Free text, never sent: the Delete button stays disabled until the trimmed value is exactly `DELETE`. | Client only; it guards against a slip, not an attacker (the server checks above do). One request at a time. |

### Founder two-step sign-in and sign-up refusal (#374, 2026-11-25)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Authenticator code (sign-in step, setup, password change, recovery) | Required string. Spaces removed, then exactly six ASCII digits (`0`-`9`); anything else (5 or 7 digits, letters, full-width digits, dashes) is refused before a request. Tried against each verified TOTP factor of the account, first acceptance wins. | `lib/admin-two-factor.ts` shapes it; Supabase Auth verifies the code, its 30 s window and the factor, and issues the `aal2` session. A wrong code shows "That code did not work…"; an unreadable factor list asks to sign in again. Supabase Auth rate-limits verification. `scripts/test-admin-two-factor.mts`, `tests/admin/two-factor.spec.ts`. |
| TOTP enrollment | No user input besides the code: Supabase Auth generates the secret and QR code; the friendly name is generated (`Authenticator <UTC minute> <4 random chars>`). An unfinished earlier TOTP enrollment of the account is removed first. | Supabase Auth refuses a second factor without `aal2`, and at most 10 factors. The secret is shown only on request, never stored or logged by the application. |
| Founder access (`private.is_admin()`, so `am_i_admin()`, every admin RPC and policy) | From the session JWT only: `aal` must equal `aal2` exactly and `auth.uid()` must be in `public.admins`. A missing, `aal1` or malformed level is refused. `public.founder_second_factor_needed()` tells the caller only whether it is a founder without the second factor, to offer setup. | SQL (`scripts/test-founder-account-sql.mjs`); `/admin` shows the code step or setup. `tests/admin/two-factor.spec.ts`. |
| `public.hook_before_user_created(event)` | Called by Supabase Auth only (`supabase_auth_admin`), with the user about to be created. `user.is_anonymous = true` passes (`{}`); anything else, including a missing flag, returns HTTP 403 "Sign-up is closed.". Admin API creation does not call it. | SQL; no API role can execute it. Inert until enabled under Authentication > Auth Hooks. `scripts/test-founder-account-sql.mjs`, `tests/admin/two-factor.spec.ts`. |
| `public.founder_second_factor_needed()` | No arguments. Reads only the caller's session: `auth.uid()` and the JWT `aal` claim. Returns true only when the caller has an `admins` row and the claim is not exactly `aal2`. | `security definer`, fixed `search_path`; execute granted to `authenticated` only. It answers about the caller alone and grants nothing: `/admin` uses it to offer setup instead of the sign-in form. SQL test covers founder at aal1/aal2, non-founder, missing claim. |
| New founder password (reset and rotation) | Unchanged client rule (at least 12 code points, no trimming). Server side: Supabase Auth `Minimum password length` 12, refused with `weak_password`; Auth counts UTF-8 bytes up to v2.197 and code points from v2.198, so it never refuses a password the client accepts. | Dashboard setting on each hosted project. Not proved here: on development the 11 code point refusal fails today (2026-11-25), and the CI stack (Supabase CLI 3.1.0) did not apply `minimum_password_length = 12` in run 45619012429, so the setting was removed from `supabase/config.toml` rather than claimed. |

### Founder moderation action history (#234, 2026-11-25)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| `admin_moderation_history(p_profile_id, p_venue_night_id)` from the moderation view | New founder-only read. Both arguments optional UUIDs (SQL NULL or omitted means no filter); a malformed UUID is refused by PostgREST before the function runs. Returns at most 200 events, newest first; no free text, no note, no founder id (only `by_me`). The person and night come from the report the founder opened, never from typed input. | `private.is_admin()` in SQL, `EXECUTE` granted to `authenticated` only (participants get `not authorized`, `anon` gets permission denied). A failed read shows "Could not load the action history." with Retry. `scripts/test-moderation-history-sql.mjs`, `tests/moderation/action-history.spec.ts`. |
| `eject_from_venue`, `restore_to_venue`, `moderate_case`, `review_report` | Arguments unchanged. Each successful call now also writes one `private.moderation_events` row (two for a report that closes its case) in the same transaction; a refused call writes nothing. | Same checks as before; the event table refuses update, delete and truncate and has no API grant. |

### Founder "Remove for tonight" (#482, 2026-11-24)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| `eject_from_venue(p_profile_id, p_venue_id, p_reason, p_note)` from Tonight | Unchanged server contract: admin session required; profile and venue UUIDs required; reason one of `harassment`, `fake_profile`, `underage`, `unsafe_behavior`, `other` (default in the dialog `unsafe_behavior`); note optional, at most 500 code points after trimming, empty sends nothing. Applies to the venue's active night only (waiting or live, before `closes_at`). The profile UUID comes from the founder's own `admin_photo_queue(p_night)` read, the venue UUID from the night being shown. | `private.is_admin()`, reason list and `private.valid_input_text` in SQL; repeated removal of the same person the same night updates the same audited row. The dialog checks the note bound before the request and holds one request at a time. A paused or ended night is refused by the server and shown as "This night is paused or over"; the row stays removable. `tests/admin/remove-for-tonight.spec.ts`. |
| Participant search on Tonight | Free text, never sent anywhere: a case-insensitive substring filter on the first names already loaded. | Client only; an empty or unmatched search shows an explicit empty line. |

### End of the night in a conversation (2026-12-09)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Browser storage `amourette-chat-night-end:<match UUID>:v1` | Optional `sessionStorage` string: the end time of a conversation this tab has opened, as the ISO timestamp the server returned for that match. Read as "the night is over" only when it is at most 40 characters, parses to a finite date and that date, minus two minutes of slack for a slow phone clock, has passed. Written only after the server returned the match to this guest. | `app/chat/[matchId]/page.tsx` reads it only when the server returns no match. A missing, oversized or unparseable value, a future date, or storage that throws reads as "not over": the guest gets the existing neutral refusal. It changes one sentence on the screen and authorizes nothing: messages and the match stay behind the server's access rules. `tests/match-chat/night-end.spec.ts`. |

### Report someone from tonight (#482, 2026-11-24)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Browser storage `amourette-seen-tonight:<own profile UUID>:<night UUID>` | Optional `localStorage` JSON array of `{id, first_name, photo_url}`: `id` a UUID, `first_name` null or a string of at most 200 UTF-16 units, `photo_url` null or a string of at most 1,024 units; extra fields dropped, duplicates dropped, at most 100 people, raw value at most 64,000 characters. Written only from profiles the server already returned to this guest (room feed, matches, chat partner), most recent first, never her own profile. Only the current guest's current night is kept: other keys with the prefix are removed on write. | `lib/report.ts` parses before use; a malformed, oversized or foreign value reads as an empty list, and storage that throws is tolerated (the list then holds who is on screen now). The list only offers names; it authorizes nothing. `submit_report` still decides who may be reported (shared presence that night). A name stored here is not re-checked against later name moderation; it is shown only to the guest who already saw it, on her device, for that night. `scripts/test-input-validation.mts`. |
| Browser storage `amourette-feed-order:<own profile UUID>:<night UUID>` | Optional `localStorage` JSON array of profile ids: canonical UUID strings, all distinct, at most 500, raw value at most 20,000 characters (`FEED_ORDER_MAX_IDS` in `lib/empty-room.ts`). It holds the order this guest's room feed showed last for that night, profile ids only (no name, photo or interaction). Written by the room whenever its non-empty feed changes; an empty feed (hidden, left) is not written. Only the current guest's current night is kept: other keys with the prefix are removed on write. Read and written through `lib/safe-storage.ts`. | `parseFeedOrder` reads anything malformed (bad JSON, not an array, a non-UUID or duplicated value, more than the bound) as no memory; a key for another guest or another night is never read. Without a memory (none, refused or unreadable storage) the feed shows the guest's own order from `feedOrder`, a hash of the guest, night and profile ids. An id that is no longer in the server's feed is skipped. It authorizes nothing and adds nobody: it only orders the profiles the server already returned (`room_candidates`, RLS and night presence unchanged). `scripts/test-feed-order.mts`; `tests/room/feed-shuffle.spec.ts` covers each refusal and blocked storage in the browser. |
| `submit_report` arguments from the picker and the block dialog's "also report" option | Unchanged contract (reported UUID, night UUID, reason in the five values, optional note of at most 500 code points after trimming, required for `other`). The block dialog sends its own reason and note. | Same server checks. The client sends one request at a time (submit button disabled and in-flight guard), checks the note bound and the `other` note before the request, and maps the duplicate refusal ("already reported") to a confirmation instead of an error. `tests/room/report-anyone.spec.ts`. |

### Global security headers configuration (#377, 2026-11-18)

| Input | Contract | Enforcement and feedback |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` as a policy source | Existing build-time string. Parsed as a URL; only its `http(s)` origin and the matching `ws(s)` origin enter the observed Content Security Policy, as normalized by the URL parser (lowercase host, default port dropped). | `lib/security-headers.ts`, evaluated by `next.config.ts` at build. A missing, malformed or non-HTTP value adds no origin, so the policy stays `'self'` only and reports the backend instead of widening. `npm run test:security-headers`. |
| `CSP_REPORT_URI` | Optional build-time string, empty by default. One absolute `http(s)` URL; its normalized form must contain no `;`, `,` or whitespace. Not a secret, never a `NEXT_PUBLIC_` variable. | Same module. An invalid value is ignored (no `report-uri` directive) rather than corrupting the header. Appended only to the report-only policy; no application route receives reports. Same test. |

### Photo read once at selection (#672, 2026-12-16)

| Input | Contract | Enforcement and feedback |
| --- | --- | --- |
| Photo chosen in a picker | Unchanged accepted types, 20 MiB and 25-megapixel bounds. The whole file is read once at selection, and its type is the one its first bytes prove (JPEG, PNG, WebP, or a HEIC brand), whatever the picker declared. Unrecognized bytes keep the declared type and its existing refusal. | `readSelectedPhoto` in `lib/photo-selection.ts`, sharing `photoSignatureType` with the server check. A file that cannot be read is refused at selection with `photoPrepareFailed`. `scripts/test-photo-selection.mts`. |
| Photo refused by the server as `invalid_photo` | The server contract is unchanged and as strict. The browser sends one new JPEG of what it displays (longest side at most 2,560 pixels, round framing recomputed in its pixels), which passes the same validation. A second refusal shows `photoPrepareFailed`, which asks for another photo. | `submitPhoto` in `lib/photo-client.ts`, `reencodePhoto` in `lib/optimize-photo-upload.ts`. `tests/profile/photo-survives-onboarding.spec.ts` runs the server's own preparation on the staged bytes. |

### Photo byte signature before decoding (#366, 2026-11-16)

| Input | Contract | Enforcement and feedback |
| --- | --- | --- |
| Photo bytes (upload, prepare, review, stored source) | Unchanged type, size and pixel bounds. The first bytes must now carry the signature of the declared type before any decoder runs: JPEG `FF D8 FF`; PNG its 8-byte signature; WebP `RIFF` at offset 0 and `WEBP` at offset 8. HEIC keeps its separate conversion path and its converted output passes the same check. | `hasPhotoSignature` in `lib/server/photo-validation.ts` (signatures in `photoSignatureType`, `lib/photo-upload.ts`, since #672) runs inside `validatePhotoContent`, the single server entry to Sharp for participant bytes. SVG, GIF, TIFF, AVIF and any other bytes under an accepted MIME are refused with the existing `invalid_photo` feedback and never reach a loader. Full decoding and the decoded-format comparison remain. `scripts/test-photo-validation.mts` covers mislabelled formats, cross-type signatures and truncated headers. |

### Venue lookup by slug (#364 pilot scope, 2026-11-16)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| `venue_by_slug(p_slug)` RPC argument | Required text. Exactly the persisted venue slug: 1–80 lowercase ASCII letters, digits or hyphens, compared byte for byte. No trimming, case folding, Unicode normalization or pattern matching. Null, empty, malformed, over-long and unknown values all return zero rows; a valid slug returns exactly one row with `id`, `slug`, `name`, `city`, `timezone`. It is a read with no effect, so a refusal is an empty result, not an exception. | `/v/<slug>` and `/profile?venue=<slug>` keep their existing `isVenueSlug` route guard before the call. The `SECURITY DEFINER` function repeats the pattern in SQL (`collate "C"`), requires `auth.uid()`, and is executable by `authenticated` only (`anon`/`public` revoked). The room shows the existing "venue not found" state; the profile entry falls back to `/`. Covered by `scripts/test-venue-access-sql.mjs`; the real-database browser assertion (`tests/room/venue-access.spec.ts`) lands with the application of `20261116000002`, since it cannot pass before. |
| Direct `venues` reads by participants | No participant-supplied filter (id, slug, pattern) returns a venue the session has not attended. RLS returns rows only to founder admins and for venues where the caller owns a presence row. | `venues_select_admin_or_attended` policy with `private.is_admin()` and `private.my_attended_venue_ids()`; a refused read is an empty result. The slug is the only handle a newcomer can present; the venue UUID it resolves to then feeds the unchanged `record_venue_scan`, `venue_night_state` and `check_in` arguments. |

### Onboarding navigation and confirmation (#321/#322, 2026-10-21)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Name keyboard submission | Required string, 1–30 Unicode code points after boundary trimming; existing raw 16 KiB UTF-8 cap and NUL/unpaired-surrogate refusal. No casing or Unicode normalization. Autofocus, `autocomplete="given-name"` and `enterkeyhint="next"` do not alter the value. | Enter prevents native submission and advances only through the same `isValidText` gate as Continue. Composing/repeated Enter is ignored. Invalid drafts remain visible with existing feedback. HTTP/SQL validation still owns final creation; keyboard navigation causes no profile write. Browser coverage includes blank/whitespace, 31- and 30-code-point emoji names and composition. |
| Gender and interest navigation | Gender remains exactly `woman`, `man` or `nonbinary`; empty string is incomplete. Interests remain a nonempty set of 1–3 allowed genders. No trimming/coercion. Gender selection schedules one 250 ms advance, immediate under reduced motion. | New selection replaces the pending timer; navigation, step change and unmount cancel it. Returning with an existing selection requires Continue or another selection. Interests never auto-advance. Both answers remain only in mounted memory; the unchanged draft contract excludes them and consent. Final HTTP/SQL consent and value checks remain authoritative. |
| Optional bio action | Existing optional string, empty/whitespace becomes null on submission; 0–300 trimmed Unicode code points, raw 16 KiB cap, no case/Unicode normalization and existing invalid-text refusals. | Trimmed-empty text labels the action Skip / Passer / Omitir; otherwise Continue. The same validation still blocks invalid or excessive text without truncation. No new persistence or server input. |
| Confirmation editing and adulthood | Card activation is fixed local navigation to photo step 1; top Back returns to bio step 4. Both disable while saving. Adulthood remains an explicit boolean checkbox and must be literal true at submission; matching agreement remains separate, initially false, with its existing version/locale contract. | No Recrop or file input on confirmation; existing photo-step validation remains. Shared age label is shortened in onboarding and the standalone age gate. Matching wording is unchanged. Browser checks cover keyboard card activation, navigation, 44px back target and independent consent. |

### Nights home navigation (#162, 2026-10-21; slice 1, local implementation)

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| `/admin?view=` | Optional decoded URL string; absent/null, empty and unknown values fall back to Upcoming. Only exact `past` selects Past; exact `upcoming` also renders Upcoming. No trimming, case conversion or Unicode normalization; first value wins for repeated keys. Accepted enum length at most 8 ASCII characters; no numeric units. | Client `parseNightsHomeFilters` allowlists before filtering. Native `history.pushState`, integrated with Next's `useSearchParams`, synchronously writes `view=past` or omits the key without fetching a server route. Reload and history restore the selection. Invalid values show Upcoming without a blocking error. This display filter grants no access and issues no mutation. |
| `/admin?venue=` | Optional decoded URL string; accepted only as an exact 36-character lowercase canonical UUID present in the loaded visible venue set. Null, empty, malformed, unknown and currently hidden test venue IDs become All venues. No trimming or normalization; first repeated value wins. | `isWorkspaceId` and loaded-set membership run before filtering; the select displays All venues on refusal. Generated links contain only recognized values. Database RLS and founder RPC enforcement remain authoritative. |
| Show test venues (Schedule filter row; applies to both sections) | Native checkbox boolean in component-local state, initially false; no URL or storage input. | Hidden venues are excluded from both sections and the venue filter. Explicitly showing them enables their filter option and adds Test chips. Reload resets the checkbox. |
| Mobile Account disclosure | Local boolean, initially false; native button activation toggles it. No URL, storage or server input. | `aria-expanded` reports visibility and `aria-controls` identifies the panel. Escape closes and returns focus to the trigger; outside pointer, pathname changes and history traversal close it. Actions retain the existing password/sign-out contracts. |
| `/admin/venues/[venueId]`, `/admin/nights/[nightId]` and legacy `/admin/venues/[venueId]/nights/[nightId]` | Required path strings, URL-decoded once, in exact 36-character lowercase canonical UUID form; no trimming, case conversion or Unicode normalization. Malformed percent encoding is rejected. Legacy route validates both IDs and permanently redirects to the canonical night URL. | The narrowly matched Next.js proxy returns HTTP 404 for malformed IDs and HTTP 308 with a canonical Location for valid legacy links before rendering or queries. Legacy query parameters are not forwarded, matching the page redirect. Server page `notFound()` guards remain as a backstop. Behind the persistent founder gate, the dedicated dashboard uses the existing typed venue/night projections and participant-count RPC. It selects the night by `id` and then its venue by `id`, using explicit columns and limit 1. Realtime filters to that night ID; focus/visibility also refresh these rows. A visible-tab 15-second interval refreshes only the clock and existing participant-count RPC, retaining only this night’s count client-side because the RPC has no argument. The schedule editor separately reads only other nights at this venue, by `venue_id`, when opened; failed overlap reads block editing until retry succeeds. Missing or inaccessible nights or venues show Night unavailable and Back to Nights; failed reads offer Try again or Refresh night. UUID syntax and the UI gate do not replace RLS. |

Nights home uses the existing typed venue/night reads and participant-count RPC;
no new RPC or SQL input contract is introduced. Bookings are omitted because
`admin_launch_overview` aggregates finance and its allocations combine temporary
holds with confirmed reservations, rather than supplying a cheap booked count.

### Tonight operations (#162, slice 5; local implementation)

| Input / boundary | Runtime contract | Enforcement and feedback |
|---|---|---|
| `/admin/tonight?night=` and Active night select | Optional decoded string, first repeated parameter wins. Exact 36-character lowercase canonical UUID only; no trimming, case conversion or Unicode normalization. Must belong to the loaded, founder-visible, active night set after the test-venue filter. Null, empty, malformed, unknown, hidden-test, future and terminal IDs fall back to the first active night in entry-time order, or no selection if none are active. No numeric units. | `parseTonightNight` and `selectTonightNight` apply syntax, membership and `groupWorkspaceNights` lifecycle rules before any selected-night RPC. Native history writes only an accepted UUID; reload/back/forward restore selection. The query cannot request an arbitrary night or authorize a mutation. Fallback has no blocking error; no active night shows the next upcoming entry in venue-local time and a Nights link. |
| Include test venues | Native boolean checkbox, initially false; component state only, no storage. | Filters both active and upcoming nights. Hiding a selected test venue reselects the first eligible active night and unmounts its arrival flow. The sidebar Live chip always excludes test venues. |
| Tonight reads / refresh / Live chip | Explicit typed venue identity and nonterminal night schedule/status projections plus the existing participant-count RPC. Selected reservation-event detection uses the existing overview; arrival counts use `readArrivalSummary` (validated timestamps, booleans and nonnegative safe-integer person counts). No booked count is inferred from allocations or arrival counts; show verified as Arrived and remaining as Remaining. | Visible-tab 15-second refresh and focus/visibility; quiet manual refresh. Superseded/unmounted reads are ignored. Failure retains the last snapshot/counts with an explicit stale-data alert. Arrival summary polling belongs to the embedded flow while scanning, avoiding a second summary poll. Shell performs one lightweight joined query (explicit lifecycle columns, real venue, live status, no terminal timestamp, future close, limit 1), on mount/focus/visibility, room-command success and every 60 visible seconds. No attendance or reservation read for the chip; failures suppress it, and a local timeout removes it at closing. Existing founder gate, RLS and RPC authorization remain authoritative. |
| Scan / manual lookup / Back / Next guest | Internal component state only: `scan`, `lookup`, or null. No new URL, camera-payload or command inputs. Embed the existing ArrivalOperations component with its exact QR, lookup, verification-note, revision, confirmation, correction and uncertain-result contracts. Changing active night unmounts the old flow and releases its camera. | Scan opens the existing camera; manual lookup focuses the existing search input. Back returns to the same Tonight selection; Next guest resets selection and returns to scanning/lookup. Leaving an open, unconfirmed guest (Next guest, Scan, another lookup result, Back) first asks Confirm arrival or Skip, not arrived (#474); Confirm reuses the same confirmation command and note rule, and moves on only once the read-back shows the arrival. Only a loaded reservation event exposes arrival actions. Attendance history remains per guest; no event-wide Last arrivals read is invented. |
| Shared room controls | Fixed internal enum `launch`, `close`, `reopen`; existing selected night UUID passed as `p_venue_night_id`. The full night page additionally retains its existing `cancel` action and cancellation guards. No free-text command or new SQL. | Both pages use `useRoomActions`, `RoomControls` and `RoomConfirmation`. Tonight confirms inline; the full page retains its dialog. Existing state/time guards, RPC names, preservation explanations, cancellation/refund copy and server refusal messages are unchanged; synchronous submission guard prevents double commands. No room mutation runs on first click. |

Pure URL/selection assertions are in the admin review logic script. Mocked Tonight
browser coverage includes empty/next night, counters, test filtering, history and
invalid selection, arrival confirmation/notes, room refusals, sidebar and 320/390 px
target geometry. Build, Playwright execution and Vercel visual inspection remain
pending under the slice's explicit validation limits.

### Venue directory and details (#162, slice 4; local implementation)

| Input / boundary | Runtime contract | Enforcement and feedback |
|---|---|---|
| `/admin/venues?city=` | Optional decoded URL string, first repeated key wins. Exact `Paris` or `New York` (at most 8 characters), otherwise All, including absent/null, empty, whitespace-padded, wrong-case and unknown values. No trimming, casing or Unicode normalization. No numeric units. | Shared rollout `LOCATIONS` and `parseVenueCity` allowlist before filtering already-loaded venues. Native history writes recognized city names or omits the key; reload/back/forward restore the filter. Counts reflect the test-venue toggle before city filtering. Invalid values display All with no mutation. |
| Directory Show test venues | Native boolean checkbox, initially false, component-local only; no URL or storage input. | Test venues are excluded from cards and city counts until enabled, then carry a Test chip. An empty filtered set has a distinct no-match message; the overall empty directory offers Add venue. |
| `/admin/venues/new` and venue detail reads | Static creation route is exempt from the UUID proxy check, like `/admin/nights/new`; all other venue detail IDs retain the exact lowercase UUID contract above. | All pages remain behind the existing console founder gate. Directory reads only explicit venue identity/address and night timing/status columns. Detail reads restrict venues by `id` (limit 1), nights by `venue_id`, and realtime by the same identifiers. Refresh on visible-tab 30-second timer, focus, visibility and relevant realtime changes; stale responses are ignored. Failed reads preserve the last complete snapshot and offer Try again. Unknown/inaccessible venues show Venue unavailable. No reservation overview, booking/arrival totals or new RPC is fetched. |
| Add venue / inline Details | Required name string, boundary-trimmed, 1–120 Unicode code points; whitespace-only refused. No Unicode normalization of the name. Required location is exactly one shared rollout city, mapping to its fixed IANA timezone. Address is optional string, boundary-trimmed, at most 300 Unicode code points; empty becomes null. No HTML `maxLength`. | Validate all fields before effects with existing text helpers. New slugs reuse `createVenueSlug`: a readable stem (lowercase, NFD accent stripping, ASCII hyphens, at most 63 characters, `venue` when empty) followed by a hyphen and 16 random base32 characters (`a-z2-7`, 80 bits from `crypto.getRandomValues`), so the slug cannot be derived from the public venue name (#472) and existing 1–80 ASCII lowercase letters/digits/hyphens validation; edits preserve the slug. Existing `save_venue_details` receives null or the persisted UUID, trimmed name, slug, allowlisted city/timezone. Only a changed address calls `admin_set_venue_address` with that UUID and trimmed address/null. Existing SQL authorization, text constraints and test-venue protection remain authoritative. City/timezone changes now share the address freeze while registration has opened and the booked evening is noncancelled, nonterminal and not ended; unchanged location permits renaming. SQL refuses before any update with `location is frozen while reservations are open`; the form shows “Rollout location is frozen while a booked evening is open.” and retains the draft. New venue creation is unaffected. |
| Save/Cancel and partial address failure | Form draft is local component state; Save uses a synchronous ref and disabled controls to prevent concurrent submission. Cancel discards unsaved fields and restores the latest read values. No new storage/query notice. | Details edit independently from nights, QR and deletion. If identity save succeeds and address fails, explain the partial success, retain the persisted UUID and draft, and retry against that same venue rather than creating another. New-page Cancel then links to the created venue. Full success navigates to the new detail page, or updates the existing read view and notice. Permanent test venues expose the existing protection notice and no Edit or Delete controls. |
| Delete venue / production QR | Delete confirmation string must exactly equal the current venue name, without trimming or normalization; input is not persisted. Command accepts only the already validated venue UUID. QR/copy/download use `productionVenueUrl` with the stored validated slug, never the browser origin. | Collapsed danger section opens the existing modal confirmation and `delete_venue_configuration` command; reservation-history refusal retains the dialog and server message. Success returns to the directory. QR and clipboard errors have explicit feedback and QR retry. All interactive targets are at least 44 × 44 CSS px (checkbox uses its label target). |

Pure status/filter and static-route assertions are in the admin review logic script.
`tests/admin/venues.spec.ts` retains the prior workspace's behavioral checks and adds
city/history fallback, test visibility, card statuses, address partial-failure retry,
Unicode boundaries, edit cancel, production clipboard and mobile geometry coverage.
Build, browser execution and Vercel visual inspection are deferred for this slice;
these added assertions are not claimed as executed browser coverage.

### Night dashboard navigation (#162, slice 2)

| Input / boundary | Runtime contract and enforcement | Feedback / coverage |
|---|---|---|
| `/admin/nights/[nightId]?tab=` | Optional URL string; absent/null, empty, unknown, wrong-case or whitespace-padded values resolve to `overview` without normalization. Exact allowed values: `overview`, `reservations`, `waitlist`, `arrivals`, `activity`, `report` (at most 12 ASCII characters). Read the first value for repeated parameters. Reservations, waitlist, arrivals and activity require an existing reservation event; report requires a terminal night. Inapplicable values also resolve to overview. Client parsing controls presentation only; existing founder gate, RPC authorization and RLS remain authoritative. Tab clicks and arrow/Home/End keys push native history entries; reload and back/forward read the URL. | Fallback shows Overview without an error or mutation. Pure-helper tests cover allowed, malformed and inapplicable values; mocked browser tests cover reload, back and keyboard selection. |
| Schedule and reservation commands | Existing inputs, Unicode limits, local-time resolution, confirmations, server validation and RPC arguments are unchanged. `NightScheduleDialog` owns schedule editing (creation moves to its dedicated page in slice 3); reservation settings, list/detail/actions, audit and organizer sections share one `useLaunchEvent` overview/refresh. Terminal nights hide schedule/configuration/lifecycle edits; refund and attendance correction commands keep their existing server eligibility checks. | Existing behavioral browser assertions retained with tab navigation; static/logic checks run locally, browser execution remains reviewer-owned for this slice. |
| Public booking links and QR | `productionEventUrl` accepts the already UUID-validated night route ID and constructs only `https://getamourette.com/events/<nightId>`. No browser origin or free-form destination input; header, booking card, waitlist and QR use the same helper. Registration cutoff is derived from the existing night entry instant minus 30 elapsed minutes, matching the maintained server policy. | Clipboard/QR failures retain explicit error feedback. Logic tests cover URL and cutoff including DST/year rollover. No new RPC, SQL, dependency or shared-data change. |


### Guided night creation (#162, slice 3; local implementation)

| Input / boundary | Runtime contract | Enforcement and feedback |
|---|---|---|
| `/admin/nights/new?venue=` and venue select | Optional decoded URL string; first repeated value wins. Preselect only an exact 36-character lowercase canonical UUID in the loaded founder-visible venue set, including explicitly labeled test venues. No trimming, case conversion or Unicode normalization. Null, empty, malformed and unknown values leave the select empty. Required select value must belong to that same set; real venues sort before test venues. | Client `preselectedVenue` validates syntax and membership before selection or scoped night reads. Close targets the initial recognized venue page, otherwise `/admin`; changing the selection does not change that return destination. No arbitrary return URL. Static `/admin/nights/new` is explicitly exempt from the detail UUID proxy check; other malformed detail IDs still return 404. Existing founder gate and RLS remain authoritative. |
| When step / `schedule_venue_night` | Required date `YYYY-MM-DD`, entry/guaranteed launch/close `HH:mm` strings in the selected venue's IANA timezone, without trimming or normalization. Guaranteed launch must be strictly after entry on the same local date. Only close rolls to the next calendar day when its clock time is at or before launch. Existing venue-time resolution refuses incomplete, invalid, nonexistent and ambiguous wall times. Required launch threshold is a finite integer from 1 through 2147483647 people. Venue ID is recognized as above. RPC receives UTC ISO timestamps and the integer threshold. | `validateNightSchedule` shares the editor's order, timezone, rollover and overlap calculations. Only the chosen venue's `id,venue_id,waiting_opens_at,closes_at` projection is read, once per selection/retry; stale responses are ignored. Pending/failed reads block Continue; retry is explicit. Intersecting windows at that venue are refused, adjacent windows allowed. Inline errors on Continue preserve all fields; changing an input clears its stale field and dependent timing errors. Review revalidates before effects. Existing server schedule authorization, future-time, ordering and overlap constraints remain final, including concurrent changes after the client read. |
| Entry mode / reservations / `admin_configure_launch_event` | Required local choice exactly `reservations` or `walk-in`; initially unset. Reservation fields are required only for reservations. Opening is a required, untrimmed, complete unambiguous venue-local `YYYY-MM-DDTHH:mm`, normalized to UTC ISO. Empty drafts default to the next local quarter hour at least 10 elapsed minutes from now; “Use next available time” resets to that same safe slot, never a current/past instant. The helper skips ambiguous DST times. For non-frozen configuration, opening must be strictly after the current time and strictly before entry minus 30 elapsed minutes. Frozen capacity edits retain the original opening instant. Capacity is an untrimmed 1–6 digit string, converted to an integer from max(1, current allocations) through 100000 places (new night allocations = 0). Deposit is an untrimmed 1–6 digit decimal with at most two fractional digits, amount 0.01–999999.99 major currency units; converted with rounding to 1–99999999 integer minor units. Currency is exactly `eur` or `usd`, defaulting by venue timezone. Policy is fixed `launch-v1` in creation; recovery/editor retains the existing required 1–80 ASCII letters/digits/dot/underscore/hyphen input without normalization. | Shared `validateReservationConfiguration` is used by both the creation step and existing configuration dialog; no second normalization implementation. Invalid steps produce inline errors and no RPC; Review rechecks the current clock before scheduling and returns to step 2 with the opening field error if time has passed. The configuration dialog uses the later of browser time and overview server time. Past openings show “Registration must open in the future.” and cutoff violations show “Registration must open before booking closes, 30 minutes before entry.”; the existing server refusals `opening must not be in the past` / `invalid registration schedule` map to those same field errors. A creation refusal after the schedule succeeded retains the saved night and opens its recovery settings with the mapped field error (bounded informational query text grants no authority), never schedules a duplicate; changes clear the affected error, and changing entry mode clears errors for the previous choice. Existing SQL enforces future registration opening, booking cutoff, allocations, currency/deposit/policy and schedule locks. Booking closes 30 elapsed minutes before entry; opening registration freezes deposit/currency/policy/schedule. No new RPC, grant or SQL. |
| Submission and navigation notice | Step is component state, integer 1–3 controlled by form actions, with no URL or storage input. In-flow Back/Edit preserves inputs; browser Back is not intercepted and can leave the flow. Dirty input registers `beforeunload` for reload/tab-close only. A synchronous ref plus disabled controls prevents duplicate concurrent submission. Creation uses the existing schedule RPC's returned object `id`, checked as a canonical UUID, then optionally calls the configuration RPC with that ID. | A schedule error stays on Review with the server message and draft. Configuration refusal/transport failure after creation navigates to the new Overview and provides the existing Reservations & deposits setup dialog as recovery. Neither failure automatically retries creation. Unexpected/missing returned ID asks the founder to check Nights before retrying. |
| `/admin/nights/[nightId]?scheduled=1&reservationError=` | Optional decoded display strings; first repeated value wins. Only exact `scheduled=1` enables the notice. Optional reason is boundary-trimmed, otherwise unnormalized plain text, accepted only at 1–1000 Unicode code points; empty/overlong reasons fall back to the success notice. The creation writer caps server reasons to 1000 code points before URL encoding. No numeric units, storage or HTML interpretation. | `creationNotice` renders React text only; these parameters authorize no operation and are not evidence of server state. Success says Night scheduled. Partial failure remains visible across reloads until a reservation event is successfully read; unrelated dashboard notices cannot erase it. The authoritative event read suppresses the recovery warning after setup. |

Pure helper coverage is in `scripts/test-admin-dashboard-review.mjs`; mocked
creation, failure/recovery, scope/races, mobile geometry and keyboard journeys are
in `tests/admin/create-night.spec.ts`. The reviewer reported all 17 initial creation
browser tests passing after scoping alert selectors to main, plus successful lint,
TypeScript and build. Review-round corrections clear stale errors, use ordinary
radio indicators, and format dates through `formatWorkspaceDate` in the venue zone.
The compact mobile summary precedes the form on steps 1–2 and is absent on Review,
so controls are not followed by duplicated content. Revised browser assertions and
visual inspection remain pending; this correction round does not run build/Playwright.

### Reservation lifecycle mail (#189, 2026-10-17; shared schema applied)

Migration `20261017000001_launch_lifecycle_mail.sql` extends #184's private outbox
and was applied with founder approval as remote `20261017205749` on October 17.
Generated RPC types were reconciled selectively and TypeScript checking passes.
Catalog grants/RLS, rolled-back SQL role refusals and hosted PostgREST
anonymous/service missing-claim refusals pass. Security advisors add only the
intentional INFO for a private RLS table without policies; no new WARN/ERROR.
Whole-row hashes confirm reservation/payment/refund/credential preservation;
no mail was backfilled or sent. Application publication and delivery stay pending.

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Lifecycle sources | Existing authoritative paid-confirmation transition, participant/organizer cancellation audit entries, audited founder email correction and refund state `succeeded`. No new public HTTP input. Kinds exactly confirmed_access/recovery/participant_cancelled/event_cancelled/event_postponed/refund_succeeded/corrected_summary. | Transactional triggers queue one delivery per event/recipient snapshot using stored locale/email and trusted Checkout origin. Minimal private reservation/event receipts survive mail pruning; refund dedup includes operation UUID so verified replacement success remains a distinct event. No reminder, attendance, initiation, failure or delay mail. No historical backfill. |
| Claim/context RPCs | Existing origin/allowlist contract; claimed reservation UUID and kind validated at runtime. New service-only `read_launch_mail_context` requires job/claim UUIDs and a live 60-second lease. Context includes stored recipient, exact en/fr/es locale, venue name (1–120 code points), optional city (1–120) and address (1–300), IANA timezone, finite start/end/deadline timestamps, actual integer payment amount 1–99,999,999 minor units and eur/usd, exact reservation/refund/reason enums, boolean QR/refund/deadline flags, nullable boolean cancellation eligibility and nullable encrypted payload. Revision is 64 lowercase hex SHA-256 characters. No coercion or new normalization. | Database rechecks current recipient, suppression, proof/credential snapshots and lifecycle before rendering and immediately before sending. Cancelled/ended confirmations and refund success subsequently invalidated by failure are suppressed. Claimed ID/kind/email/locale/origin must match context; QR helper must return the same recipient/locale/night. Malformed context causes no provider request and follows bounded retry/manual investigation. Current summary/confirmation payloads that become stale, and cancellation payloads whose refund eligibility changes, are suppressed, never regenerated under an attempted provider key; requested access recovery remains available. |
| Frozen provider payload | `bind_launch_mail_payload`: required job/claim UUIDs, required matching context revision, encrypted envelope exactly `v1.` plus base64url characters, total length 103–262,144. Plain provider JSON 47–190,000 UTF-8 bytes. No trimming. Purpose-separated AES-256-GCM envelope stores complete immutable sender, recipient, subject, HTML, plain text and optional inline PNG attachment; plaintext exists only in the server worker and provider. | Service-only lease/context/eligibility checks before first binding; later binding cannot replace the body. The same `launch-access/<job UUID>` idempotency key and exact body are retried within the existing 23-hour horizon. Legacy failed/sending attempts lacking a frozen body become unknown during rollout instead of changing the attempted payload. No direct private-table grants. Existing seven-day queued expiry and 30-day terminal retention apply; unexpired proofs remain protected. |
| Management link / QR attachment | Existing explicit fragment proof exchange; every proof (initial, corrected-summary, recovery) lasts until 24 hours after the reserved night closes and at least 24 hours from binding (#476). A recovery link renews management access while preserving arrival; an initial or corrected-summary link shares the current management access and renews it only once a founder correction has ended it. Inline attachment uses fixed CID reservation-qr, filename reservation-qr.png, MIME image/png and base64 PNG bytes generated by the existing trusted QR helper. Since #406 every reservation mail also carries one static brand attachment: fixed CID amourette-logo, filename amourette.png, MIME image/png, a 9 KiB constant compiled into the server (`lib/launch-mail-logo.ts`), no guest data and no input; the sealed body stays within the existing 190,000-byte bound. No third-party/public image URL. | Confirmation replaces minimal initial access mail. Founder correction suppresses all pending prior mail, including when reverting to a previous address; fresh proof/current summary goes only to stored corrected recipient. Cancelled/ended summaries omit the QR. QR alt text reuses #186; the reference/private link remain the image-blocking fallback and the email uses one brief arrival instruction; HTML content is escaped by React. Non-access notices link to the ordinary event page for recovery, never put credentials in a URL query or public image. |
| Provider data / manual follow-up | Resend receives only stored email, localized operational content, event details, opaque reservation reference, actual deposit amount/currency and needed private link/QR. No guest name, payment/provider IDs, management secret, matching data or marketing subscription. | Existing disabled-by-default tracking-verified flags, nonproduction exact recipient allowlist and bounce/complaint suppression remain. Provider acceptance is not inbox receipt; verified refund processing is not bank credit. Blocked/refused/late-failed refunds remain visible in existing founder monitoring for manual resolution/contact, without automatic guest failure email. |

Coverage: `test:launch-guest` includes actual lifecycle SQL/runtime/crypto checks;
`test:launch-concurrency -- --mail-only` targets four separate-session races and
is also included in the existing hosted PostgreSQL gate. `test:launch-http`
exercises the compiled worker/templates against isolated SQL and a fake provider,
including response loss, identical payload replay, EN/FR/ES messages, decoded QR
attachments, cancellation retention, organizer notices, correction and refund
success/failure. Cancellation eligibility revisions ignore routine refund-processing progression;
late-retention mail is suppressed if a subsequent exception changes eligibility.
Real provider/mailbox and deployed preview validation remain separate gates;
shared schema verification is complete as described above. Email-client retention is outside server cleanup.

Local evidence: eleven lifecycle and nine original guest SQL/access groups pass,
as do existing launch reservation/cancellation, Stripe, QR, operations and arrival
regressions, production build/TypeScript, lint and compiled HTTP/provider checks.
Four new separate-session mail races pass independently of the earlier 38-case
concurrency run. Synthetic 320/640 px renders of all four mail types in EN/FR/ES
have no horizontal overflow; representative captures were inspected locally.
Shared migration/grant/type/advisor verification was subsequently completed with
founder approval. No full hosted gate, published application or real mailbox/client
receipt is claimed.

### Participant cancellation and manual waitlist (#192, 2026-10-16)

Migration `20261016000001_launch_participant_cancellation.sql` was applied with
founder approval as remote version `20261016142843`. Generated remote RPC types
were reconciled, grants and nonfounder refusals verified, and security advisors
checked. All nine existing reservations remain unchanged. Preview inspection
and hosted delivery validation remain separate gates.

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Cancellation HTTP | POST `/api/launch/cancellation`, no query parameters, streamed JSON limit 1,024 bytes; exact object `{action,accept_retained}`. Action is the literal string preview/confirm; required boolean acceptance, false for preview. No nulls, coercion, extra keys, browser timestamp, amount, ID or email authorization. | Same-origin JSON/media and existing HMAC rate checks; current encrypted bearer capability supplies ID/management secret. Preview and confirmation share the credential/address bucket; invalid or absent capabilities use the shared public bucket. No GET effects. 400 invalid, 413 oversize, 429 origin/rate, 401 access, 409 unavailable, 503 uncertain. Private no-store/no-referrer responses. UI requires readback after uncertainty. |
| Cancellation RPC | Required UUID ID, exact untrimmed 64-lowercase-hex management secret with existing current-credential authorization (valid until 24 hours after the night closes, #476); required non-null confirm/accept-retained booleans, acceptance false for preview. Service role only. | Lock night/settings/reservation, then sample server wall time. Confirmed/paid only, before end, no recorded arrival. At or before start minus 48 elapsed hours is refundable. Late confirmation without explicit acceptance returns confirmation_required with no effects unless an existing refund obligation already protects the deposit. Existing refunds are preserved and described explicitly. One instant controls acceptance, recorded cancellation and refund eligibility. Cancellation revokes arrival and atomically queues one existing refund obligation if eligible. Already-cancelled commands are harmless reads; no new financial operation. |
| Cancellation response | Required nested reservation using the existing runtime guard, including required cancellation_refundable exactly boolean or null (no string/number coercion); finite ISO server instant, valid IANA timezone, exact boolean refundable/can_cancel/confirmation_required. Response reservation ID must match the mounted page. No new browser-storage value. | UI uses authoritative preview, displays actual venue-local deadline and amount/currency, explains retention and QR/capacity effects, and requires explicit confirmation. When the deposit would be retained, confirmation stays disabled until a separate checkbox naming the amount is ticked (#401); the form sends `accept_retained: true` only from that checkbox, never from a second tap, and clears it whenever the preview is replaced or closed. A stale free-refund confirmation returns to that unticked checkbox with retained-deposit wording. Clear QR on cancellation or uncertain confirmation; after an authoritative response keeps the booking confirmed/paid, automatically reread status and fetch the authorized QR, fencing older requests. Retained-deposit copy requires paid, explicitly nonrefundable cancellation and no refund obligation; absence of a refund alone is insufficient. Preserve authenticated access for historical state/refund status. |
| Reservation status response (guest page, #630) | `POST /api/launch/checkout` `{action:"status"}` returns `private.launch_projection`. `parseReservation` (`lib/booking.ts`) requires `arrival` exactly `null`, `"verified"` or `"no_show"` and `verified_at` `null` or a finite ISO instant, with `verified_at` present exactly when `arrival` is `"verified"` (the `private.launch_arrivals` CHECK); no coercion, a missing key is refused. | A refused payload is shown as the existing unavailable state, never as a headline. `reservationHeadline` derives the page headline from the server reservation, payment, arrival and evening status only, never from the Stripe return URL or browser storage: a paid reservation with a verified arrival reads "arrived", a paid one whose evening has ended without an arrival reads "ended". Tests: `scripts/test-launch-arrivals.mjs` (real projection, refusals), `tests/reservations/booking.spec.ts`. |
| Undelivered reservation emails (#489) | `admin_launch_mail_problems()` takes no input. Output: `{total, items}`: exact count, then at most the 50 oldest as `{id uuid, kind, state failed/unknown, attempts int, first_name, venue_name, timezone, starts_at}`; no email address. `admin_resend_launch_mail(p_id)`: required UUID, no normalization. Fake Resend statuses in tests: 401/403/429/5xx/409 retry, other 4xx stop. | Founder-only (`private.is_admin()`, `42501` otherwise), `EXECUTE` to `authenticated` only. Lists only `failed`/`unknown` mails still eligible under `private.launch_mail_eligible`. Resend refuses (`mail not resendable`) unless the row is `unknown` and eligible; null id refuses `invalid mail`. Requeues the same row (same idempotency key and frozen body). The admin shell validates every row at runtime and keeps the last good list on a failed or malformed read; a refused resend shows "This email could not be resent. Refresh and try again." Tests: `scripts/test-launch-mail.mjs`, `scripts/test-launch-http.mjs`, `tests/admin/mail-alert.spec.ts`. |
| Reservation reminders (#558) | No new input. `private.queue_launch_reminders(p_now timestamptz default now)` is called only by `pg_cron`; `EXECUTE` revoked from every API role. It adds two outbox kinds, `reminder_two_days` and `reminder_morning`, to the existing claim/context contract above; the reminder time is computed in SQL from the night's start and the venue's IANA timezone (10:00 local). | Database decides eligibility at queueing and again at every claim, render and send (`private.launch_reminder_due`): confirmed and paid, no refund, no arrival record, arrival not revoked, night neither cancelled nor ended, confirmed at or before the reminder time, inside the send window. One reminder of each kind per reservation (`private.launch_mail_events`). A frozen reminder whose context changed is suppressed. The admin mail alert validates the two kinds at runtime. Tests: `scripts/test-launch-reminders.mjs`, `scripts/test-reminder-email.mts`. |
| Next-day survey (#559) | `POST /api/launch/survey`, JSON ≤ 1024 bytes, no query string, same-origin JSON only, per-address `survey` rate bucket. `action` is `read` or `submit`. `link`: UUID (the email's mail id); `token`: 64 lowercase hex; both come from the URL fragment `/survey#<link>.<token>` (`parseSurveyFragment`). `submit` adds `answers` with only the keys `matched` (`yes`/`no`), `talked` (`yes`/`no`), `at_ease` (`yes`/`somewhat`/`no`), `heard` (`friend`/`instagram`/`venue`/`street`/`other`), each optional or null, and `next_night` boolean; at least one answer unless `next_night` (`parseSurveyInput`). With `next_night`, `Authorization: Bearer` must be the browser's own Supabase session (user id verified by Auth, never read from the body). Founder RPCs `admin_set_launch_survey(p_night uuid, p_enabled boolean)` and `admin_launch_survey(p_night uuid)`. | The route refuses malformed input with 400 before any effect and a missing or invalid session with 401. `submit_launch_survey` (service_role only) refuses the same values again (`invalid survey answer`), checks the token hash, expiry (14 days) and one answer per link, and returns `invalid`/`expired`/`answered`/`recorded`; the page shows each state. Answers only increase per-night counters (`private.launch_survey_totals`): no answer row or time. The opt-in calls `subscribe_to_marketing_email` with source `next_day_survey` and consent `next-day-survey-v1`, widened in its checks and the table constraints. Founder RPCs require `private.is_admin()` and a configured night. The worker binds the token (`bind_launch_survey_mail`, service_role only, claimed survey mail only). Tests: `scripts/test-launch-survey.mjs`, `scripts/test-launch-survey-email.mts`, `tests/reservations/survey.spec.ts`, `tests/admin/night-page.spec.ts`. |
| Founder waitlist read | Existing founder-only `admin_launch_list`: selected-night UUID, kind waitlist, nonnegative bigint cursor (initial 0), maximum 100 rows ordered by monotonic ID. Runtime UI validates positive safe-integer IDs in strictly increasing order, valid email, locale en/fr/es, state waiting/contacted/closed and finite signup timestamp. | Reject malformed pages; loading/error/empty/pagination states. No client/private-table grants or public access. Email draft and copied ordinary event URL contain no guest capability; no automatic send, subscription, allocation or promotion. |
| Founder follow-up command | `admin_follow_up_launch_waitlist`: required selected-night UUID, integer entry ID 1–9,007,199,254,740,991, required exact expected/target state waiting/contacted/closed, no normalization. | Founder-only authenticated RPC and night lock; row must belong to selected night. Current state must match inspected state, unless target is already current. Existing audited transition records actor/time/target. Concurrent stale changes refuse; uncertain responses disable mutation until successful refresh. Original signup ID/order is never rewritten. |

Coverage extends the existing reservation SQL gate, isolated Next HTTP harness,
PostgreSQL concurrency gate and participant/founder Playwright suites. Shared
migration application, provider execution and Vercel UI inspection remain separate.

### Reservation link channel (#561, 2026-11-25)

Attribution only: which posted reservation link the guest opened. It never
decides whether a booking is accepted. Coverage: isolated PostgreSQL
(`scripts/test-launch-channel.mjs`), mocked-browser Playwright
(`tests/reservations/booking.spec.ts`, `tests/admin/night-page.spec.ts`) and an
opt-in real journey with a built server and Stripe test mode
(`scripts/test-launch-channel-journey.mjs`). No cookie, no third-party request.

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| `/events/<night>?via=<channel>` | Optional URL parameter, read once on the server. Kept only when it is a single string exactly equal to `street`, `instagram`, `venue_flyer`, `venue_story`, `friends`, `luma`, `creator` or `groups` (#627) (no trimming, casing or prefix match). Missing, repeated (`string[]`), empty, other casing, padded or any other value is absent. The closed set bounds the length. | `bookingChannel` in `lib/launch-contract.ts`. No feedback: the page and the booking are identical with or without a channel. |
| `booking.channel` (`POST /api/launch/checkout`, `create`) | Optional; `channel` joins the closed key list. A known value is kept; any other value, type or `null` is dropped by `bookingInput`, never refused (attribution must not cost a booking). The 4,096-byte body cap is unchanged. | Server parser; the route then calls the service-only RPC below. |
| Browser storage | The stored `booking` keeps `channel` when known, so a resume after the Stripe redirect replays it. A stored unknown value is dropped by the same parser on read. The refusal path back to the event page carries `?via=` again. | `readBooking` re-validates with `bookingInput`. |
| `record_launch_reservation_channel(p_id,p_secret,p_channel)` | `service_role` only. Requires the attempt's management secret (`private.launch_authorize`). Unknown or null channel returns `false` with no write. Written once: the first known channel wins, a replay never changes it. A failure is ignored by the route and retried by the next resume. | `42501` for a wrong secret or reservation. No API role reads or writes the table. |
| `private.launch_reservation_channels.channel` | `not null` text, CHECK on the same eight values (widened by #627 without touching existing rows); one row per reservation (primary key), cascades with it. | Durable constraint for direct writes. Absent from every guest and per-reservation founder projection. |
| `admin_launch_channel_counts(p_night)` | Founder only (`private.is_admin()`), existing night UUID. Output: non-negative integers `street`, `instagram`, `venue_flyer`, `venue_story`, `friends`, `luma`, `creator`, `groups` (#627), `unspecified` over confirmed reservations of the night; holds, cancelled and expired reservations are excluded. | `not authorized` / `unknown night`. The night page shows "Confirmed bookings by link"; a failed read omits the block and keeps the rest of the overview. |

### Reservation gender erasure (#388, 2026-11-25)

No new input: the scheduled job takes no argument and no API role may run it.
Isolated PostgreSQL coverage (`scripts/test-launch-gender-erasure.mjs`); pg_cron
itself runs only on the hosted projects.

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| `private.erase_launch_reservation_gender()` | No argument. Sets `private.launch_reservations.gender` to null where it is not null and `least(closes_at, terminal_at)` of the night is at least 30 days (`interval '30 days'`) before `clock_timestamp()`. Returns the number of answers erased. No other column or table is written. | `SECURITY DEFINER`, empty `search_path`, execution revoked from `public`, `anon`, `authenticated` and `service_role`. Run hourly at minute 23 by the pg_cron job `amourette-launch-gender-erasure`; a run with nothing due writes no row. Idempotent. |
| `admin_launch_overview.gender_counts` after erasure | Unchanged shape. Erased answers count as `unspecified`, like reservations made before #354. | The night page shows them under `Not recorded`. A replay of `create_launch_reservation` with the original answer after erasure raises `reservation identifier reused`; registration has closed 30 days earlier, so no live client sends one. |

### Reservation gender (#354, 2026-11-16)

Isolated PostgreSQL and mocked-browser coverage only; the Vercel preview and a
phone were not inspected. Apply `20261116000001_launch_reservation_gender.sql`
before deploying this code: the checkout route always sends `p_gender`, while the
previously deployed 12-argument call still resolves against the new signature.
The reservation privacy section names the field, its purpose and a 30-day
erasure after the evening; #388 implements it (section below).

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Reservation form: gender | Required single choice, exactly `woman`, `man` or `nonbinary` (the `lib/profile.ts` vocabulary of the in-venue profile). No free text, trimming, casing or default; initially unset. | Radio group with the localized onboarding labels. A missing answer shows `needGender` under the group and is named in the submit summary (#606), before credentials, storage or any request; the draft is preserved. |
| `booking.gender` (`POST /api/launch/checkout`, `create`) | Required string with the same three exact values; `gender` joins the closed key list. Missing, null, empty, other casing, padded, array or unknown values are invalid. | `bookingInput` rejects with 400 `invalid_booking` before any RPC. The saved attempt replays the same immutable value. |
| Browser storage | Unchanged envelope. A stored `booking` that no longer satisfies the parser (for example one saved before this field) is dropped while the validated `{id,access,expires}` is kept. | The reservation page then uses `resume` instead of replaying creation; the server credential check still authorizes every read. |
| `prepare_launch_checkout` / `create_launch_reservation` | New trailing optional `p_gender text default null`: null or exactly one of the three values. Null exists only for rows created before the migration and for the previously deployed twelve-argument facade during rollout. | Other values raise `invalid reservation input` (22023) before the night lock or any write. Replay with a different answer, including null against a stored answer, raises `reservation identifier reused`. Recreated functions keep service-only execution. |
| `private.launch_reservations.gender` | Nullable text with a CHECK on the three values. | Durable constraint for direct writes. The value is absent from `private.launch_projection`, so guest reads, reservation search and the founder reservation detail never return it. |
| `admin_launch_overview.gender_counts` | Output only: non-negative integers `woman`, `man`, `nonbinary`, `unspecified` (no answer) over confirmed reservations of the night. Payment holds, cancelled and expired reservations are excluded. | Founder authorization first, unchanged. The UI omits the block when the key is absent (database without the migration) and shows `Not recorded` only when it is above zero. No quota or admission rule reads these totals. |

### Individual guest booking and access (#184, 2026-10-13)

Application is published in draft PR #317; `20261013000004_launch_guest_booking.sql` was applied
with founder approval to shared Supabase as `20261013200348` on October 13.
MCP-generated types were reconciled for #184, including venue-return address
fields, while preserving SQL-nullable refinements and unrelated branch types. Existing #182,
#185 and #186 rules continue to apply unless the additions below say otherwise.

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Public and private page URLs | `/events/[nightId]`, `/reservations/[id]`: required UUID string in existing case-insensitive hexadecimal syntax, normalized to lowercase, no trimming/coercion. IDs select a page only. `/reservations/access` (#631): after a successful email-link exchange it replaces its address with `/reservations/<id>` (the exchange response's UUID) and shows the reservation in place; the same page restored at an address whose second segment is a UUID (back navigation) shows that reservation, any other segment keeps the link page. Like `/reservations/[id]`, the segment selects a page only. `/reservation-terms`: optional `lang` exactly en/fr/es, fallback en; optional `version` exactly `launch-v1`, unknown versions 404. | Server page rejects malformed IDs. `/events/[nightId]` reads the evening's public booking payload on its server with the normalized ID (`launch_booking_event`, same payload as `GET /api/launch/checkout?night=`); an unknown evening or a failed read renders the browser's loading, error and retry states. No guest details in server-rendered pages. Reservation API additionally requires the current encrypted capability and database management authorization. No account or matching profile prerequisite. |
| Event projection | `GET /api/launch/checkout?night=<uuid>` retains the exact single-parameter contract. Service-only `launch_booking_event` adds server `now`, venue name/city/address and timezone to existing pricing, cutoff, policy and availability. No browser-supplied financial values. Unknown event returns 404. The browser contract carries no venue identifier (#472): `parseBookingEvent` neither requires nor exposes `venue_id`, so the projection can drop it. | Runtime response guards check the night ID, finite timestamps, timezone, enum/boolean states, positive integer minor amount (1–99,999,999), EUR/USD and integer availability 0–100,000. Form refuses unsupported policy versions. All availability and consent rules are rechecked under database locks. |
| Reservation form | Required first name 1–30 trimmed Unicode code points and existing 16 KiB raw text bound; required email using existing trim/ASCII lowercase/syntax/254-byte total/64-byte local-part contract, preserving dots and plus suffixes. Required locale en/fr/es, event UUID, accepted policy version; explicit boolean `late_ack`. No native `maxLength`. | Existing 4 KiB bounded Checkout JSON and strict booking parser remain authoritative. Conditions checkbox required; late acknowledgement required when the 30-minute payment hold can end after the exact 48-hour deadline, so from 30 minutes before it (#477); the server compares the hold deadline. Server stores accepted version/time. Errors preserve draft inputs; a submitted attempt always reuses its immutable saved input. #606: before any request the page checks the same rules (`isValidText(name, 30)`, `isValidEmail`, gender set, conditions and, when shown, late acknowledgement ticked), flags each failing field with its own message and `aria-invalid`, and names them all in one summary above the button; the server parser stays authoritative. Marketing/matching consent is not collected. |
| Browser storage | `sessionStorage` entries `amourette-reservation:<uuid>` contain `{id,access,expires,booking?,paid?}`. Raw read cap 8,192 characters; capability exact `v1.` plus 100–1,500 base64url characters; expiry required integer epoch milliseconds, future and no more than 365 days ahead (#476: the server decides how long access lasts). Optional booking revalidated with the existing parser. Optional `paid` is absent or exactly `true` (#476): written only after a server read returned the reservation confirmed and paid, it only hides "Continue payment" after a later access refusal and authorizes nothing. Language preference key `amourette-booking-language` accepts only en/fr/es. | Access is stored and read back before allocation. Storage refusal stops creation with an explicit error. Invalid/expired records are ignored/removed. Browser expiry is advisory; the encrypted capability's 365-day age bound and current database credentials still authorize every read. Original inputs survive uncertain responses. Secrets never enter query strings, analytics or logs. |
| Stripe return | Provider-generated `reservation` query UUID selects the private screen. Unknown/missing IDs go to recovery. Other parameters are not payment evidence. | Nonmutating 303 to the configured exact origin; no access is granted. Both Checkout success and cancellation return here. Status reads use bounded backoff and require retained access. QR clears on unavailable/refused responses. |
| Waitlist HTTP | `POST /api/launch/waitlist`: exact `{night,email,locale}`, required UUID/email/en-fr-es; streamed JSON limit 2,048 bytes. No query parameters, nulls, arrays, extra keys, price or marketing flag. | Same-origin/media/rate checks. Existing service-only `join_launch_waitlist` permits only open/full events, normalizes/deduplicates email/night and preserves ordering. No payment/hold/subscription. 400/413 invalid, 429 rate/origin, 409 availability changed, 503 dependency failure; UI refreshes availability. |
| Recovery request | `POST /api/launch/access`: exact `{action:"request",night,email}`, required UUID and normalized email, 2,048-byte JSON cap, no query parameters. | Generic 202 `{accepted:true}` for known/unknown email; no booking ID/URL/secret returned. Latest active booking is preferred, otherwise latest paid history. Database night lock, two-minute cooldown and maximum ten recovery requests per reservation/day. Since #371 (SEC-008), under a per-address lock: an unpaid hold gets one recovery mail at most and none if the address received one in the last 24 hours; one address receives at most ten per 24 hours across reservations; all addresses together at most 200 per 24 hours, which raises the founders' mail alert. Every refusal answers like an unknown address. A request queues mail and never rotates current access. `scripts/test-launch-recovery-limits.mjs`. |
| Email proof exchange | Exact `{action:"exchange",id,token}` on the same bounded endpoint. ID is the mail UUID; token is exactly 64 lowercase hex characters (32 random bytes), without normalization. Link fragment is `<id>.<token>`; removed from URL before any exchange. No effects on GET or link preview. #405: the page script issues the POST by itself once the document is visible, after the session-storage probe; a client that only fetches the page, or prerenders it hidden, exchanges nothing. The button remains as the fallback when storage or the request fails. | Purpose-separated encrypted proof at rest plus SHA-256 digest. Initial access link valid seven days, recovery proof one day from binding. Service-only inspection/exchange check expiry, stored recipient, credential digest and credential-expiry snapshot; night/mail locks serialize rotation. Management secret and delivery envelope change atomically, arrival digest is preserved. Repeating one proof returns the same renewed credential; a different later renewal/correction invalidates it. Invalid proof yields 401 `invalid_access`, failure 503. #405: 401 `superseded_access` replaces the generic refusal only when the identifier and the token both match an unexpired proof whose credential snapshot is stale, and the most recent link issued for that reservation to the same, still current, address is another one, was delivered (state `sent`, or already exchanged) and is usable now. Unknown identifier, wrong token, expired proof, corrected recipient, or a most recent link that is dead or undelivered keep `invalid_access` with an identical status and body; the extra lookup runs only after the token matched. The page then shows `accessSuperseded` alone, without the retry button or the recovery note. |
| Rate limits | 30 requests/ten minutes per HMAC bucket. Valid encrypted access capabilities scope checkout resume/status, cancellation preview/confirm and arrival QR to `launch-manage:<credential.id>:<address>`. Reads and mutations share that credential/address budget. The event read sent by a reservation page with a valid capability uses that same credential budget. Checkout creation stays public because an active-email collision does not consume the capability; #365 additionally caps it at three unpaid holds per address source and night. #400: public traffic has one address budget per purpose instead of one shared `launch-http` budget: `launch-availability` (event read without a valid capability), `launch-create` (credential issuance and checkout creation together), `launch-recovery` (recovery email request), `launch-exchange` (email proof exchange), `launch-waitlist`, and `launch-manage` without a credential id for missing/invalid capabilities on credential routes. Origin, sec-fetch-site and JSON content-type checks run before the budget is spent; database authorization remains independent. | No raw IP persistence. Status polling is finite, backs off and is not restarted by a manual refresh; the reservation page reads event details once per mount, ignores refresh taps while one is in progress, and on a rate response asks the guest to wait while keeping an already loaded arrival QR and hiding payment resumption once the last known payment window has closed. This does not provide person-level uniqueness or distributed-abuse immunity. |
| Access mail service RPCs | Origin max 255 characters, exact configured HTTP(S) origin supplied only by server. Optional recipient allowlist null for production or 1–10 valid normalized emails. Required job/claim UUIDs. Bound proof envelope `v1.` base64url, 103–2,003 characters; renewed delivery envelope 103–1,503. Delivery state exactly sent/failed/unknown/suppressed; sent requires provider ID 1–255 alphanumeric/underscore/hyphen. | Private RLS table with no client/service direct grants; service-only commands. Claims lease for 60 seconds, stable job ID as provider idempotency key, same encrypted proof on retries. Stale claims cannot complete. Retryable/uncertain attempts stop before 23 hours; no recreation after provider replay retention. Suppression/recipient/credential snapshots rechecked. Scheduled database retention abandons queued work after seven days and deletes terminal mail 30 days after completion, preserving unexpired proofs. |
| Mail configuration and worker | Existing authenticated `/api/launch/process` keeps exact `{limit}` integer 1–10. New `LAUNCH_EMAIL_ENABLED=true`, `LAUNCH_EMAIL_TRACKING_DISABLED=true`, Resend key required; outside production a valid comma-separated allowlist of 1–10 addresses is mandatory. | Disabled by default. Operational mail is independent of marketing subscriptions. Existing Resend sender/reply-to and suppression foundation reused. Email work and financial work have separate concurrent budgets/failure handling. Provider acceptance is recorded as sent, not inbox delivery. No public endpoint chooses a recipient or sender. Domain open/click tracking must be verified disabled before activation. |
| Venue street address | Nullable `venues.address`; non-null requires 1–300 trimmed Unicode code points, same 16 KiB raw bound, no Unicode/case normalization. Admin empty field maps to null. Required venue UUID. | Founder-only `admin_set_venue_address`, database CHECK plus runtime validation; no direct new grants. The private `launch_venue_location_frozen` helper freezes address and city/timezone changes while registration has opened for a noncancelled/nonterminal booked evening that has not ended. Unchanged values and name-only updates remain allowed; cancellation or end lifts the freeze. Rejected drafts preserved. Public event data exposes only the configured address, name and city. |

Coverage: `test:launch-guest` executes actual migration/access code in isolated
PostgreSQL; the existing HTTP harness exercises Next handlers, proof exchange,
waitlist and a fake Resend endpoint with response loss. Playwright covers the
participant screens with controlled API responses. The existing separate-session
PostgreSQL concurrency gate gains recovery request/exchange races. No shared
migration, real Resend delivery, live payment, Vercel/device inspection or hosted
full-suite evidence is implied by these local tests. Financial/waitlist record
retention beyond the operational email records remains part of launch privacy
reconciliation; no new statutory period is invented here.

Local evidence on October 13: production build (including TypeScript), lint,
eight guest SQL/access groups, isolated compiled HTTP/provider tests and all
18 targeted Chromium mobile/desktop booking checks passed. Browser coverage
includes retrying a refused waitlist submission without reloading. EN/FR/ES
320 px form/summary captures and the confirmed QR state were inspected locally.
Existing reservation, Stripe, operations, QR and marketing-email focused checks
also passed during implementation. Separate-session PostgreSQL races have been
added but not executed locally; they remain part of the hosted gate. This is
local evidence, not a completed full-suite or Vercel UI validation.

Review follow-up: public event metadata loads independently of the authorized
arrival QR. A metadata failure clears only metadata and displays its unavailable
message; status/QR refusals still clear the QR. The QR endpoint alone enforces
event validity. HTTP 409 `booking_refused` (policy/late acknowledgement) and
`reservation_unavailable` (closed/full/another active email reservation) are
definitive pre-allocation refusals for the submitted attempt. Creation/resume UI
may discard that draft and reopen the event form for fresh consent. An existing
ID mismatch now returns HTTP 409 `reservation_conflict`, which preserves the
saved capability and immutable inputs, as do 401/429/503 and transport failures.
No new URL, storage field, database argument or rate-limit allowance is added.

Review-fix evidence: production build/type checking, focused ESLint, nine guest
SQL/access groups and 16 targeted Chromium mobile/desktop checks passed. The
browser regressions cover public event-read 429 with initial/repeated QR access,
private QR refusal, late-term draft correction, and unchanged attempt retention
after uncertain responses or an existing-ID conflict. The full hosted suite and
Vercel inspection remain pending; no shared migration or publication occurred.

Subsequent authorized migration evidence (October 13, `20261013200348`): shared
schema installed; private-table RLS and all eight RPC grants checked; authenticated
non-founder address edit refused in a rolled-back transaction; all five public
event projections contain the expected fields. Eight existing reservations and
an empty email queue confirm no historical backfill. Daily retention is enabled
at 03:17 UTC. Advisors show no errors; expected private-table/no-policy and
founder-RPC SECURITY DEFINER findings are explained in `docs/decisions.md`.
Application publication, real mailbox delivery and hosted/UI gates remain pending.

Subsequent preview evidence: draft PR #317 publishes application commit `b48ab74`
at the protected branch alias linked in the roadmap. All 26 controlled-response
Chromium mobile/desktop booking tests pass on Vercel; form/pending captures in
EN/FR/ES at 320 px and confirmed QR at mobile/desktop were inspected. This covers
deployed UI interactions, not live Stripe/email integration. The real conditions
page responds 200; the real booking API responds 503 because this branch lacks
`LAUNCH_SECRET_KEY` and the sandbox Stripe key. Existing branch-restricted secrets
are not returned by Vercel env pull; no replacement key was generated or shared
secret scope broadened. The branch origin is configured; operational email stays
disabled. [Draft CI](https://github.com/getamourette/amourette-webapp/actions/runs/38464901127)
passed with `full false` evidence (lint/logic/build, browser deferred). Full hosted
browser coverage, real integration and device inspection remain pending.

October 16 follow-up supersedes the missing-key blocker: the original encryption
and worker keys were recovered from the #185 worktree documented in the launch
policy, and the local Stripe test key matched that source. Only this branch's
Preview environment was configured; no key was rotated or widened in scope.
Deployment `dpl_HjhDyx5x5pkhe54fPR1P8ddcR8G9` serves the unchanged application.
Real browser/API checks on a dedicated `is_test_venue` fixture passed allocation,
resumption of the same attempt, EUR 10 hosted sandbox card payment, payment
return, confirmed QR display/reload, and repeated full-event waitlist signup.
Remote counts establish one booking, one waitlist entry and zero marketing rows
created during the test. Mobile 390 px form/waitlist/confirmed captures were
inspected. These focused checks do not replace hosted full browser coverage or
physical-device inspection. Real unauthenticated status/QR requests returned 401;
a fresh browser displayed neither the participant details nor a QR. Real email
delivery still awaits sender-domain
tracking verification; the supplied Resend key is restricted to sending, so it
cannot read domain settings. No application input contract changed in this step.

At the founder's subsequent request, a single plain-text receipt test was sent
directly through Resend to the explicitly authorized address. Resend accepted
the message, and Marwane confirmed inbox receipt on October 16. This
message contains no private link or booking credentials and does not exercise
the reservation outbox, template or recovery flow. Operational delivery remains
disabled pending sender tracking verification; no tracking flag was asserted.

Marwane then explicitly requested the actual reservation email without waiting
for the domain-settings check. A one-off send claimed only the owned QA
confirmation for the authorized recipient, bound and inspected the production
proof, rendered the existing English template, used `launch-access/<mail-id>`
idempotency, and recorded Resend acceptance through `finish_launch_access_mail`.
The proof resolved to the expected confirmed reservation before sending; no
exchange was performed on the recipient's behalf. Actual mailbox receipt and
phone link/QR inspection remain pending. Automated sending and configuration
flags remain unchanged; sender tracking is unverified, not asserted disabled.

The founder received the actual email, but its first opening passed through
Vercel login and reached the access page without its fragment proof. The database
still shows an unexchanged, unexpired proof. Opening the original link directly
in Chromium with preview protection already satisfied displays the access button
and performs no exchange. A synthetic link in a fresh unprotected browser
redirects to Vercel login instead. The founder confirmed that login preceded the
missing-access screen. Retry the original email link after completing login in
the same browser; the resulting phone exchange/QR remains unverified. This is a
preview-protection handoff, not evidence of database expiry or Resend rewriting.

Marwane subsequently confirmed that reopening the original email after Vercel
login displayed the reservation and QR on his phone. Remote verification shows
the proof exchanged, mail sent and reservation confirmed/paid. This completes
the recipient-side check of the one-off real email/access/QR journey. It does not
validate the disabled automatic email worker, domain tracking settings or the
separate lost-link recovery request end to end. Full hosted browser coverage
remains pending.

Final preparation after merging main `fd36970`: guest and staff migrations are
loaded together in their application order; nine guest and ten staff-arrival
SQL/access groups, TypeScript and focused lint pass. The guest migration is
renumbered locally to `20261013000004` without SQL changes or remote reapplication.
The terms footer omits the internal policy label; URL validation and stored policy
acceptance are unchanged. Full hosted coverage against the new base and final
preview inspection remain pending.

Final delivery evidence on October 16: full run `38886822305` on `0d793e7`
against base `fd36970` passed non-browser validation and 206 browser cases, but
failed three privacy-policy cases that still expected the October 6 date and
eleven sections. The existing reservation disclosure intentionally changes the
date to October 13 and adds a twelfth section. Update those explicit expectations
and check the localized reservation heading, Stripe/Resend disclosures and
reservation contents link. All three corrected cases pass on the protected
Vercel preview with JavaScript disabled at 320 px; no fixtures were created.
This focused pass does not replace the failed full gate. PR #317 remains draft.

The final terms preview was also inspected in EN/FR/ES at 320 px: the internal
policy label is absent, language links remain, there is no horizontal overflow,
and an unsupported policy version still returns 404. Application input contracts
and accepted-policy storage are unchanged by these test-only corrections.

Marwane declined a full rerun after these focused checks and requested publishing
the correction. Preserve the failed full-run result and separate focused pass;
do not describe them as a fresh successful 209-case run. Keep draft/In progress
to avoid automatic full browser execution on Ready promotion. No merge exception
or CI-protection change is authorized.

Marwane subsequently explicitly authorized squash merge of PR #317 with this
validation exception. The latest non-browser gate `38890128485` passed on
`23af092` against unchanged main `fd36970`. The three-case focused pass supplements
the 206-case hosted pass; it is not represented as one successful full run.
Cancel automatic Ready-event validation before browser execution, retaining the
cancelled result and waiver in PR evidence. No input contract or CI protection
changes are part of this exception.

### Founder arrival scanning and correction (#191, 2026-10-13)

Migration `20261013000003_launch_staff_arrivals.sql` was applied with Marwane's
approval as remote version `20261013195428`. V1 uses the existing founder allowlist;
no external staff role or participant access is introduced. Database signatures
were reconciled with MCP-generated types, retaining SQL-nullable defaults.

| Input / boundary | Runtime contract | Enforcement and feedback |
| --- | --- | --- |
| Camera frames / decoded QR | User-initiated rear-facing camera preference, audio disabled. Frames stay in memory; each 250 ms tick decodes, in turn, the whole frame scaled to at most 800 pixels on either edge or its centred square at full resolution (capped at 1080 pixels), with bundled jsQR (#484, `lib/arrival-frame.ts`). Decoded value must be a string of exactly 64 lowercase hex characters; no trimming, URL parsing or coercion. | Browser rejects other QR formats before lookup. Camera tracks stop after decoding, on closing/unmount and when the page is hidden, including permission requests resolving after disposal. No frame, code or credential is persisted to browser storage, URLs or logs. Camera refusal offers manual lookup. A scan never confirms attendance. |
| `admin_inspect_launch_arrival` | Required night UUID; exactly one of reservation UUID or raw QR secret, with the other absent/null. Secret uses the existing exact 64-hex contract. | Founder authorization first, explicit night binding. Unknown/wrong-night/invalid credentials refuse. Read-only identification can return a cancelled, revoked, unpaid or ended record with its reason; this does not authorize confirmation or change #186's strict lookup. UI displays minimum booking identity, original verification, refund state and correction history. No guest credentials/provider objects are returned. A scanned code refused for the selected night (status 400, code `P0001`, exact message `arrival credential unavailable`) is looked up, read-only, with this same RPC on at most 12 other nights of the same venue, nearest in time first. The night list is two `venue_nights` reads of `id,waiting_opens_at`, filtered by the venue UUID and excluding the selected night: up to 12 rows before and up to 12 rows from the selected night's entry time. Each night list must be an array of at most 12 UUID and instant pairs, otherwise the read counts as failed. Each response passes the same runtime check bound to the queried night. The first night that knows the code answers at once. A match shows only the reason and that night's entry time (#403): no identity, no record, no confirmation action. "No reservation for this night matches" is shown only when every lookup answered with that refusal. A request with no answer (status 0: offline, timeout) shows the connection message; any other failure (expired session, server error, malformed response) shows a separate "could not be checked" message. A result is dropped when the scanner was closed or another scan started meanwhile. |
| Manual lookup | Existing `admin_search_launch_reservations`: night UUID, boundary-trimmed optional query of 0–254 Unicode code points, raw <=16,384 UTF-8 bytes, case- and accent-insensitive match (`private.search_fold`: NFD, combining marks U+0300–U+036F removed, lower case; whitespace runs collapsed), where every query word must appear in the email, first name or reference, or the whole first name must equal one query word (#484); `%` and `_` stay literal; filter `all`, optional UUID cursor, pages of 100. | Server filters before pagination. The field is labelled "First name, email or reference" and disables autocorrect, autocapitalize and spellcheck. UI differentiates identical first names by email and full reservation reference. Search/lookup failures clear unavailable results and show retry feedback; no typed email grants guest access. |
| `admin_confirm_launch_arrival` | Required reservation/night UUIDs, expected revision int4 >=0 and exact method `qr`/`manual`. QR requires the same exact scanned secret. Manual forbids the secret and requires a boundary-trimmed note of 1–500 Unicode code points (raw <=16,384 bytes); optional QR note follows #186. | Founder gate and night/reservation locks precede effects. A stale revision with no current verification refuses; an existing verification follows the original idempotent #186 command. That command rechecks paid/confirmed state, credential, event cancellation/terminal state and scheduled `[start,end)` interval under lock. No Stripe wait. Lost or refused responses trigger a server reread; unavailable rereads block further actions on that record until explicit refresh succeeds. No offline writes. |
| `admin_correct_launch_arrival` | Required reservation/night UUIDs, expected revision int4 >=0, non-null boolean target `p_verified`, and required note with the same 1–500 code-point/raw-byte bounds. IDs, revisions and commands are not trimmed or coerced by UI. | Founder gate; exact night and current revision checked under lock. Reject unpaid/before-start records, already-satisfied targets and stale corrections without effects. Adding missed attendance requires a confirmed reservation and an event not cancelled/postponed, but permits ended nights and replaces `no_show`. Removing a mistaken verification requires an existing verified record; before scheduled end it removes the current attendance row, after end it records `no_show`. Full prior evidence, note, actor, time and prior revision are preserved in the audit. Existing queued/pending/failed/review-needed/succeeded refunds remain untouched. Adding verified attendance uses the existing unique refund obligation. UI requires an explicit checkbox plus submit. Rejected drafts are retained; a newer state must be reviewed before resubmission. |
| Attendance revision and responses | Private reservation revision int4, non-null >=0, starts at 0 (existing attendance rows backfilled to 1). Trigger increments on every attendance insert/update/delete, including no-show finalization. Runtime response checks cover objects, UUID scope, enumerations, booleans, counts, instants, names/emails/notes and at most 20 recent history entries. | Revision survives undo/reverification and prevents stale corrections after that cycle. Private schema/grants keep direct participant/service writes unavailable. Invalid response data cannot enable an action. Verification timestamp is the time evidence was recorded, never an asserted physical arrival time. Full history remains in the existing paginated event audit. |
| `admin_launch_arrival_summary` | Required night UUID; no guest input for counts/time. Founder-only aggregate over the entire event, not the visible search page. | Counts verified attendance, remaining confirmed/paid bookings before end, absent confirmed/paid bookings after scheduled end, and paid cancelled bookings separately. Cancellation removes remaining/absent eligibility. Poll every 15 seconds while visible, refresh on foreground/online and after an action, with checked-at time and explicit stale-count feedback. Room presence and its counters are independent. |

Coverage: `test:launch-arrivals` joins the logic gate; existing launch QR and
operations tests protect integration contracts. `test:launch-concurrency` adds
real PostgreSQL races for corrections, stale scans and no-show finalization.
`tests/admin/arrival-operations.spec.ts` exercises the rendered admin with isolated
RPC responses and real QR decoding from a simulated camera stream. These tests
do not prove a physical camera. Shared-database and deployed-preview checks are
recorded below; real-device verification remains outstanding.

Local evidence: ten arrival groups, five existing QR groups, ten existing
operations groups and fourteen reservation groups pass. Thirty-three actual
PostgreSQL concurrency cases pass in a separate disposable local database.
The twelve targeted Chromium mobile arrival/reservation cases pass, including
independent camera-frame decoding, duplicate scans, manual identity disambiguation,
Unicode note refusals, lost-response readback and stale-correction recovery.
Local 320 px verification and correction screenshots were inspected; this does
not replace the deployed preview gate. Lint, TypeScript and production build pass.

Read-only shared schema inspection on October 13 confirms the #186/#187 RPC
signatures and founder execution grants. Eight reservations and no arrival rows
exist at inspection time, the new revision column is absent, and the two private
tables have no direct grants to anon/authenticated/service_role. No shared data
or schema was changed by this inspection. After authorized application, all eight
reservations remain, with no arrivals and revision zero. Transaction-scoped
authenticated checks confirm all four new RPCs reject nonfounders with `42501`,
while founder summary and scoped lookup succeed. Neither anon nor service_role
can execute them. Security advisors report no new errors: the only additions are
the four intentional founder-guarded SECURITY DEFINER RPCs
([advisor guidance](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)).
No existing attendance or refund was changed by these checks.

Review follow-up: `arrival_corrected` audit details retain the complete previous
verification note and new correction note, each still limited to 500 Unicode code
points after trimming. Their JSON object may occupy up to 8,192 UTF-8 bytes,
including JSON escaping (up to six bytes per code point) and evidence metadata.
The durable `launch_audit_detail_check` keeps the 4,096-byte cap for every other
action and rejects non-object details. Boundary regressions cover both 500-emoji
notes and JSON-escaped control characters during and after the event, exact note
and prior-evidence preservation, unchanged refunds, and oversized/non-object audit
refusals. The pre-fix test reproduced `launch_audit_detail_check` rollback.

Deployed evidence (October 13, application commit `0d81ab4`): all six arrival
Chromium cases pass against the protected
[Vercel branch preview](https://amourette-webapp-git-feature-staff-arrival-ve-522918-tothe-moon.vercel.app).
They exercise real deployed assets and QR decoding with isolated RPC replies and
simulated camera frames, without creating shared users, reservations or refunds.
The agent visually inspected successful verification at 320 px and the explicit
correction form at 393 px, including long identity text and refund-preservation
copy. Marwane subsequently opened the camera on his phone, without a valid
personal QR available. At his request, the remaining physical scan, correction,
manual lookup, keyboard and recovery acceptance moves to #188's final reservation
rehearsal, including preparation of active synthetic bookings and actual personal
QRs. These checks remain unverified. At that point draft PR #316 stayed In progress; its draft CI browser check
defers the full browser suite and does not establish final merge coverage.
The [hosted draft checks](https://github.com/getamourette/amourette-webapp/actions/runs/38459109948)
pass lint, the complete logic gate, PostgreSQL transaction ordering, production
build and isolated launch HTTP contracts. Evidence records application head
`0d81ab4a4c6c2db6264d4402586407bd04f7177f` against base
`c0372fb76f7acfd1b724afbac870a8dc2bd9d40a`, scope `full`, browser `false`.

The subsequently authorized [full hosted run](https://github.com/getamourette/amourette-webapp/actions/runs/38473966376)
on `6ba23e5` passed all non-browser checks and 194 of 196 browser cases, including
all six arrival scenarios. It failed two existing moderation tests: an outdated
button locator for the Venues link, and a photo correction UI assertion whose
10-second deadline included upload/finalization/readback before final submission.
The diagnostic trace confirms those photo operations succeeded while submission
was still starting at test closure; the earlier run also logged Supabase statement
timeouts. Focused regressions pass after selecting the actual link and awaiting
the successful submission response before checking the unchanged UI expectation
(27 seconds and 1.6 minutes respectively). Targeted lint passes. The one owned CI
venue left by a cleanup timeout was removed with the existing fixture-cleanup
helper; permanent QA rooms were untouched. Full hosted validation must be repeated
with founder approval before promotion and merge; these focused checks do not
turn the failed full run green.

Final automated evidence (October 16): with renewed founder approval,
[run 38874360926](https://github.com/getamourette/amourette-webapp/actions/runs/38874360926)
passed all 196 Chromium cases in 20.3 minutes, including both corrected moderation
cases, plus lint, the complete logic gate, PostgreSQL transaction ordering,
production build and isolated launch HTTP contracts. Its GitHub evidence records
head `88c80aeda8bd36d1ca4696cdd5d18c14d7cc887b`, base
`c0372fb76f7acfd1b724afbac870a8dc2bd9d40a`, scope `full`, browser `true`.
This supersedes the failed full-gate status above. The final documentation-only
update and promotion may reuse this proof after workflow verification; reuse
does not re-execute tests. Physical-device acceptance remains with #188.

### Founder reservation operations (#187, 2026-10-13)

Applied with founder approval: `20261013000001_launch_operations.sql` and the follow-up `20261013000002_launch_refund_observations.sql` (October 13).
Existing guest capability, active-email, capacity, payment and refund invariants
continue to apply. Founder views expose no management/arrival credentials, hashes,
delivery envelopes or worker claim IDs. Direct private-table grants remain absent.

| Input / boundary | Maintained contract and normalization | Enforcement and feedback |
| --- | --- | --- |
| Event overview | Required non-null night UUID; no text coercion. Unknown nights refused. Whole-night sums grouped by original currency, in integer minor units; no UI-page summation or currency conversion. | Founder-only RPC; nonfounder `42501`. UI shows load/retry error. |
| Reservation search | Required night UUID; query defaults to empty string, explicit null refused, 0–254 trimmed Unicode code points, existing 16 KiB raw text/NUL checks. No Unicode normalization. Boundary trim and lowercase for literal substring comparison against email, name and UUID; `%`/`_` are literal. Filter defaults `all`; exact strings `all`, `confirmed`, `holding`, `cancelled`, `expired`, `paid`, `unpaid`, `verified`, `no_show`, `refund_due`, `refunded`, `attention`. Optional nullable UUID `p_after`, exclusive ascending cursor; 100 results after server filtering. | Founder-only SQL validates before reading. UI preserves search, shows validation/load error, first/next page and explicit empty state. |
| Event settings UI | Venue-local `YYYY-MM-DDTHH:mm` opening, resolved with existing DST ambiguity/nonexistent-time rejection; valid finite instant before start minus 30 minutes, new openings cannot be past. Capacity integer 1–100,000 and at least all held/confirmed allocations. Deposit decimal major units 0.01–999,999.99, at most two decimals; converted to integer minor units 1–99,999,999. Exact currency `eur`/`usd`; policy `[A-Za-z0-9._-]{1,80}`, no trimming/coercion. Initial deposit 10.00, currency by venue location. | Existing configure RPC and durable guards remain authoritative, freeze opening/deposit/currency/policy/schedule after opening, reject edits after start/termination. UI preserves rejected draft and explains refusal. Disabled frozen inputs do not replace SQL enforcement. |
| Founder actions | Existing reservation/refund UUID arguments; required reason/verification note 1–500 trimmed Unicode code points, existing 16 KiB raw cap, no case/Unicode normalization or native `maxLength`. Email correction uses existing normalized/validated email contract. Organizer reason exactly `cancelled`/`postponed`; all paid deposits are eligible, including prior late cancellation. | Every action uses a confirmation dialog and checkbox; note counts code points. RPC rechecks founder, current booking/payment state, locks and uniqueness. No arrival writes for financial exceptions. Email correction expires management access only and does not claim delivery. Rejected drafts remain available. |
| Follow-up ownership | Required refund UUID and note as above. `admin_claim_launch_refund` derives the owner from authenticated `auth.uid()`; no client-selected actor. Completed refunds refused. | Founder-only RPC; owner FK to Auth, nullable on account deletion; audit previous owner and note. Duplicate same-owner claim has no second audit/effect. |
| Recovery HTTP | `POST /api/admin/launch/refunds`, JSON only, same-origin canonical Origin matching Host, HTTPS except loopback HTTP; cross-site requests refused. Bearer header required, max 8,192 characters, remotely verified Auth user must be nonanonymous and `am_i_admin()` true. Body streamed before JSON parse, max 8,192 bytes. Exact object keys `reservation`, `operation`, `action`, `provider`, `note`; required reservation UUID lowercased, operation UUID lowercased or explicit null (null only for adoption), action exact `adopt`/`replace`, provider `re_[A-Za-z0-9]{1,252}` without trimming, note as above. Unknown keys/types/nulls refused. | Auth before provider access; verified-user bucket uses existing 30/minute rate gate. Browser cannot submit actor, amount, currency or success evidence. No-store/no-referrer replies: 400/413 input, 401/403 access, 429 rate, 409 unverified recovery. No raw provider messages or personal data logged. UI keeps form on failure. |
| Provider evidence and service RPCs | Server-only inspect reads paid reservation/account/payment/full original amount/currency. Re-fetch test payment and charge, require original integration metadata and no dispute; fully paginate refunds, cap 1,000, refuse competing nonfailed/noncancelled refund. Re-fetch selected refund; exact payment/amount/currency. Adopt only `pending`/`succeeded`; replace only `failed`/`canceled`, non-dispute failure and original charge with zero refunded amount plus positive linked `refund_failure` balance transaction. Settlement currency may differ; use linked provider reversal rather than comparing converted amounts. | Service-only `adopt_launch_refund` / `replace_launch_refund` accept server-derived actor UUID checked against admins, expected operation, provider identity, note and (replacement) evidence. SQL locks reservation/refund, fences active adoption leases, verifies expected operation and immutable binding, archives failure before replacement, audits actor. Old browser attestation RPC execute grant revoked. No provider create in recovery endpoint. Worker alone creates with stable operation idempotency key. |
| Worker source/outcome | Durable source exact `integration`/`external`, default integration; external requires bound provider ID. Worker receives source alongside existing claim contract. Bound external retrieval verifies provider ID/payment/full amount/currency; integration still requires matching operation/refund metadata. `insufficient_funds` is a bounded existing error-code value on pending refunds. | Durable check and service-only writes. Every unbound worker attempt lists existing refunds before creation. Fair order by last update; worker claim lease, retries and operation history remain intact. Minute polling remains the refund reconciliation mechanism. |

Refund observation inputs are service-only: optional provider/payment/account are
all absent for the oldest successful refund due for recheck (one-hour interval),
or all present as exact `re_` / `pi_` / `acct_` alphanumeric identifiers bounded
to 255 characters for signed-event lookup. Observation completion requires refund
and operation UUIDs, immutable provider ID, finite non-null expected updated-at
instant, exact state `pending`/`succeeded`/`failed`/`review_needed` and optional
existing bounded error code. SQL compares operation/provider/version under the
reservation/refund locks; stale evidence is a no-op. A succeeded record may only
remain succeeded or become failed; no new payment or refund creation follows.
Signed refund events are wake-ups, never trusted outcome snapshots. The worker
retrieves current provider evidence; polling remains the fallback when event
subscription/delivery is absent. Founder retry of a succeeded refund schedules
this observation without moving it into the creation queue.

Validation covers existing SQL/Stripe scenarios with this migration loaded, new
recovery/input/ownership/fairness cases, independent PostgreSQL sessions, and
mocked browser journeys for configuration, search, exceptions, cancellation,
email correction and access refusal. Shared-schema/provider integration and actual
Vercel visual validation remain pending until recorded separately. No production
payment activation is implied.

### Admin venue workspace implementation (#162, 2026-10-01)

The workspace retains the founder gate and existing RLS/RPC boundary. Routes
`/admin/venues`, `/admin/venues/[venueId]` and
`/admin/venues/[venueId]/nights/[nightId]` now own venue/night selection;
`/admin` still opens the venue list. Each route identifier is a required, non-null
string of exactly 36 characters in lowercase hexadecimal UUID form. No trimming,
case conversion or coercion is performed. The server page awaits Next.js route
params and rejects malformed identifiers with a 404 before rendering the admin
client. Query parameters do not select venues, nights or commands.

A syntactically valid identifier is not authorization: the founder gate still
precedes workspace reads, and RLS remains authoritative. Unknown/inaccessible
venues display an unavailable state. A selected night must resolve from fresh
rows with both the requested night ID and selected venue ID; missing/foreign
nights expose no mutations. Navigation, reload, back/forward and link GETs never
perform a mutation. Dialog drafts remain component-local, with no new storage or
RPC arguments. Realtime values are invalidation signals only. Queries explicitly
select the night columns used by the workspace instead of `*`.

- Venue details have their own form. Name and slug retain the maintained text
  and slug contracts below. Location is exact `Paris` or `New York`, mapped to
  `Europe/Paris` or `America/New_York`; unexpected values are refused before
  `save_venue_details`. Test venues have no details-save or deletion controls.
  Existing venue slugs are preserved when names change. Save errors retain the
  draft and are not cleared by background polling.
- Schedule date/time strings and threshold retain their existing RPC contracts:
  required finite local instants resolved in the saved venue's time zone, strict
  entry-before-launch-before-close order, unambiguous DST resolution, overnight
  closing, non-overlap, and integer threshold 1–2147483647 people. A change in the
  venue's time zone while editing requires reopening the editor before saving.
  Venue-details drafts cannot influence schedule interpretation. All existing SQL
  checks, authorization and durable constraints remain authoritative and unchanged.
- Entry-opened, started and terminal nights have read-only schedules. The client
  also treats `closes_at <= now` as ended before cron stamps `terminal_at`.
  Selected rows refresh while dialogs are open; missing, locked or terminal rows
  cannot emit schedule/cancellation commands. Existing status-specific launch,
  pause and reopen RPCs retain their server enforcement.
- Ending an opened night early (#431) calls `end_venue_night_now(p_venue_night_id uuid)`
  only after a focused confirmation that states its effects. Runtime type: one
  required UUID; null or an unknown id is refused with `venue night not found`.
  The server derives everything else: founder session (`private.is_admin()`,
  otherwise `not authorized`, 42501), refusal of a terminal night (`night has
  already ended`) and of a night whose entry has not opened (`night has not
  opened`), all before any effect. It then runs the scheduled-end transition
  (`private.transition_venue_night(..., 'ended', 'manual', auth.uid())`), so a
  repeated click is refused instead of ending twice. The client offers it only
  while `opened_at` is set and the night is not terminal; that is a convenience,
  not the enforcement. Server refusals are shown verbatim in the dialog.
  Covered by `scripts/test-end-night-now-sql.mjs`.
- Cancelling an upcoming night uses the existing `cancel_venue_night` RPC only
  after a focused confirmation. Venue deletion retains the exact, case-sensitive,
  untrimmed name match (no additional raw cap; no RPC sent on mismatch), the existing
  `delete_venue_configuration` RPC and test-venue protection. Confirmation does not
  bypass database authorization. Busy dialogs reject dismissal and repeat submits.
- The refined single-column layout moves venue deletion behind a disclosure in
  the independent venue editor, then replaces that dialog with the existing exact
  name confirmation. It adds no RPC arguments, persisted settings or URL inputs.
  The venue summary, production QR and edit entry remain above the night groups.
  Night links open a dedicated schedule/room page; schedule editing and explicit
  confirmations use focused dialogs. Cancellation explains that any paid deposits
  are queued for full refund by the existing database hook. Deletion explains that
  reservation history prevents removal; these backend protections are unchanged.
- QR/copy/download still use the preserved venue slug and the fixed HTTPS
  production origin. QR generation and clipboard failures receive inline feedback.

`test:admin-review` exercises grouping, sorting and exact time-boundary locks.
`tests/admin/venues.spec.ts` (renamed from `venue-workspace.spec.ts` in slice 4)
exercises the actual admin renderer with
mocked transport: independent saves, refusal/draft retention, scheduling, stale
lifecycle state, cancellation confirmation, QR output and test-venue protection.
Mocked transport is not evidence of deployed RLS or shared-database behavior.

`docs/brand/explorations/admin-workspace/compare.html` is a static review artifact,
not an application route. Buttons choose exact `original`/`refined` layout and
`desktop`/`phone` viewport values against fixed local image paths. Unexpected
values are ignored, state is in-memory only, and there are no form submissions,
backend requests, credentials or persisted preferences. The selected button and
caption identify the shown capture. It contains no live admin controls.

### Local admin workspace comparison (#162, 2026-10-01)

`/admin/workspace-preview` is a development-only design exploration. Its server
page rejects non-development rendering with `notFound()`. It accepts no route
parameters or query configuration. The preview component uses fixed synthetic
fixtures and in-memory state; it has no Supabase imports, RPCs, persistence or
browser-storage inputs. Run its dedicated server with the dummy Supabase settings
in the exploration README so the root application's auth listener cannot use the
shared project. This is not an alternative founder authentication boundary.

- Variant buttons supply only `a` or `b`; section buttons supply only `nights` or
  `details`. Scenario select values must match `populated`, `empty`, `long` or
  `error` before changing local state. They are required, non-null strings with
  exact matching, no normalization and no external effects.
- Local venue-name saving reuses `isValidText`: required string, 1–120 Unicode
  code points after boundary trimming, 16 KiB raw cap, no NUL or unpaired
  surrogates. Invalid names retain the draft and display an inline error. Valid
  names are trimmed for the in-memory preview only. City is exactly `Paris` or
  `New York`, with the corresponding existing IANA time zone; unexpected select
  values are ignored. There is no remote write or changed database contract.
- Schedule fields are illustrative browser date/time inputs and a required
  integer people count (`1`–`2147483647`). Native required/type/min/max/step
  checks support the form demonstration; submitting never reads these values
  into a command or saves a schedule, and explicitly reports that limitation.
  Production timezone, DST, overlap and boundary validation remain unchanged
  and must be retained in the selected implementation.
- Pause/reopen is a local transition on fixed synthetic night IDs. History has
  no mutation controls. QR/link actions are labeled simulations and never
  copy/download anything. Venue deletion is disabled. Reload resets all changes.

`docs/brand/explorations/admin-workspace/capture.mjs` exercises the local prototype
in fresh browser contexts, blocks non-local network requests and does not invoke
the shared Playwright fixture setup. This evidence covers the design comparison,
not the production admin flow or its server authorization.
### Guest session refresh failure (#480, 2026-11-25)

| Input / boundary | Maintained runtime contract and enforcement | Feedback / verification |
| --- | --- | --- |
| Browser storage `amourette-guest-identity` | `localStorage` string: the UUID of the anonymous user this browser holds. Read as present only when it is a canonical UUID; anything else, a missing value or unreadable storage counts as absent. Written by `ensureAnonSession()` for an anonymous session only, cleared when a password session is seen by `ensureAnonSession()` or by the auth listener every page registers, `/admin` included (a founder's admin sign-in replaced the guest on purpose) and when the guest chooses to start again. It authorizes nothing: it only decides whether a missing Supabase session is a first visit (sign in anonymously) or a lost one (say so). A forged or deleted value can only show the ended notice to, or silently start a new guest for, its own browser. | `scripts/test-guest-session.mts` covers first visit, kept, ended, cleared and password cases. |
| Supabase `getSession()` result in `ensureAnonSession()` | A session with a user is used as is. `AuthRetryableFetchError` (network failure, Auth 5xx, and since #675 a guest's rate-limited refresh) keeps the stored session and retries every 3 s, never signing in again. `AuthRefreshDiscardedError` (another tab rotated the tokens) reads storage again. Any other error, or no session while the marker is present, ends the guest session without replacing it. Only no error, no session and no marker signs in anonymously. Nothing extends a session the server refused. | Full-screen "Reconnecting…" status while retrying; "Your session has ended" dialog with "Create a new profile", which clears the marker, then reloads a room or onboarding URL or goes home from any other page. `tests/room/session-refresh.spec.ts` provokes both failures in the browser. |

### Auth transport and session storage: rate-limited refresh and phone clock (#675, 2026-12-18)

Everything below applies to an anonymous guest's session only (`user.is_anonymous === true` in the stored session or in Auth's answer). A founder's session, and any value that is not a session, goes through untouched.

| Input / boundary | Maintained runtime contract and enforcement | Feedback / verification |
| --- | --- | --- |
| Auth answer to a guest's `POST /auth/v1/token?grant_type=refresh_token` (`lib/auth-fetch.ts`) | Matched on the project's own origin, the exact path `/auth/v1/token` and `grant_type=refresh_token`, while the session the client last read from storage is a guest's. Only the integer HTTP status is read: `429` is reported to the Supabase client as a network failure, whatever the body (JSON or HTML), so the stored session is kept. The next refresh is refused in the browser, without a request, until a delay of 10 s doubling to at most 120 s has passed, each drawn uniformly between half and all of that value; any other status resets the doubling. A wait longer than the delay that was drawn (the phone's clock set back) is ignored. `Retry-After` is not read. Every other status and every other Auth route, sign-up and password sign-in included, is passed on unchanged. The delay lives in memory, per tab, and authorizes nothing: Auth still accepts or refuses each refresh token. | "Reconnecting…" on a page that asks for the guest session, as for an outage (#480); an already open room shows no notice and its reads are refused until the refresh succeeds. `scripts/test-guest-session-refresh.mts` runs the installed client and its storage against a simulated network: 429 JSON and HTML on a page that asks, in an open room and in the background ticker; spacing (5 s to 171 s between requests), jitter and one request for concurrent readers; 503 and network failures; three refused refresh tokens; first visit; two tabs. |
| Auth session answer for a guest, `expires_in` and `expires_at` (`lib/auth-fetch.ts`) | Applies to a successful (`2xx`) JSON object answer from `/auth/v1/` with a string `access_token` and `user.is_anonymous === true`. `expires_in` is required as a finite number of seconds, greater than 0 and at most 604,800 (one week); `expires_at` as a finite positive number of Unix seconds; no coercion from a string. The phone's clock is then compared with Auth's: `now - (expires_at - expires_in)`, in seconds. Within 60 s either way the answer is passed on untouched, the same `Response`. Beyond, `expires_at` becomes `now + expires_in` on the phone's clock and the measured offset is added as `clock_ahead_s`. Any other answer (missing, null, non-numeric or out-of-range value, no user, a founder's session, an array, malformed or non-JSON body, an error status) is passed on untouched. The access token, the refresh token and the user are never changed. | No user-facing feedback. The same test covers the bounds 60 and 61 s of offset either way, `expires_in` 1 and 604,800 (changed) and 0, -1, 604,801, a string, null and a missing value (untouched), invalid `expires_at`, and a founder's answer. |
| Browser storage, the Supabase session, as read by the client (`lib/auth-fetch.ts`) | The client's own storage choice, made once as the page loads: `localStorage` under the client's own key when a test write and removal succeed, otherwise memory for that page (no browser, no `localStorage`, or one that refuses). Reads, writes and removals pass through, and one the browser refuses throws to the client, as on main. One refused write is held in memory instead: a value that parses as a guest session (`user.is_anonymous === true`, string `user.id`) written over a stored guest session with the same `user.id`. It is read back instead of the browser's older value; each read tries the write again, and it is dropped when the browser's value changed meanwhile (another tab) or when a removal succeeds. A held session is not saved: a reload reads what the browser holds. A founder's session, another guest's, a first session and every other key are never held. A read returns the stored string unchanged unless it parses as a JSON object with string `access_token` and `refresh_token` and `user.is_anonymous === true`. For such a guest session with a numeric `clock_ahead_s`, the stored value is returned only if this page measured the clock since it loaded and since its last `visibilitychange` to visible, and the offset it now computes (the measured one plus the difference between the phone's clock and the page's monotonic clock since) is within 60 s of `clock_ahead_s`; otherwise the same session is returned with `expires_at: 1`, which makes the client refresh it. A guest session without `clock_ahead_s` is returned unchanged unless the page saw the phone's clock step back by more than 60 s. `clock_ahead_s` and `expires_at` only schedule the next refresh: a forged or edited value makes this browser refresh early or use a token the server refuses, nothing more. A read that finds the phone's clock more than 60 s earlier than the last failed guest refresh reloads the page once, unless `navigator.onLine` is false or the focused element holds text (a non-empty string `value`, or text in an editable element); a later read then tries again. | No user-facing feedback besides the reload. The same test covers: a clock two hours ahead or behind that stays so (one refresh per real hour), corrected while locked (same page with the monotonic clock paused or running, page reopened, and sleeps of 61, 119, 120, 121 and 125 minutes that cancel a two-hour correction), changed while the page is visible (three cases), one refresh per reload and per wake-up and none on a phone on time, a storage that refuses a guest's refreshed session for a while or for hours (one refresh, not one per read, two tabs, saved once accepted), the writes that are never held (a founder's, another guest's, a first session, another key) and refused removals and reads, thrown as the browser throws them, three journeys compared with main's wiring (a founder's refused sign-in over a guest, a founder's refused sign-out up to and after a reload, a page loaded while the browser refuses), the reload held while offline or typing, sessions stored before this change, two tabs, values that are not sessions, and a founder's session carrying the same fields. |
| Founder session (`/admin`) | Not an input of this change: a founder's stored session and Auth's answers for it are never altered, her 429 is not converted and nothing is retried for her. | The same test signs a founder in by password and by recovery link, verifies her second factor, lets the token expire, rate-limits the refresh and signs out: no session is left in storage, in a second tab or after reopening. |

### Missed match reveal (#479, 2026-11-24)

| Input / boundary | Maintained runtime contract and enforcement | Feedback / verification |
| --- | --- | --- |
| Browser storage `amourette-revealed-matches:<user id>` | `localStorage` JSON array of match ids this browser has already revealed to that participant. Raw value capped at 8,000 characters; only canonical UUID strings are kept, at most the 200 most recent; anything else (bad JSON, non-array, oversized) is read as an empty list. Written by the room when the guest leaves a reveal by one of its two exits (close, open the chat), not when it is shown: a page reloaded while a reveal is on screen shows it again. It authorizes nothing: the matches themselves still come from RLS-protected reads, so a forged id can at most suppress or repeat a reveal for its own owner. | A match not in the list is revealed once when the room is on screen, one reveal at a time. Unreadable storage (access throws) keeps the earlier rule and marks the matches present at load as seen, so reveals never replay on every load. `scripts/test-revealed-matches.mts` covers malformed, oversized and unreadable values; `tests/match-chat/missed-reveal.spec.ts` covers the return to the room, the reveal reloaded before the guest left it, and the absence of replay after either exit. |

### Venue room auth identity (#268, 2026-10-10)

| Input / boundary | Maintained runtime contract and enforcement | Feedback / verification |
| --- | --- | --- |
| Supabase Auth notifications and room bootstrap user | SDK session with a non-null UUID user ID string, or null for no session. Compare IDs exactly, without trimming, coercion or normalization; event names and refreshed access tokens do not determine ownership. Initial absence permits the existing anonymous sign-in flow. The first non-null owner binds the room; a different ID or subsequent null permanently invalidates that mounted room. Bootstrap must agree with the observed owner before any venue effects. Browser storage and notifications are not authorization: authenticated credentials and existing server RLS/RPC checks remain authoritative. | Abort the old lifecycle synchronously, then remount and resolve the actual current session, profile and venue access. Same-user events preserve state. A missing/incomplete replacement profile follows existing onboarding redirects. Delayed old responses cannot restore controls, matches or drafts. Logic and browser regressions cover replacement, same-user preservation, sign-out invalidation and delayed reads. |
| Room-owned reads and commands | Existing RPC/HTTP arguments, text limits and storage formats are unchanged. Presence, discovery, social actions, feedback, arrival recording, owner email reads and room email submissions share the current room abort signal. Email submission checks cancellation after its asynchronous session read and passes the signal to HTTP fetch; inline room forms also discard aborted results. `ensureAnonSession` shares only a pending promise; completed or failed requests never cache an identity for later callers. | An identity change stops timers/subscriptions and cancels pending transport before the new room starts. Old controls cannot issue new commands or revive a retired entry. Already committed server effects are not rolled back by browser cancellation. Browser regression verifies no retired-room traffic across heartbeat/poll intervals and verifies replacement-account feedback ownership. |

### Admin Stats night selection (#161, 2026-10-08)

| Input / boundary | Maintained runtime contract and enforcement | Feedback / verification |
| --- | --- | --- |
| Founder `venue_nights` read used by `selectVenueNight` | Existing database rows with UUID `id`/`venue_id`; non-null status string exactly `live`, `waiting` or `closed`; non-null finite `waiting_opens_at`/`closes_at` timestamp strings; nullable finite `opened_at`/`terminal_at` timestamp strings. No trimming, coercion or new write input. PostgreSQL types/lifecycle constraints and founder RLS remain authoritative. The typed client query already includes `opened_at`; the selector now explicitly requires this nullable field. `now` is finite Unix milliseconds supplied by the refresh clock. | Priority is live, waiting, closed/opened/non-terminal, nearest upcoming, latest historical. Terminal rows cannot qualify as paused even with `opened_at` set. Existing Scheduled/Paused/Ended/Cancelled labels remain. Logic and isolated browser regressions cover paused versus future selection, terminal exclusion and night-bound metrics. |
| Selected-night metrics and arrival notification | Attendance, gender mix, activity and report RPC use the selected venue-night UUID. A temporary arrival delta stores that same UUID plus a positive integer participant-count increase; it is rendered only for its originating selected night and expires after 2200 milliseconds. No new RPC arguments, database writes or browser persistence. | A night switch hides the prior arrival badge immediately; stable-count refreshes do not cancel its expiry. Delayed report responses cannot replace a different selected night's report. Browser regressions use distinct counts/reports for current and future nights without shared fixtures. |

### Photo preparation timing (#289, 2026-10-08)

Authenticated preparation responses expose numeric stage durations through
`Server-Timing` (milliseconds, finite and nonnegative) and
`X-Photo-Process-First-Request` (`true`/`false`, first invocation of the loaded
route module, not evidence of a platform cold start). Neither header carries
identifiers, credentials, paths or image data. Request validation, owner-only
transport, no-store headers, source/output limits and cancellation are unchanged.
The browser keeps at most twenty local Performance measures per photo stage;
details contain only durations, byte counts, dimensions, supported MIME, cache
hit state and these response timing headers. They are not persisted or sent as
telemetry. Diagnostics do not replace loading/cancel feedback or authorize a
photo command.

The prepared full-resolution PNG uses lossless adaptive filtering with compression
level 3; its samples, ICC, orientation and existing byte/pixel limits remain
authoritative. The mounted page retains the accepted source Blob and stable
object URL separately from an unconfirmed candidate. Decoded pixels and at most
two recent local crop-preview promises are reused by that URL; failed decodes and
exports are evicted. Cancellation or invalid replacement cannot replace the
accepted cache. URLs/decoded references are released on confirmed replacement,
actual account change, saved-source version/revision change and page unmount.
Correction-source downloads still reauthorize rather than sharing the saved-source
cache. Initial authentication subscription replacement does not revoke a source
being restored for that same owner. IndexedDB retains the original File and
independent percentage crops under the existing expiry; no PNG/decoded cache is
persisted. Final publication continues to validate/convert the original and crop
native pixels. Loading status remains visible until decode, framing restoration
and required preview generation finish; cancel stays available.

### Personal reservation QR contracts (#186, applied 2026-10-13)

Migration `20261007000004_launch_arrival_qr.sql`, applied with Marwane's explicit
approval as remote `20261013091903` (`launch_arrival_qr`), supersedes the #182
arrival RPC signatures below. The application remains local. Read-only remote
preflight verified the original founder-only lookup/confirmation grants and
service-only delivery grant; the shared database had four reservations, none
confirmed. The migration changed functions only and preserved these records.

| Input / boundary | Maintained runtime contract and refusal behavior |
| --- | --- |
| QR payload | Exactly 64 lowercase hexadecimal characters encoding the existing random 32-byte arrival secret. No trimming, case folding, UUID, email, payment data or URL. Runtime renderer and PostgreSQL digest validator reject malformed values. No regeneration operation exists. |
| `POST /api/launch/arrival-qr` | Read-only operation with existing same-origin JSON/rate controls. Body must be exactly `{}`, at most 1024 streamed bytes. Arrays/null/extras/query parameters refuse with 400, oversized bodies with 413. Required exact `Bearer <access capability>` header: authenticated encryption/purpose and seven-day expiry, then current management secret/expiry in SQL. Missing/tampered/expired/unknown access returns generic 401; unpaid/cancelled/revoked/ended credentials return 409; dependency/delivery failure 503; origin/media/rate refusal 429. GET is unsupported. Email, ID, arrival code and claimed payment status cannot authorize this route. |
| `get_launch_arrival_delivery` | Service-only; required UUID `p_id` and exact management secret `p_secret`. Locks night/settings/reservation, verifies current ownership, then confirmed reservation, paid payment, unrevoked arrival credential, noncancelled/nonterminal event and database wall time strictly before scheduled end. Available before start so participants can save the QR. Returns encrypted envelope and stored delivery metadata only to the server. No caller clock/payment assertion. |
| `read_launch_arrival_delivery` | Service-only email handoff; required reservation UUID, same lifecycle gates/locks, no guest authorization semantics. `getLaunchArrivalEmailAsset` decrypts for the delivery purpose, checks matching UUID, and returns PNG bytes with stored recipient/locale and event metadata. #189 delivers only to that stored recipient; never expose this through an email/UUID-authorized browser endpoint. Management expiry does not invalidate the independent arrival code. |
| Delivery result / image | Runtime-check object, expected reservation UUID, night UUID, `en/fr/es`, string recipient/timezone, finite date strings and nullable finite `verified_at`, then authenticated envelope/purpose/ID and token shape before rendering. PNG uses exact byte-mode payload, M correction, four opaque white modules of margin, black modules, eight pixels/module (360×360). Guest JSON exposes only reservation/night UUIDs, start/end/timezone, nullable original verification instant and PNG data URL. Private/no-store, no-referrer and nosniff; no secret-bearing image URL, optimizer, third-party QR service or logs. #184 owns localized loading/error/retry states and must clear old images on an unavailable response. |
| `admin_lookup_launch_arrival` | Founder-only; required selected-night UUID `p_night` and exact raw `p_secret`. Malformed/unmatched/wrong-night/revoked/cancelled/expired codes refuse without reservation details. Rechecks eligibility under the night lock. Read before start is allowed; it never records arrival or queues refund. Existing verification is returned during the event. After expiry, historical inspection uses `admin_launch_reservation`. |
| `admin_verify_launch_arrival` | Founder-only; required reservation UUID `p_id`, selected-night UUID `p_night`, exact method `qr` or `manual`. QR requires matching `p_secret`; manual requires null/omitted secret and a trimmed 1–500-code-point note (raw ≤16384 bytes). QR note remains optional under the same bounds. Opaque values are not normalized. Recheck paid/confirmed state, code binding/revocation, night, cancellation/terminal state and `[waiting_opens_at,closes_at)` with wall time under lock, before returning a duplicate or recording anything. Duplicate preserves original verification/refund; no second arrival/audit/refund. Old unscoped signatures are removed. |
| Component integration | `ReservationQr` consumes the authorized typed response and existing `Locale`. Private inline PNG with localized alt text/instructions, reference and manual-lookup fallback, or existing-arrival message. #184 supplies event details and loading/unavailable states. #189 uses PNG bytes as an inline attachment with equivalent alt text/reference/fallback; no complete email template or delivery is added here. |
| Preview fixture URL | `/preview/reservation-qr` exists only when server `VERCEL_ENV` is exactly `preview`; otherwise 404. Optional scalar `locale` defaults to `en`, allowed `en/fr/es`; optional scalar `state` defaults to `ready`, allowed `ready/verified`. No trimming/coercion; arrays, empty/unknown values and extra keys return 404. Uses fixed synthetic UUIDs/dates/code, with no shared-data access or effects. Robots noindex/nofollow; normal Vercel protection remains enabled. This fixture verifies the reusable component, not the future #184 page or staff scanner. |

Coverage: `test:launch-qr` in the logic gate, existing launch SQL/concurrency
suites, `test:launch-http` after build, and `tests/api/reservation-qr.spec.ts`.
Synthetic fixtures do not establish Vercel, actual camera scanning, email-client
rendering or delivery coverage. The QR never authorizes management, bar admission
or public presence.

Local evidence (2026-10-07): 14 reservation SQL groups, 16 Stripe orchestration
groups, five QR SQL/rendering groups and 28 real PostgreSQL 17 concurrency cases
passed. Production Next HTTP tests passed with an isolated PostgREST adapter,
including paid-only QR delivery, ownership, body/origin/expiry refusals, independent
PNG decoding and cancellation. Night-report regressions, repository lint and
production build passed. Final focused lint and TypeScript checking passed; a
subsequent exact-length PNG guard (reject a trailing newline) was covered by the
focused QR suite without repeating the full build. Three Chromium tests passed
for EN/FR/ES at an actual 320-pixel CSS viewport, covering both ready and verified
states, readable references, no overflow/external requests and independent decoding
of rendered image pixels. Local screenshots were inspected; the isolated fixture
uses system fonts with production CSS, not the future reservation page.
The full logic/browser gate and hosted preview were not run. At that point,
remote migration, MCP type regeneration, post-application advisors/grants and
Vercel inspection remained outstanding before final review.

Shared deployment evidence (2026-10-13): the migration applied successfully;
catalog checks verified all six function signatures/grants, removal of both
unscoped signatures, and RLS/no direct application-role DML on all twelve private
launch tables. Eight rolled-back SQL smoke assertions passed: anonymous/participant
delivery refusal, nonfounder lookup/confirmation refusal, founder unknown/missing
QR refusal, service wrong-management refusal and inactive-booking delivery refusal.
No fixture or business mutation was retained. MCP-generated types confirmed the
four public contracts; local reconciliation preserves explicit nullable SQL defaults.
TypeScript checking passed. Security advisors reported no ERRORs and no increase
in findings: the two existing
[authenticated SECURITY DEFINER warnings](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
now refer to the new guarded founder signatures. Other findings are unchanged.
No full suite was repeated. Deployed HTTP/Auth, live-camera and email integration,
Vercel inspection, publication and the final hosted gate remain outstanding.

### Launch Stripe integration contracts (#185, local 2026-10-07)

These entries describe the branch-preview application and migrations
`20261007000002_launch_stripe.sql` / `20261007000003_launch_stripe_schedule.sql`,
applied with Marwane's explicit approval as remote `20261007141235` /
`20261007141253` on 2026-10-07. The HTTP routes are deployed on the authorized protected test preview. Shared preflight
found no configured booking events/reservations; no existing-data repair was needed.
All new tables have RLS with no direct client/service grants. Public commands below
are service-only unless explicitly founder-only; private helpers have no role grants.

| Input / boundary | Maintained runtime contract and refusal behavior |
| --- | --- |
| `POST /api/launch/credentials` | Required JSON object exactly `{}`, at most 1024 streamed bytes; no Auth/profile requirement. Server generates UUID and two independent random 32-byte lowercase-hex secrets, returning only UUID and an encrypted bearer capability. No reservation effect. Malformed/oversized inputs refuse with 400/413. |
| Guest mutation transport | Exact configured `Origin`, no cross-site Fetch Metadata, media type `application/json` (optional parameters allowed). Body bounds apply without trusting Content-Length. Origin/media/rate refusal returns generic 429; absent configuration fails closed. All responses use private/no-store and no-referrer. GETs never mutate reservations. |
| Guest rate identity | Only Vercel's platform-controlled `x-vercel-forwarded-for` (up to 256 characters), otherwise one shared local/other-host bucket. HMAC-SHA256 with the launch encryption key; no raw IP persisted or trusted arbitrary X-Forwarded-For. `launch_http_allow(p_bucket)` requires exactly 64 lowercase hex characters. Atomic 30 requests / 600 seconds per scope/address: `launch-manage:<credential.id>` for valid access on checkout resume/status, cancellation preview/confirm, arrival QR and the reservation page's event read; otherwise one scope per purpose (#400): `launch-availability`, `launch-create`, `launch-recovery`, `launch-exchange`, `launch-waitlist`, and bare `launch-manage` for missing/invalid capabilities. Checkout creation, issuance, recovery, exchange and waitlist never use a credential scope. The recovery/exchange purpose is chosen from the bounded parsed body (`action === "request"` is recovery, anything else exchange). Origin/media checks precede the budget; exhausted scopes return 429 without effects. Stale buckets pruned after one day by worker. No null/coercion. #365: an IPv6 address is reduced to its /64 prefix before hashing (IPv4-mapped IPv6 to the IPv4 address; IPv4 and unparseable values unchanged), because one subscriber controls the whole prefix. |
| `GET /api/launch/checkout` | Exactly one query parameter, `night`, required UUID, no trimming; rejects null, arrays via repeated parameters, extras and malformed IDs with 400. DB availability is advisory; no capacity acquisition. |
| `POST /api/launch/checkout` | At most 4096 raw bytes. Required object: `action` is a string exactly `create`, `resume` or `status`; no unknown keys. `create` requires `booking`; the others forbid it. Arrays and string coercion are rejected. Validation errors return 400. |
| `booking` | Required object with only `night,email,name,locale,policy,late_ack`. `night` UUID lowercased; email uses unchanged #182 ASCII validator/normalization (254 bytes total, 64 local part, trim boundary whitespace, lowercase, preserve dots/+suffixes). Name boundary-trimmed, 1–30 Unicode code points, no NUL/unpaired surrogate; locale string exactly en/fr/es. Policy string `[A-Za-z0-9._-]{1,80}`, unchanged casing, must equal event version. `late_ack` required boolean, not a truthy/coerced value, and true when the payment hold ends after the 48-hour deadline (#477). Existing SQL revalidates all fields before allocation. |
| Browser price/schedule/provider/redirect input | No accepted amount, currency, timeout, account, session ID, management/arrival raw secret or return URL. Unknown keys rejected before booking effects. The event supplies fixed integer minor units (1–99,999,999), eur/usd and policy. Stripe's account-dependent charge minimum is additionally authoritative; a misconfigured price cannot be treated as a paid reservation. |
| Guest authorization | Required `Authorization: Bearer <access>` for checkout commands, never email/UUID alone. `access` is exact `v1.` plus 100–1500 base64url characters, untrimmed, AES-256-GCM authenticated for the access purpose. Payload contains UUID, distinct exact 64-hex secrets, integer issue time in Unix milliseconds. Reject future issuance or age >=604,800,000 ms. DB separately checks the current management digest/expiry, so renewal revokes old capabilities. Invalid/tampered/expired or unrelated access returns generic 401; nothing identifies another email's reservation. |
| `/return` query string | #184 adds optional `reservation`: valid UUID selects `/reservations/[id]` after lowercase normalization; invalid/missing selects `/reservations/access`. Other query values are ignored. GET issues a no-store 303 to the configured origin, never payment success, booking details or a release. No session/paid parameter is authoritative; the private page requires a separately persisted capability. |
| `prepare_launch_checkout` | Required UUIDs and booking inputs above; two server secrets keep #182 bounds. Envelope required text `v1.` plus base64url, total 103–1503 characters; account required `acct_` + 1–100 alphanumerics; origin required <=255 characters with HTTP(S) scheme and hostname/port characters. The server enforces a canonical trusted origin separately. Atomic reservation/work/envelope commit; rollback on invalid configuration. Idempotent replay requires identical normalized booking inputs/current secrets/account/origin and uses the original stored hold. Email collision returns only access-required; browser gets generic unavailable/recovery handoff (409), never an existing ID/session. #365 adds `p_source`: server-computed HMAC-SHA256 of `launch-hold:<address key>` under the launch key, exactly 64 lowercase hex characters, never a raw address or browser value; anything else non-null refuses with `invalid booking source` before effects. SQL default null means uncapped and exists only for the window between migration and application release; the route always sends it. Under the night lock, a new attempt is refused with `pending payment limit` when that source already has three `holding` reservations for the same night; replays of an existing attempt, other nights and paid/cancelled/released reservations never count. The refusal precedes the email-collision answer and returns 409 `payment_pending_limit` with a localized message; no allocation, work row or provider call is made. |
| New allocation / waitlist / schedule | Authoritative wall time after night lock; new booking interval `[registration_opens_at, waiting_opens_at - 30 minutes)`. Both direct create RPC and facade enforce it. Waitlist closes at the same cutoff. Event/schedule guards require opening strictly before cutoff. `prepare` derives `hold_until` at now+1800 seconds floored to a whole second, before admission start; browser cannot supply it. The earlier #182 service create RPC still validates an explicit finite future hold <=start. No timer alone frees a bound/uncertain allocation. |
| `inspect_launch_checkout`, `read_launch_delivery` | Required reservation UUID; service-only, null if unknown. First returns bounded provider/work projection; second returns initial encrypted envelope plus stored recipient/locale. Neither is an email-authorized HTTP lookup. Envelope purpose is delivery; it cannot substitute for an access capability. #189 owns renewed delivery material and sending. No raw secret, envelope or worker claim reaches founder lists or guest status. |
| `claim_launch_checkout` | Optional target UUID, absent/null means queue selection. SKIP LOCKED claims only pending due/unleased items; a targeted authenticated resume can poll before next-run time. Fixed 120-second lease, fresh claim UUID, monotonic count. `start_launch_checkout_request(id,claim)` requires current unexpired claim and persists first-call time and its `first_request_claim` UUID atomically once. Earlier claims that never started a provider request do not prevent definitive rejection; existing request times with unknown/null claim proof are never backfilled. |
| `finish_launch_checkout` | Required reservation/claim UUIDs and state string pending/done/review_needed; optional null error token `[A-Za-z0-9_.-]{1,80}`. Stale/expired claims refuse. Uncertain pending work is scheduled >=30 seconds later; healthy open sessions wait until expiration, with cancellation/confirmation bypassing that delay. No free-text provider errors, emails or secrets persisted. |
| `reject_launch_checkout_creation` | Required reservation/current claim and Stripe `req_` + 1–240 alphanumeric evidence. Current claim must equal the recorded `first_request_claim`, with a live lease and request-start time, no bound session and payment still pending. Earlier claims before any provider request do not disqualify this claim; historical null claim proof and ambiguous retries cannot release. Caller may assert only a definite first, unretried Stripe 400 input rejection for `expires_at`; never a timeout, replay error or empty listing. SQL records unpaid evidence and revokes arrival access atomically. Ordinary hold release still needs the bound session's verified terminal-unpaid state. |
| `admin_retry_launch_checkout` | Founder-only UUID plus required trimmed 1–500-code-point verification note. Requeues review-needed work and audits the note without changing provider identity/first-call time or bypassing the replay horizon. Founder detail adds work state, counts/timestamps, safe error code and account binding only. |
| `admin_expire_launch_hold` (#365) | Founder-only reservation UUID plus required trimmed 1–500-code-point note; refused for non-founders, service role, unknown reservations and any reservation not in `holding`. Records one audited expiry request and makes the Checkout work due now; repeated calls change nothing. It never releases capacity itself: the worker expires the open Stripe session and the existing verified terminal-unpaid path releases the place, so a payment already in flight still confirms. The guest route stops returning a payment URL once requested. |
| Stripe Checkout create/retrieve | API `2026-09-30.endive`; stable reservation-based idempotency key, original amount/currency/email/locale/expiration/origin and versioned metadata. Card-only allowed-method filter, Adaptive Pricing false, `wallet_options.link.display=never` to exclude Link's bank/financing offers; Apple Pay/Google Pay remain eligible. No delayed methods or recovered Checkout. Validate session identity, mode, `livemode` equal to the configured Stripe mode (#408), exact metadata, exact amount/currency/method and expiration <=start. Verify full succeeded PaymentIntent of the configured Stripe mode and matching metadata before `record_launch_payment`. An expired session with an in-flight attached intent remains held. |
| Stripe account charge eligibility | Retrieved `charges_enabled` must be boolean `true` and `capabilities.card_payments` exactly `active` only before a Checkout creation/replay call that could create a session. Missing/inactive capability or disabled charges keeps the attempt pending with `stripe_cards_unavailable`, without recording a new provider-request timestamp or releasing capacity. Shared initialization still retrieves/binds the account ID; session retrieval, expiry, payment reconciliation and refund execution/recovery continue independently of these flags. Stripe's actual refund API result remains authoritative. |
| Stripe retry/list input | SDK timeout 15,000 ms; automatic SDK retries off. List within the attempt's creation/payment window, 100 per page, max 1000 results; incomplete/duplicate/mismatched evidence requires review. Same create parameters/key may replay only <23 elapsed hours from durable first request. Beyond that, retrieval/list may recover an object; absence never permits another operation or capacity release. |
| `/webhook` | Raw stream <=262,144 bytes; signature header required <=4096 chars, configured whsec secret, SDK HMAC verification and 300-second timestamp tolerance before parsing/DB effects. Direct-account events whose boolean `livemode` equals the configured Stripe mode only (live on Production, test elsewhere); an event of the other mode, or without the flag, returns 503 before any database or provider call. Accepted Checkout completed/expired/async success/failure events require integration metadata and strict UUID. Unsupported/unrelated events are acknowledged without booking effects. Current authenticated Stripe retrieval is authoritative, not the event snapshot or ordering. Invalid input/signature returns 400/413; failed reconciliation returns 503 for provider retry. |
| Refund claim/provider result | Existing #182 amount/currency/claim/operation contracts unchanged; claim also returns durable operation first-request time and checkout account. New operation clocks are inserted once per operation UUID. Retrieve known provider refund or finish list by PaymentIntent before uncertain replay, with 100/page and 1000 cap. Verify original payment, exact full amount/currency, obligation and operation metadata, immutable provider ID. Pending/failed/canceled/succeeded/requires_action map to pending/failed/failed/succeeded/review_needed. Unknown manual refunds require review. No replay >=23 hours without a found object; only existing audited replacement contract can mint a new operation after terminal failure. |
| `POST /process` | Constant-time exact `Bearer <LAUNCH_WORKER_SECRET>` check. Required JSON `{limit}` <=1024 streamed bytes; integer 1–10, no extras/coercion/clamping. Unauthorized 401, malformed/oversized 400/413, interrupted processing 503. Separate checkout/refund progress within a 40-second start budget and 60-second route allowance; persistent leases survive interruption. `maintain_launch_checkout()` takes no arguments and finalizes at most 100 ended nights plus stale rate buckets. |
| Runtime secrets/config | `STRIPE_MODE` (#408) required, exactly `test` or `live`, no trimming or case folding; `live` is accepted only when `VERCEL_ENV` is exactly `production` and `test` only when it is not. Missing, unknown or contradictory values throw before any Stripe client exists (`stripe_mode_unconfigured` / `stripe_mode_mismatch`), so checkout, worker, webhook and refund recovery answer their generic 503. `STRIPE_SECRET_KEY` server-only and must begin `sk_<mode>_`; a key of the other mode, a restricted or publishable key fails closed (`stripe_key_mode_mismatch`). Every retrieved Checkout session, PaymentIntent (paid, expired and founder recovery paths) and webhook event must carry a boolean `livemode` equal to the configured mode; anything else is an evidence mismatch. `STRIPE_WEBHOOK_SECRET` whsec_; `LAUNCH_SECRET_KEY` and `LAUNCH_WORKER_SECRET` exactly 64 lowercase hex, never public env variables. `LAUNCH_SITE_ORIGIN` exact canonical HTTPS origin, no path/query/userinfo/trailing slash; local HTTP allowed only localhost:3000 / 127.0.0.1:3000. AES key loss/rotation requires explicit recovery/migration, not silent regeneration. |
| Vault schedule input | Private dispatcher uses `launch_worker_url` (HTTPS host plus exact `/api/launch/process`), `launch_worker_secret` (64 lowercase hex), optional nonpublic preview bypass header. Absent URL/secret yields no request; malformed values refuse. Cron every minute, fixed `{limit:5}`, HTTP timeout 55,000 ms. Schedule and protected-preview Vault configuration authorized and applied. Actual scheduled HTTP dispatch and full refunds verified. |
| Opt-in sandbox CLI | `LAUNCH_SANDBOX_TEST=1` required; `STRIPE_MODE=test` and an `sk_test_` key only, checked by the script itself before the shared guard. Optional `LAUNCH_SANDBOX_FAULTS=1` simulates response loss after real Stripe effects; `LAUNCH_SANDBOX_WEBHOOK=1` and local `STRIPE_CLI_PATH` enable real signed forwarding. CLI key goes through environment, never process arguments/logged secrets. Synthetic recipients, ephemeral local SQL, session cleanup and listener shutdown. No shared DB writes or live payments. |

Coverage: `test:launch-reservations`, `test:launch-stripe`,
`test:launch-concurrency`, `test:launch-http` and opt-in `test:launch-sandbox`.
The deterministic tests run in the existing logic/concurrency gates; isolated HTTP
checks run after the existing CI build. Sandbox tests never run automatically.
Actual EUR/USD Checkout payments/refunds and a real signed local webhook passed.
Shared post-migration checks passed for RPC grants/RLS, cutoff definitions, the
inert dispatcher, rolled-back authorization/rate-boundary tests and read-only
PostgREST service access/anonymous denial. MCP types were reconciled; advisors
have no ERRORs, with only three expected private-table notices and one guarded
founder-RPC warning added. The protected preview then passed real EUR/USD card
payments, automatic signed webhooks, duplicate delivery, guest isolation, cutoff
refusal, price injection refusal, browser return and cron-driven full refunds
(including a payment after cancellation). Inspected mobile/desktop hosted Checkout
and the JSON handoff; Link offers discovered there prompted an explicit disable.
Physical-device wallets, the #184 participant UI, final hosted review coverage,
production fees/timing and live payments remain unverified. See the policy integration section
for the exact evidence and downstream ownership boundaries.

Final delivery validation: [GitHub run 37639653605](https://github.com/getamourette/amourette-webapp/actions/runs/37639653605)
passed lint, the complete logic suite, PostgreSQL concurrency, build and isolated
production Next HTTP contracts on `cc395f543fcee571a33b716032d269414efa7eca`, against
base `466bb61774a6962ac105e1974df9b18f5c079ba0`. Its `CI evidence v1` records full
scope with browser execution false. The temporary October 12 browser exemption
applies to final review; this does not establish full Playwright coverage. Later
allowlisted documentation-only changes may reuse that exact application evidence.
The preview-stage report's outstanding GitHub gate is superseded by this result;
physical wallets, #184 UI and production activation remain outstanding.

### Launch reservation database contracts (#182, 2026-10-07)

Migration `20261007000001_launch_reservations.sql` was applied with explicit approval
on 2026-10-07 as remote version `20261007095253` (`launch_reservations`).
All entries below describe SQL commands, not deployed HTTP routes. No new Next.js
input, URL handler, browser storage, provider webhook or email sender is shipped.
See [the policy's database contract](../launch-reservation-policy.md#local-database-foundation--182-2026-10-07)
for access/delivery ownership and transition semantics. MCP-generated types were
reconciled for all 25 public commands, preserving SQL-nullable inputs; remote
security advisors and role/grant checks were completed as detailed below.

| Boundary | Runtime contract and normalization | Enforcement / feedback |
|---|---|---|
| IDs and scope | PostgreSQL UUID for night, reservation/request and claim/refund IDs; required for writes, no trimming/coercion. New purchase UUID is also the retry identity. Waitlist/audit cursor is int8, non-null ≥0, default 0; booking cursor is optional UUID/null. | SQL argument parsing, lookup and foreign keys; unavailable/invalid IDs reject before mutation. Founder read of an unknown reservation returns null; unknown/empty list scope returns an empty array. Lists are capped at 100 and never expose secrets. |
| `admin_configure_launch_event` | Required existing night; finite timestamptz opening strictly before scheduled start, not in the past for initial configuration; int4 quota 1–100000 places; int4 deposit 1–99999999 minor units; currency exactly lowercase `eur` or `usd`; policy version 1–80 ASCII letters/digits/`.`/`_`/`-`. No currency conversion or string normalization. | Founder allowlist precedes effects. CHECKs, freeze trigger, night lock and allocation count; quota cannot fall below holds + confirmations. Existing registration opening, price, currency, policy version and night schedule freeze at opening; venue association is fixed. Invalid/frozen/full errors leave existing configuration intact. |
| Contact email | Required text, raw maximum 16384 UTF-8 bytes; Unicode boundary whitespace trimming, then lowercase ASCII under C collation; normalized maximum 254 bytes, local part ≤64, dot-separated valid domain labels. ASCII only, no alias/dot/plus collapsing. Reuses `private.valid_marketing_email` syntax only. | Command validator plus normalized durable CHECK; partial active email/night unique index. Different emails remain a known identity limitation. Browser/HTTP layer must never expose existing reservation details from a typed address. |
| First name / locale | Name required, raw ≤16384 bytes, trimmed 1–30 Unicode code points, no case or Unicode normalization. Locale required and exactly `en`, `fr` or `es`, no trimming. | Database validators/CHECKs; invalid input rejects rather than truncates. Name supports manual identification but is not an authorization credential. No matching profile is created. |
| `create_launch_reservation` | Required IDs, contacts, exact configured policy-version text, boolean late acknowledgement, finite hold-until timestamptz strictly after locked database wall time and ≤event start, plus two independent secrets. Policy argument represents explicit accepted conditions; server records acceptance time. Late acknowledgement must be true only when the inclusive 48-hour deadline has passed. | Registration `[opening,start)`, nonterminal event, capacity and email checked under the night lock. Request UUID replay requires the same normalized payload/deadline and current original credentials; conflicting reuse fails. Existing active email under a new UUID yields only `{access_required:true}` internally. No second allocation. Future HTTP UI preserves rejected drafts and maps policy/late/full/closed/access errors; endpoints remain unbuilt. |
| Secrets / guest access | Required exact 64 lowercase hexadecimal characters encoding 32 CSPRNG bytes; no trimming, case conversion or Unicode changes. Initial management and arrival secrets must differ; only SHA-256 digests persist. Management expires 24 hours after the reserved night closes, and at least 24 hours after issue/renewal (#476). | Private credential table, strict format, management proof plus expiry inside read/cancel commands. Arrival token cannot authorize management. Wrong/expired/missing proof refuses. RLS + explicit revoked grants keep tables inaccessible even to service clients; only designated SECURITY DEFINER RPCs may act. |
| Recovery / support correction | Delivery lookup: required night UUID and validated email. Renewal: required reservation UUID plus freshly generated secret; identical-secret replay has no additional effect. Founder correction: paid reservation UUID, validated new email, trimmed required note 1–500 code points (raw ≤16384 bytes). | Service-only lookup/renewal return information solely to the delivery backend; send to stored address and return generic HTTP acknowledgement, never the secret. Founder correction verifies paid record, respects active-email uniqueness, expires management access and audits note; QR remains valid. Future endpoints own anti-enumeration, rate limits, private caching and explicit-confirmation protections. |
| `bind_launch_checkout` / `release_launch_hold` | Required reservation UUID; provider Checkout and terminal-unpaid evidence identifiers are non-null ASCII `[A-Za-z0-9_]`, 1–255 characters, exact matching, no trimming. No secret, card details or arbitrary provider JSON accepted. | Binding is immutable/idempotent and remains possible after cancellation to reconcile a provider creation already in flight. It never revives the booking. Release requires the bound Checkout and trusted provider evidence asserted by #185; local expiry/browser return is insufficient. Holds count until an explicit safe terminal transition. Incorrect references reject before any release. |
| `record_launch_payment` | Required reservation, bound Checkout and payment identifiers with the same 1–255 ASCII contract; int4 amount and exact lowercase currency must equal immutable attempt values. No client timestamp. | Service-only evidence boundary; #185 must verify signatures/provider object identity before calling. Exact success replay returns current state; mismatched charge/price/currency rejects. Payment IDs are unique. Late success never revives released capacity; it records payment and queues the full refund. |
| Participant cancellation | Required UUID and valid current management secret; no caller clock or refund flag. Server captures one wall-clock instant after locking. | Cancellation at or before `start - 48 hours` is refundable; later cancellation retains paid deposit. Cancellation after end or verified arrival rejects. Terminal replay is harmless. State change, capacity release, QR revocation and eligible refund queue are atomic; rebooking does not rewrite prior history. |
| Arrival / no-show | Founder arrival: required UUID, exact `qr` or `manual` method. Optional note trimmed to null when blank for QR; required 1–500 code points for manual (raw ≤16384 bytes). No-show: service-only night UUID, no caller clock. | Arrival requires confirmed booking and `[start,end)` with no terminal cancellation; database timestamp and founder ID recorded. Repetition preserves first arrival and refund. No-show only at/after end; never overwrites verified arrival. Both are separate from venue admission and public presence. |
| Organizer / exception | Founder cancellation reason exactly `cancelled` or `postponed`; exception/retry note required trimmed 1–500 code points, raw ≤16384 bytes, no Unicode/case normalization. | Founder check; cancellation final, all outstanding paid deposits queued once. Exceptional refund requires paid record. Existing room terminal cancellation invokes booking cleanup, but scheduled end preserves financial records. Night deletion is restricted by FK. |
| Waitlist | Required night, normalized email and locale as above; manual status exactly `waiting`, `contacted` or `closed`, required int8 row ID. List kind exactly `waitlist` or `audit`. | Join only while registration is open and full; unique email/night preserves signup ordering on retries. Founder-only status/list commands; ID ordering and cursor pagination. No payment, marketing subscription or automatic place allocation. |
| Refund claims | Optional int4 lease seconds, default 60, non-null 10–300. No caller-supplied payment amount/key. Server chooses at most one queue item, random claim UUID, lease instant and increasing attempt count. | `SKIP LOCKED` excludes concurrent claims; expired pending work is reconcilable. Returned `operation_id` UUID is the provider idempotency key for that operation; later claims of it require external reconciliation first. Refund UUID continues to identify one financial obligation; claim UUID fences the worker. No work returns null. |
| Refund completion / retry | Required refund and claim UUIDs; outcome exactly `pending`, `succeeded`, `failed` or `review_needed`. Optional provider-refund reference null or 1–255 ASCII `[A-Za-z0-9_]`, required for success; once present cannot change or be omitted within that operation. Optional error is null or 1–80 ASCII letters/digits/`_`/`.`/`-`, not an exception dump. Retry requires founder verification note. | Current unexpired claim only; duplicate outcome has no extra effects; success can change to failed only through verified #187 provider observation. Full immutable amount/currency must equal the paid deposit. Failed/review outcomes may be requeued for reconciliation, retaining operation identity/key and provider reference. A verified terminal failure needs the separate replacement command below. No duplicate refund intent is possible. |
| Verified failed-refund replacement | `admin_replace_failed_launch_refund`: required refund UUID, inspected operation UUID, exact failed provider ID and evidence reference (each 1–255 ASCII `[A-Za-z0-9_]`), required verification note trimmed to 1–500 Unicode code points, raw ≤16384 bytes. No UUID/reference trimming or normalization. | Founder-only; locked current state must be `failed` with that exact operation/provider. Founder attests terminal failure, returned funds and eligibility for a new provider operation. Snapshot, evidence, note and actor are retained; new operation UUID/key, no provider ID or worker claim, zero claims for the new operation. Repeated identical old approval is a no-op; stale/conflicting, uncertain/pending/succeeded, missing-evidence and unauthorized inputs refuse without mutation. Full amount, currency and obligation UUID stay fixed. Private registry uniquely binds provider IDs across current and historical attempts. Founder detail exposes archived failure snapshots with worker claim IDs removed. |

Database table/state constraints and direct-write refusal complement RPC checks.
All new tables enable RLS with no direct client policies/grants; `anon` has no
command execution and `authenticated` has only founder-checking command grants.
Service RPCs are backend boundaries, never public visitor endpoints. Private
helpers have no client/service execution grants. Audit entries contain bounded
operational metadata, no raw capabilities or arbitrary webhook payloads.

Tests: `test:launch-reservations` executes the migration in isolated PGlite;
`test:launch-concurrency` exercises actual PostgreSQL 17 locks on loopback and is
also integrated into the existing PostgreSQL CI gate. The current night-report
suite loads this migration alongside the production report/lifecycle migration
to verify booking/refund survival while ephemeral interactions are purged.
These do not establish hosted Auth/PostgREST, Stripe, HTTP recovery, email delivery
or Vercel behavior.

Separate deployment verification on 2026-10-07 confirmed all nine private tables
have RLS and no direct CRUD grants to application roles, and all new function
grants match their documented boundaries. Rolled-back remote SQL role checks
confirmed founder access, nonfounder read/refund-replacement denial, anonymous
execution denial and service-only lookup. No event was configured or test data
retained. Security advisors added nine private-table/no-policy INFO findings and
twelve authenticated SECURITY DEFINER WARN findings, consistent with the guarded
command design; no new anonymous execution finding. Existing unrelated findings
remain. Generated types passed TypeScript checking; no long suite was repeated.

Delivery follow-up: with explicit approval to run the hosted gate, PR #307's
[CI run 37604745057](https://github.com/getamourette/amourette-webapp/actions/runs/37604745057)
passed lint, the full logic suite, PostgreSQL 17 transaction ordering and build
on commit `d8254ee6959c7903f2b7fa216f9f7658a2473630`. Browser tests were not run;
the existing sprint exception permits their automatic deferral through October 11.
Documentation-only follow-up and promotion use verified CI reuse where available.

### Public legal navigation (#292, 2026-10-06)

| Input | Runtime contract and normalization | Enforcement and feedback |
|---|---|---|
| `/legal?lang=` and `/terms?lang=` | Optional scalar string, exactly `en`, `fr` or `es` (two lowercase ASCII characters). No trimming, coercion or case conversion. Missing, empty, unknown, padded and repeated/array values fall back to English. Other query values are ignored; no units apply. | Server page and metadata call the same `legalLocale` guard before dictionary lookup. Explicit URL locale overrides browser preferences. Public server-rendered text requires no sign-in, JavaScript or database access. |
| Legal navigation destinations | Fixed route names and supported locale only; no user-supplied redirect. Landing/profile links use the existing locale. Profile links open a new tab with `noopener noreferrer` and a localized accessible explanation. | Reading legal copy preserves unsaved profile edits and performs no acceptance, consent or profile mutation. `tests/onboarding/legal-pages.spec.ts` covers malformed locales, public reading, language/cross-document links, narrow layout, keyboard focus and unsaved edits. |

Preview publication does not capture terms acceptance. #184 owns registration
acceptance; existing matching and announcement consents are unchanged.

### Public privacy navigation (#299, 2026-10-06)

| Input | Runtime contract and normalization | Enforcement and feedback |
|---|---|---|
| `/privacy?lang=` | Optional scalar string, exactly `en`, `fr` or `es` (two lowercase ASCII characters). No trimming or case conversion. Absent, empty, unknown, whitespace-padded and repeated/array values fall back to English. No numeric bound or unit applies. Other query parameters are ignored. | Server page and metadata use the same guarded locale before dictionary access. The URL takes precedence over browser preferences, making links readable without JavaScript or a session. An unsupported locale renders the complete English policy with language links. Locale selection adds no database, Auth or storage effect; the existing root layout's client session synchronization remains separate. |
| Privacy links and section fragments | Application-generated `/privacy?lang=<validated locale>`; fixed section IDs from the policy dictionary. No return URL, email address, unsubscribe token or participant identifier is copied. Unknown fragments cause no command. | Landing, matching information, email preferences and unsubscribe links supply their displayed locale. Unsubscribe navigation retains the page's no-referrer policy and marks the policy link `noreferrer`; loading information never submits unsubscribe or changes matching consent. |

The fixed CNIL external link was removed in the international-copy update; no
replacement URL or user input is introduced.

The page contains launch-facing copy; internal release status stays in PR #300
and the framework inventory. Indexing remains disabled until production
reconciliation is complete. The new public information does not change the
`matching-v1-draft` checkbox or its evidence contract. Browser coverage is in
`tests/onboarding/privacy-policy.spec.ts` and the existing matching-consent UI suite.

### Moderated first names and bios (#236, 2026-10-01)

The founder-authorized migration `20261001000001_profile_text_moderation.sql`
was applied as remote version `20261002002836` after draft CI passed. Generated
types were reconciled, retaining SQL nullability and trigger-enforced contracts
that the generator cannot infer. Security advisors and effective grants were
checked; the real Supabase and focused Vercel regressions passed. Full hosted
run `36947171515` then passed all 98 Chromium-mobile tests with `full true`
evidence at `a4009d2` against base `05a6ac8`. The founder subsequently confirmed
manual chat bio removal, message sending in both directions and phone keyboard
usability. The photo-review label fix is published at `3a2b928`; its focused
regression passed on that commit's Vercel preview at desktop and 320px widths,
with agent screenshot inspection and no shared fixture accounts/writes. Fresh
full hosted run `37062291661` passed 97 browser cases but failed the existing
cancelled-night re-entry/profile-preview journey. All text moderation cases and
lint/logic/PostgreSQL concurrency/build passed. The PR remained draft during
investigation; its focused local reproduction passed without changing
the assertion or application code. After renewed founder direction to finish,
fresh full run `37064720090` passed all 98 Chromium-mobile cases (no failures or
skips), plus lint/logic/PostgreSQL concurrency/build, at
`8b6ee1de1d52e8fee01c3176dcd40f0498abfc97` against base
`05a6ac8ad6a95c9dbb122375cdae5095c426f877`. Its successful `CI evidence v1 ...
full true` job supplies current coverage of the admin-label fix. The prior failure's
cause remains unestablished; neither its assertion nor application code was
changed to obtain the successful result. Delivery may now proceed through the
verified ready-event gate; merging remains founder-gated.

| Input / state | Runtime contract and enforcement | Feedback / coverage |
|---|---|---|
| Published `profiles.first_name` | PostgreSQL text or null. Present names remain trimmed, required nonempty at creation, 1–30 Unicode code points, with the existing 16,384-byte raw cap and no case/Unicode normalization. Null represents a moderation-hidden name, never incomplete onboarding. Only an unforgeable private transaction authorization may clear it; only #229's exact approved request may replace it. The current normalizer and durable constraints enforce the contract, including privileged auxiliary writes. | All participant reads return null for rejected names; localized neutral labels contain no rejected-name fallback. Discovery and like writes use the same eligibility predicate. Existing matches retain authorization. |
| Published `profiles.bio` | Existing optional trimmed text/null contract, 300 code points, remains. Rejection writes null. While correction is required, any changed direct bio write is denied unless issued by exact approval. An unchanged null write does not clear the requirement. Ordinary editing resumes after approval; preference consent/cooldown state is independent. | SQL covers direct participant and privileged bypasses, bio-only discovery, independent restrictions and consent withdrawal. |
| `require_profile_text_correction` | Non-null profile UUID, field exactly `first_name` or `bio`, inspected opaque revision UUID, reason exactly `sexual`, `hateful`, `harassment`, `misleading_identity` or `inappropriate`. Optional night/report UUIDs are mutually exclusive; no trimming/coercion of command values. Founder role plus an actual participant-night, reported-party or existing correction context is required. Missing, malformed, unknown, stale or already-restricted inputs fail before effects. Profile locks follow the existing eligibility barrier; publication, request cancellation and metadata event commit atomically. | Founder must explicitly reload/reinspect after a failed or uncertain decision. SQL checks authorization, reason/field/null refusals, rollback and stale inspected values; PostgreSQL concurrency cases cover participant edits racing rejection. |
| `submit_bio_correction` | Owner inferred only from Auth. Non-null request UUID and inspected revision UUID; proposed text is string/null, at most 16,384 bytes before trimming and 300 code points after boundary trimming. No Unicode normalization/case folding. Blank normalizes to null and **still requires approval**. One immutable pending request per owner. Identical request-ID/value replay returns that receipt; different values/owners fail. No extra cooldown or quota. | Draft survives failed submission. UI counts code points, with no HTML `maxLength`. Tests cover 300/301 emoji, raw padding limits, cancellation, retries, rejection and approval of empty proposals. |
| Bio cancellation/decision | Non-null exact request UUID. Only its owner may cancel; only a founder may decide `approved` or `rejected`. Final decisions are immutable and replay returns the existing outcome. Approval must match the current correction requirement and publishes only the stored proposal. | Old decisions cannot approve a newer submission or clear any other field, photo restriction or night exclusion. |
| Existing #229 name requests | Existing request text/UUID/approval/notice contract remains. Requests created during a correction are privately bound to its requirement UUID. Starting moderation cancels any preexisting pending voluntary request, so an old review cannot clear the new restriction. The normal voluntary pending request continues to leave an acceptable current name visible. | Existing-chat notice is emitted by the reused approval transaction, without moderation context. SQL and browser regressions retain normal name editing behavior. |
| Owner correction response | Zero-argument authenticated RPC returns only own field, opaque revision, required boolean, standardized reason or null, latest applicable request UUID/text/status or null. Status is `pending`, `approved`, `rejected` or `cancelled`. No actor/report/reporter metadata. Reuse private content-free #195 signals; no new browser storage format or Realtime payload is introduced. | EN/FR/ES status/error/pending/correction feedback, foreground/reconnect recovery and superseded-read protection. |
| Founder reviews/history | Optional profile/night/report UUID filters, checked in the database. Default queue contains unresolved requirements only; explicit historical access requires a legitimate review/correction context. Review responses contain only identity and the two text fields/submissions; history contains field, request reference, action, actor, timestamp and reason. No preferences, contacts, messages or report evidence. Private tables have no participant/service-role grants and are not in Realtime. | Negative SQL authorization tests and real Supabase regression passed after the approved migration. Broader existing founder-profile policy cleanup remains #235. |
| Founder photo-review identity | `admin_photo_queue` and `admin_photo_framing` return the existing published first name as string/null under their founder authorization. Null is a moderation-hidden name; these projections do not recover rejected text. Client types retain that nullability. No new argument or normalization. | The review-list button and modal heading use “Participant” when the name is null. The scoped-review browser regression covers both labels and preserves the authorized night requirement for text actions. |

Rejected text is held only as active correction state, cleared when that correction
is approved; action events contain no copied text. No retention duration, automatic
sanction, appeal channel or private-message inspection is introduced. #234 owns
coordinated audit retention/deletion policy; its photo-specific duration is not
applied to text corrections.

### Unified profile review (#294, 2026-10-03)

Prepared on `feature/unified-profile-review` after updating from merged #291's
`origin/main` (`addeb48`). Migration `20261003000001_unified_profile_review.sql`
was applied with Aymane's explicit approval as remote version `20261003212714`.
RPC typings were reconciled with MCP-generated types, retaining existing manual
nullability and trigger refinements. Missing RPCs retain the
existing #236 screens only for an environment without this migration. Reporting RPCs, report data, report
actions and sanctions retain their existing contracts.

| Input / state | Runtime contract and enforcement | Feedback / coverage |
|---|---|---|
| Venue/filter/page query | `admin_profile_reviews` requires an existing non-null venue UUID and founder authorization. Filter is exactly `needs_review`, `awaiting_changes`, `approved`, or `all` (default `needs_review`); offset is a non-null integer 0–2147483647 (default 0); limit is a non-null integer 1–50 (default 40). No text trimming/coercion. The UI requests one profile per page. Profiles are associated through actual presence/night/venue records, including historical associations; no arbitrary directory lookup. | Wrong types, nulls, unknown enums, bounds and unauthorized access fail before effects. Switching venues clears the inspected profile and counts together. Counts cover the whole authorized venue rather than the returned page. |
| Atomic founder decisions | `approve_profile_review` and `request_profile_corrections` require non-null profile, venue and exact inspected revision UUIDs. The revision combines the cycle, text revisions, pending request identifiers and photo revision. Founder and venue scope are rechecked under the shared eligibility barrier and profile lock. Approval requires Needs review; correction requests also permit Approved, never Awaiting changes. | `PT409` means the inspected submission changed; no partial publication occurs. Unknown/network outcomes lock decisions until explicit rereview. Background count refresh never replaces an inspected snapshot. Client refs refuse duplicate gestures. |
| Voluntary replacement rejection (#340, 2026-10-23) | `reject_profile_photo_replacement(p_profile uuid, p_venue uuid, p_revision uuid, p_reason text)` requires all four arguments, no defaults or nulls. UUID syntax is enforced by the RPC/PostgreSQL type boundary; profile and venue must have an authorized presence association. Reason is exactly `face_unclear`, `multiple_people`, `not_person`, `sexual`, or `violent` (6–15 ASCII characters); no trimming, case folding, Unicode normalization or free text. Authorization runs first, then argument/reason validation, the shared eligibility barrier, profile row lock and authorization recheck. Exact snapshot revision, Needs review and a pending replacement over an approved displayed photo without photo correction are required. The foundation rejects only that pending version; a resulting correction flag rolls back the transaction. Execute is granted only to `authenticated`, with founder authorization inside the function. | `42501` denies unauthorized access; `22023` rejects null revision/reason and invalid presets; unauthorized/null profile or venue fails the first authorization guard. Malformed UUID transport is rejected before entry. `PT409` requests explicit reload/rereview; other/network failures lock decisions until reload. The reason select uses the same presets. Existing owner photo-state invalidation and `PhotoDecisionNotice` deliver the rejection without a new correction/hold. Full text approval removes the item from Needs review; outstanding text keeps it there. Covered by parser/isolated SQL tests and the added shared-schema replacement journey/refusal tests. |
| Photo-decision receipt (#340 UI follow-up, 2026-10-23) | Optional `localStorage` key `photo-decision-seen:<profile UUID>` replaces the separate `photo-approval-seen:` and `photo-rejection-dismissed:` keys. Value is the exact base-10 string of the authorized `photo_state.revision` (nonnegative safe integer, 1–16 ASCII digits, revision count rather than time). One latest revision per profile; no trimming, coercion, case folding or Unicode normalization. Reads use exact equality with the current revision, so absent, empty, malformed, oversized or different values count as unseen. The writer stores only the current revision when an approval/replacement rejection is first displayed on home or in the room, never from the editor. Legacy keys are no longer read/written; a pre-cutover decision can therefore appear once again. | A matching receipt suppresses the decision notice across navigation/reloads on that origin. It grants no authorization and never alters profile/photo state. Storage read/write exceptions are tolerated; local visibility state prevents a dismissed notice reopening within the same mounted revision, but persistence across remounts/reloads cannot be guaranteed without storage. The editor's non-dismissible rejection line is derived from server state, independent of the receipt, and disappears when a new submission is pending. Controlled browser checks cover cross-surface consumption, new revisions, missing/malformed receipt, storage failure, dismissal/reload and editor persistence. |

| Correction fields/reasons | Required JSONB array of 1–3 unique objects, exactly the string keys `field` and `reason`; serialized JSONB at most 2048 bytes. Fields: `first_name`, `bio`, `photo`. Text reasons: `sexual`, `hateful`, `harassment`, `misleading_identity`, `inappropriate`. Photo reasons: `face_unclear`, `multiple_people`, `not_person`, `sexual`, `violent`. Exact case, no trimming/coercion, free text, extras or duplicate fields. The RPC uses strict validation; the private table additionally permits `legacy_unknown` for photo only, to adopt historical requests with no saved reason. This marker cannot be selected or submitted in a new request. | Empty/malformed/wrong-field reasons fail atomically. One cycle stores all selected fields/reasons, one notification and the original content. All seven combinations and refusal of `legacy_unknown` in new commands are executed on the actual isolated migration. |
| Review response | Runtime JSON checks require matching venue/filter/offset; UUID identifiers/revision; nullable name ≤30 and bio ≤300 Unicode code points; nullable photo path nonempty ≤2048 UTF-16 units without control characters; exact status; parseable timestamp string ≤64 units; literal boolean resubmission and required literal boolean `photoReplacement`; required nullable `currentPhotoPath` follows the same photo-path bounds (nonempty, ≤2048 UTF-16 units, no U+0000–U+001F, no normalization) and must be non-null when `photoReplacement` is true. The snapshot returns the displayed path only for a pending replacement over an approved photo without photo correction, otherwise null; unique changed/approved field arrays ≤3; optional original context with valid corrections. Counts are nonnegative safe integers and sum to All. The private Storage authorization remains authoritative for bytes. | Malformed or mismatched responses never enable decisions. Only identity/content enters the display; no preferences, contacts or messages. `inspectionId` is a local remount key, never a server authorization token. |
| Historical missing photo reason | Only existing null photo reasons are backfilled as the exact output marker `legacy_unknown`. Runtime response parsing permits it only for photo; nulls and the marker on text fields remain invalid. Owners are asked to choose a new picture and told the original reason is unavailable. No historical audit, photo decision or restriction is removed. | The historical cycle remains Awaiting changes until all requested edits and explicit submission, then hidden until complete approval. Isolated SQL verifies later report corrections retain it. No preset violation is invented. |
| Owner response and submission | Zero-argument `my_profile_review` infers authenticated owner; returns null without a cycle, otherwise own UUIDs, status, validated fields/reasons, unique updated fields and literal readiness/notification booleans. `submit_profile_review` requires exact non-null revision UUID and all requested fields actually changed. Redaction/cancellation is not an edit. Required text needs a valid pending proposal; photo needs an eligible updated version. Explicit submit records that exact revision; subsequent edits invalidate submission. | Partial updates never requeue. Save name/bio controls stage #236 proposals; the separate localized Submit for review action requeues the complete profile. Repeat submission of the same revision is idempotent. Discovery remains held through resubmission until full approval; account editing and existing chat access remain. |
| Notification receipt | `acknowledge_profile_correction` requires non-null active request UUID for the authenticated owner. One durable `notification_seen` boolean per cycle; acknowledgment preserves the prompt and does not alter the submitted content revision. No new localStorage or Realtime payload. Existing content-free participant signals plus bounded polling refresh the owner state. | One consolidated EN/FR/ES notice lists fields/reasons. Cross-owner/stale receipts fail; reload does not recreate an acknowledged notice. |
| Direct edit URLs/actions | Existing `/profile?edit=1` and optional validated venue slug remain. Hashes are exactly `#profile-review-first_name`, `#profile-review-bio`, `#profile-review-photo`; unknown hashes do nothing. No query/hash reaches a mutation RPC. Name opens its existing dialog after a safe read; bio retains the explicit focus intent when delayed correction data replaces the ordinary editor; photo navigation focuses the picker, while a direct click can open the file dialog. Existing text/code-point, file/crop and upload limits remain. | Keyboard/focus and 320px controlled browser regressions exercise direct edits, including a held text read. Existing report/chat controls remain reachable. Re-selecting the current admin venue/filter preserves the inspected snapshot. |
| Owner photo refresh ordering | Existing authenticated/RLS-scoped `photo_state` projection and UUID-filtered `photo_versions` query retain their arguments, column types and nullability. A successful current owner-state read publishes its decision/revision immediately. Cached metadata is retained only for the same owner and displayed/pending IDs still referenced by that state; a null/removal clears references immediately. A superseded metadata response cannot publish. Storage authorization still controls every private download. | A delayed metadata read cannot delay a rejection notice or restore a removed picture. Controlled browser coverage holds metadata across a new decision and later removal; the real photo journey retains its byte continuity and denial assertions. |

The founder-authorized cutover is applied as remote migration `20261003212714`.
The approved [full run 37258261406](https://github.com/getamourette/amourette-webapp/actions/runs/37258261406)
executed all 108 browser cases successfully on head
`23e29dbb2fb17bc8edf4c1702fae5645f0ba08b2`, base
`addeb484f9aa8183bf9daa41fac00c06bc448de6`; lint, logic, PostgreSQL 17 and build
also passed. This includes actual shared-schema unified/name/text/photo journeys,
report independence, preference cooldown/access checks and all three new refresh
regressions. Its `CI evidence v1` record is `full true`. This proves the executed
Git inputs and coverage, not permanent external-service or schema immutability.
The new confirmation states are now visually inspected on the deployed preview:
eight focused mobile/desktop cases pass, including the three refresh regressions
and EN/FR/ES layouts. Two additional controlled deployed mobile cases verify
name/bio Save, Submit for review and dismissal at 320×390, with no shared writes.
The agent inspected the resulting screens and control reachability. Reduced-height
browser emulation does not establish native iPhone/Android keyboard behavior;
physical-phone testing has not been claimed. No input contract or executable
repository file changed after the successful full gate.

### Compact corrections and approval return (#298, 2026-10-06)

The founder approved the local HTML reference on October 6. This flow supersedes
#295's field-by-field wizard and separate Ready screen. The HTML supplies visual
and interaction direction only; reasons, ownership, revisions and review status
come from the existing authenticated moderation RPCs. No migration, admin/report
policy, photo-processing rule or voluntary-editing contract changes.

| Input / state | Runtime contract and enforcement | Feedback / coverage |
|---|---|---|
| Rejection notice | Only a validated owner cycle with `awaiting_changes` and durable `notification=true` opens the shared modal. It lists exactly the server-requested fields and their existing localized preset reasons; the historical photo marker keeps its existing unavailable-reason message. One primary Edit my profile action opens the combined form and acknowledges the exact request UUID. Escape/backdrop also acknowledge; pending cycles never show a rejection popup. | Uses the selected EN/FR/ES locale, existing Modal, BrandLogo, night colors/fonts, inputs and pill buttons. No locale selector or simulated/example reasons enter the product. A new request UUID remounts the form and shows its new reasons. |
| Profile entry navigation | The request-time server page resolves query values as strings, using the first occurrence when repeated. Only exact `edit=1` selects editing. Optional `venue` retains existing slug validation before lookup; absent means no supplied destination. Optional `correction` accepts exact `1` (focused return) or `0` (account settings); absent/unknown values retain the focused default. Entry mode and venue identify the mounted owner form, so client navigation from onboarding to correction editing loads current owner data instead of reusing the static onboarding URL. Correction/account toggles within that entry preserve mounted drafts. The correction URL receipt is written only after edit mode loads. | Real mobile browser journeys cover fresh onboarding, moderator rejection and one popup tap into all requested editors, as well as rejection of an existing profile. URL values never authorize a mutation, approval or check-in. |
| Compact correction form | Only requested fields render. First name remains required, 1–30 trimmed Unicode code points; bio remains optional, 0–300, with existing raw caps/NUL/surrogate checks. Photo keeps the JPEG/PNG/WebP byte, crop, round-crop and private Storage contracts. Existing approved fields are never submitted by this form. | All seven combinations, invalid Unicode boundaries, empty bio, crop/upload failure and text/submission failure are covered in controlled browser checks. Failed operations retain mounted edits/photo for retry. Successfully staged proposals reconstruct from authenticated server state after refresh. |
| Combined Send for review | One explicit gesture stages each requested proposal through existing revision/ownership RPCs and the existing photo pipeline, then checks every requested updated field and server readiness before submitting the freshly read revision. Per-field UUID receipts retain lost-response recovery. Partial staging remains unsubmitted; saves alone never imply a submitted cycle. Only a confirmed `needs_review` owner response displays pending review. | No separate Save steps or Ready page. A failed final submission keeps the same form and saved proposals; retry does not duplicate unchanged proposals. Lost submission responses are reconciled against the exact request and submitted revision. |
| Approval return | A successful supported `my_profile_review` response with no remaining correction cycle ends a correction return. Failed, malformed or missing RPCs never authorize navigation. An explicitly opened correction URL can recover approval after reopening; ordinary account-settings URLs retain voluntary editing. The client reads only the owner's latest presence for the supplied valid venue, or the owner's latest presence when none was supplied, selecting night UUID and joined venue slug; runtime UUID/slug validation precedes navigation. No presence creates no room destination. | Full server-confirmed cycle completion returns automatically; remaining/partial cycles stay in the correction flow. Loading/error handling prevents the regular editor from flashing. Existing settings and conversations remain reachable through explicit navigation. |
| Room `reviewNight` URL | Optional exact UUID string, no trimming/coercion, bound to an owner-scoped presence-derived return path. Missing means ordinary venue entry; malformed values fail before entry effects. Present pins the access flow to that exact night, including its safe terminal projection even when a newer night is open. Presence history must contain an active row; absence never calls `check_in` automatically. An explicit rejoin still uses the existing RPC and its access checks. | Expiry, pause, ended presence, absent attendance, newer nights and malformed IDs have browser refusal coverage. Existing night expiry, closure, ejection, visibility and RLS remain authoritative; the URL grants no access. |

The founder reviewed the local screenshots and authorized a WIP preview for phone
testing. Local build, focused lint, isolated review logic/SQL, controlled mobile
states and real Supabase correction/admin regressions passed. Hosted gates and
deployed mobile inspection remain required before Ready for review. No shared
migration application or merge is authorized by this preview request.

### Focused participant corrections (#295, 2026-10-06)

Historical #295 behavior, superseded by #298 above: the approved participant reference replaced the scroll-to-field journey with
requested-field editors, a saved summary and explicit submission. Existing
moderation, discovery, report, photo-processing and voluntary-name contracts
remain authoritative; no schema or new moderation reason is introduced.

| Input / state | Runtime contract and enforcement | Feedback / coverage |
|---|---|---|
| Correction navigation | `/profile?edit=1` opens the active correction cycle by default. Optional `correction` is the exact string `1` (focused flow) or `0` (ordinary account settings); absent/unknown values retain the default focused flow. Existing validated venue slug remains. Legacy hashes accept only the three existing `#profile-review-{field}` values and open a requested editor rather than scroll; an unrequested/unknown field cannot add an editor or command. Navigation is local state/history and never supplies an authorization token. | Server `my_profile_review` fields determine which editors exist. Initial pending/failed review reads show loading/retry before mounting editors, preventing a legacy dialog or unrelated editor from opening early. Account settings and existing chats remain accessible. Saved progress is reconstructed from server updated fields and pending proposals; changing locale preserves mounted drafts. |
| Requested text editor | String draft, required first name (1–30 trimmed Unicode code points), optional bio (0–300); existing raw 16 KiB, NUL/surrogate refusals, boundary trimming and no case/Unicode normalization remain. Counters use trimmed code points; no HTML `maxLength`. Existing submit/cancel RPCs infer owner and enforce durable validation. A fresh owner read must confirm the same active correction request before replacing a proposal. Reopening does not cancel it; saving a different value cancels through the existing RPC then stages a fresh proposal with the new revision. | Refusals/failures keep entered text and show localized retry feedback. A failed replacement can leave that field incomplete and never advances to Ready. Stable UUID receipts recover failed/lost save responses; exact pending value plus server updated-field confirmation is required before advancing. Controlled browser checks cover single/multiple requests, partial return, replacement failure, empty bio and Unicode bounds. |
| Correction photo | Existing JPEG/PNG/WebP file, byte/source/crop/round-crop/revision contracts and real upload pipeline remain. Cropping only prepares a local photo; successful upload plus server updated-field confirmation saves the correction. Current owner metadata/private Storage authorization supplies real images. | Failed uploads retain the selected cropped photo for retry. No mockup customization controls or sample reasons enter the product. Photo-only and multi-field browser cases exercise real crop and upload-client transitions; actual Storage/RLS continuity remains in moderation coverage. |
| Ready and submission | Ready requires the existing validated server readiness and all requested updated fields. No local draft/success flag grants readiness or approval. Final field save never calls submit. Only the summary's explicit Send for review action uses the existing exact revision RPC and duplicate-gesture guard. Awaiting approval comes from the confirmed server status; full founder approval removes the flow. | Localized singular/plural summary and receipt copy distinguish saved/unsubmitted, submitted and approved states. Failed submissions retain the ready summary; lost-success responses reconcile without duplicate commands. Opening the focused cycle acknowledges its existing durable notification once, without a separate interruption. |

### Temporary CI browser policy (2026-10-06)

The CI selector uses runner UTC time (`Date.now()`, milliseconds since Unix epoch)
against the fixed code deadline `2026-10-12T00:00:00Z`. Before that instant, a
non-draft `pull_request` with targeted/full scope is exempt from automatic
browser execution; at or after it the normal scoped requirement returns.
`workflow_dispatch` always requires fresh full browser execution. No request,
environment override, PR label or editable event timestamp supplies this clock
or deadline. The selector emits a fixed single-line `browser_exemption` string
through GitHub job outputs, used only in check summaries, with no coercion or
user-supplied shell content. Tests cover both scope modes, drafts, manual runs,
ordinary exemptions and the exact millisecond expiry boundary. No application
input, database command or participant feedback changes.

### Public privacy contact (#141, 2026-10-06)

Email preferences, public unsubscribe and the existing privacy page use the fixed
`PRIVACY_EMAIL` string in `lib/privacy-contact.ts`. The `mailto:` destination is
exactly `privacy@getamourette.com`, with no subject, body, token, participant
identifier or other request/browser data appended. It is a required code constant,
not an environment override or user input; no normalization or runtime input
validation is needed. Activating the link opens the user's email handler and
does not submit an application command or erase data. Localized copy directs
data-rights requests to this contact and distinguishes them from unsubscribe.
Existing subscription inputs and consent versions remain unchanged.

### Welcome-email reply address (#142 / #202, 2026-09-30)

`RESEND_REPLY_TO_EMAIL` is an optional server-side environment string passed to
Resend as `reply_to`. Missing or empty values use `hello@getamourette.com`; a
nonempty override is passed unchanged, without trimming, coercion, or a local
length limit. Operators must configure a valid mailbox address. Resend enforces
the provider's address-format and size constraints; invalid provider requests
follow the existing failed-delivery policy. The subscription remains saved and
the browser does not receive provider errors or delivery details. The setting
is never accepted from a browser request and does not change consent, recipient
selection, or the sending identity. `test:email-delivery` covers the configured
override/default wiring; actual reply delivery requires a production mailbox test.

### No email input during the night (#617, 2026-11-30)

The live-room popup and the waiting-room and empty-room email cards are removed:
the room no longer renders an email field, reads the owner's subscription, or
calls `/api/email/subscribe`. The sources `room_popup`, `waiting_room` and
`empty_room` stay in the API allowlist and the table CHECK for the existing
records; no screen submits them. The cards that replace them are a fixed link to
`INSTAGRAM_URL` with no input. `scripts/test-email-ui.ts` fails if a room file
reads or submits an email again.

**Booking opt-in (#617).** The booking form adds one optional boolean, the
unticked "next nights" box. It is not part of the reservation command: the browser
sends it nowhere when unticked; when ticked it calls `/api/email/subscribe` with the
booking email, the page locale and the source `reservation`, under that route's
existing email, locale and source validation, and the database accepts only
`reservation-next-nights-v1` for that source (RPC and table CHECK). The call is
bounded to three seconds before Checkout opens; a refusal or timeout is logged and
never blocks the reservation. `scripts/test-launch-survey.mjs` covers the pair
refusals and role restrictions, `tests/reservations/booking.spec.ts` the unticked,
subscribed and refused journeys.

**Next-day survey consent v2 (#617).** The survey's opt-in sentence was reworded,
so `submit_launch_survey` and `subscribe_to_marketing_email` record
`next-day-survey-v2`; the table CHECK keeps `v1` for existing rows.

### Current email consent versions (#142 follow-up, 2026-09-30)

The service-only `subscribe_to_marketing_email` RPC requires an exact, non-null
string version for the given source, without trimming or coercion: `landing`
uses `landing-night-announcements-v2`, `subscription_management` uses
`email-preferences-v2`, and `room_popup`, `waiting_room`, and `empty_room` use
`global-live-night-email-v1`, `next_day_survey` uses `next-day-survey-v2` and
`reservation` uses `reservation-next-nights-v1` (#617). Obsolete, unknown, missing, and mismatched versions
are refused before idempotency checks, subscription writes, or outbox effects.
The existing source/locale allowlists and email bounds remain enforced.

The storage CHECK additionally represents the historical `2026-07-24` landing
and `email-preferences-v1` preference records, without updating their versions.
Participants retain no direct table-write or subscription-RPC permission; only
the authenticated application server can issue a new subscription command.
Old pages must reload to submit current consent. RPC refusal keeps the existing
generic save-failure feedback. SQL regression coverage reads the actual app
version map, exercises every source in EN/FR/ES, and verifies history, one welcome
delivery per new subscription, idempotency, role restrictions, and refusal without
side effects. The migration does not send any real email.
### Matching-preference consent and withdrawal (#281, 2026-09-30)

October 1 integration with #282 preserves private participant revisions and
coalesced recovery. Either block outcome immediately cancels obsolete room reads
and starts replacement reconciliation. Signal composition and preference/read
deadlines use AbortController and cleaned-up timers/listeners without requiring
AbortSignal.any/timeout. Input values and authorization rules remain unchanged;
deterministic and browser tests cover compatibility, timeout retry and the block race.

Applied to shared development with Marwane's approval on 2026-09-30 as remote
version `20260930165002` (`matching_preference_consent`), after #257/#282.
Targeted Supabase and Vercel preview journeys and full hosted validation pass
(run 36843130882, October 1). Remaining physical-device verification is pending. Earlier local-only validation
paragraphs below are historical and superseded by the application record.
The #203 framework hands public-copy delivery and release reconciliation to #299.
The #299 disclosure update retained `matching-v1-draft`. The surrounding information
and `/privacy` use launch-facing copy, without a public test-only notice.
#280 must include the approved schema and wording/configuration before real
registration opens; this copy change does not establish production readiness.

The final onboarding confirmations share the existing adulthood panel style.
The photo scales into the height remaining after the controls; localized browser
checks at 320×568, 320×740 and 393×851 cover no page overflow, matching checkbox
styles, 44px touch targets and independent unchecked agreement. Those layout
changes did not alter input values, wording, validation or server enforcement.

#323 (2026-10-21) uses the approved short `matching-v2-draft` label in EN/FR/ES.
The existing information dialog already states both purposes: suggesting compatible
people to the participant and showing their profile to those people. Its exact
copy is unchanged. The prepared `20261021000001_matching_consent_v2.sql` adds
three immutable catalog rows and accepts v1/v2 transitionally; it has not been
applied to the shared DB. New UI grants record v2, while HTTP validation preserves
v1 submissions and signed tickets without relabeling evidence. Existing active
v1 grants remain valid without re-consent: owner-state reads and
`has_matching_consent` do not filter by version. No type shape changes.
Shared-DB E2E and Vercel/mobile visual inspection remain pending; deterministic
coverage executes this migration only in isolated PGlite.

Shared-DB browser specs requiring v2 application before a complete passing run
(all paths below are under `tests/`, with suffix `.spec.ts`):

- `onboarding/`: `arrival-to-chat`, `bio-layout`, `bio-validation`, `profile-destination`.
- `profile/`: `chat-portrait`, `chat-preview`, `editor-back`, `heic-photo`,
  `photo-crop`, `photo-recovery`, `preference-edits`, `recrop-editor`.
- `match-chat/`: `chat`, `like-authorization`, `matching-consent`, `participant-invalidation`.
- `moderation/`: `live-queue`, `name-corrections`, `photos`, `text-corrections`,
  `unified-profile-review`.
- `room/`: `auth-identity`, `feedback`.
- `validation/`: `photo-api`, `photo-source`, `photo-staging`.

These either create participants through the shared `TestData.identity` helper
(which imports `MATCHING_CONSENT_VERSION`) or submit new profiles with v2.
The controlled `profile/matching-consent-ui.spec.ts` does not require the remote
migration. No browser spec was run for this local-only change. The standalone
`test:venue-nights` and synthetic QA seeding script also now submit v2 and require
the migration; neither was run against shared data.

| Input / state | Runtime contract and enforcement | Feedback / coverage |
|---|---|---|
| Final signup agreement | Separate checkbox, initially false, beside adulthood confirmation. No inferred agreement from information links, drafts or previous accounts. `matching_consent` must be the boolean literal true in the initial-profile JSON; `matching_consent_version` is a required non-null string, exactly `matching-v1-draft` or `matching-v2-draft` (17 ASCII characters each); the UI sends v2, with v1 accepted transitionally; locale exactly `en`, `fr` or `es`, no normalization. HTTP validates before upload authorization/processing; signed upload tickets bind the same fields; service-only photo SQL validates and records proof in the same transaction as profile creation. The existing 16 KiB profile envelope remains. | Missing, false, null, strings, numbers, unknown version/locale and extra keys refused; UI keeps submission disabled and preserves non-sensitive drafts on errors. Changing the displayed locale requires accepting that wording. |
| Preferences in browser drafts | New scalar drafts whitelist name, bio, adulthood confirmation and step 0–2. Gender, interests and agreement are never written, even after checking the box. Existing draft records are scrubbed on application entry and load; malformed/oversized records are discarded. Answers remain only in mounted form memory and must be re-entered after reload. An offline older client cannot be remotely erased; cutover requires the new application. | Browser tests exercise storage writes, historic drafts, resume, information-only interaction and both confirmations. Photo/name/bio draft behavior remains independent. |
| Stored preferences | `gender` and `interested_in` may both be SQL NULL only when absent. Otherwise gender is one of three existing values and interests are a unique one-dimensional set of 1–3 allowed genders. Triggers refuse values without private active consent, including direct writes and the preference-edit RPC. The shared candidate/like predicate requires both participants' active consent. | Unknown legacy consent fails closed; the migration erases legacy answers without creating proof. Bio/name/photo editing and established chat access remain independent. |
| Owner consent state | `get_my_matching_consent()` accepts no identity argument. Authenticated owner only; returns boolean active, UUID revision or null, nullable server grant/withdrawal/cooldown timestamps and required server-now timestamp. Browser validates state before enabling commands. Raw state/evidence/wording tables have RLS, no participant or service-role table grants, and no Realtime publication. | Read failure disables commands without claiming withdrawal succeeded. Foreground, online, existing invalidation and 30-second recovery refresh state. |
| New agreement | `grant_my_matching_consent`: required JSON boolean literal true (JSONB argument prevents PostgreSQL boolean string coercion), `p_version` is a required non-null string exactly `matching-v1-draft` or `matching-v2-draft` (17 ASCII characters each), `p_locale` exactly `en`, `fr` or `es`, valid gender/interests, required UUID request ID and nullable expected UUID revision. No trimming, case folding, Unicode normalization or coercion; empty/unknown versions are rejected with SQLSTATE `22023` before effects by `private.validate_matching_consent`. The catalog foreign key enforces version/locale pairs for stored proof. New UI grants send v2; deployed v1 clients remain accepted transitionally. Authenticated identity comes from the session. The existing eligibility lock serializes writes. Same request retries do not duplicate evidence; old revisions/requests cannot re-enable a withdrawn agreement. | `saved`, `unchanged`, `stale`, or `cooldown`; fresh answers and unchecked agreement after withdrawal. Preserve the old cooldown deadline without its answers. Initial entry starts without a cooldown; re-consent after withdrawal starts the normal 12-hour window. |
| Withdrawal | `withdraw_my_matching_consent`: required expected UUID revision; no caller identity, reason or timestamp. Atomic state/evidence update, nullable preference erasure, deletion of both directions of likes, pair authorizations and request receipts; clear identifiable `private.night_people.gender` when #257 is present and prevent late restoration without active consent. No cooldown on withdrawal. Repeating withdrawal is harmless; a stale withdrawal cannot revoke a later agreement. | Explicit confirmation explains matching shutdown, preference removal, continued existing conversations until night end and the return waiting period. Failure remains visible with a state reread. |
| Evidence | Private server timestamps, participant reference, event revision/action, locale and immutable wording version. The exact translated agreement is stored in the version catalog. No actual preference values, email, phone, IP or device fingerprint are added as proof. Evidence follows profile deletion; a separate retention period after withdrawal awaits #203 and must be settled before public use. | Isolated SQL executes real migration/RPCs, proof recording, failed-transaction rollback and retry/replay behavior. |
| Realtime | Reuse existing owner/photo and public-night revision refresh; integrate #282's private participant invalidation when present. Capture the eligible audience before revocation. No consent state, withdrawn profile ID, preferences or reason in a public notification. Revalidate server authority for every like; old candidate tokens stay invalid after re-consent. | Existing profile editors unmount on confirmed withdrawal, clearing their preference drafts; room refresh removes stale candidates. Controlled browser tests cover active-session invalidation and failure recovery. Actual shared WebSocket delivery, concurrency and preview inspection remain unverified until the coordinated cutover. |
| QA matching inputs | A selected tester must have one allowed gender and a unique array of 1–3 allowed interests; null/absent/malformed pairs are unavailable, with no coercion. The consent database guard enforces active agreement for stored pairs. Reseeding reads and validates the tester and builds the profile plan before changing venues, nights or shared fixtures. QA partner selection rejects an unavailable tester and skips candidates with unavailable answers. | Request fresh preferences and explicit agreement in the tester profile before retrying. No consent is inferred or granted for a human tester. Synthetic lifecycle fixtures insert absent preferences then grant through their own authenticated session; their initial edit version exists with no initial cooldown. |

Withdrawal leaves existing matches, messages and presence intact. Scheduled night
expiry/terminal cleanup, blocks and moderation keep their current rules. Continued
chat processing and any sensitive inferences need the agreed #203 justification;
this consent does not authorize gender analytics. Previously finalized reports,
provider backups and safety records follow their own retention policies; this
change does not claim instant cross-system erasure. Coordinate deployment with
#257 and #282 (already applied remotely ahead of this checkout) and #276's profile
UI work. Database types were regenerated from the applied remote schema, retaining
documented nullable RPC/argument and trigger-supplied input refinements. Security
advisors were inspected; intentional private tables without policies and callable
authenticated owner RPCs are expected notices, not evidence of public table access.

Local verification on 2026-09-30: lint, production build and the full logic suite
passed. The consent SQL suite executes the migration in isolated PGlite, including
chat/match access policies: withdrawal preserves an established conversation,
outsiders cannot write, and night expiry still closes access. Twelve controlled
Chromium mobile tests cover consent and existing preference editing; 320 px
screenshots were inspected locally. The prepared hosted multi-participant test
has not run. These checks do not verify the shared Supabase migration, real
WebSocket delivery, concurrent transactions or Vercel/device rendering; those
remain required before a Ready-for-review claim.

Review corrections preserve the mounted feed and its scroll position while an
existing active agreement is revalidated. Heart buttons and double-tap likes are
disabled until verification succeeds; a failed read exposes a retry without
replacing the feed, and confirmed withdrawal removes it. The controlled room
test covers delayed polls, recovery, failures and withdrawal. Isolated script
tests execute the reseed preflight and lifecycle fixture constructor with fake
clients, verifying refusal before shared effects and authenticated consent.
The real preference-edit and venue-night lifecycle suites still require the
approved shared migration and have not been run against Supabase for this change.
Correction validation: `test:matching-consent` (SQL, input and fixture scripts),
lint, TypeScript and production build passed; seven controlled Chromium mobile
tests passed (six consent UI cases and the room polling regression), creating no
shared accounts or fixtures.

Further review corrections adopt the runtime-validated mutation state immediately
after checking its allowed result status, superseding older reads. A failed
follow-up read retains confirmed withdrawal and cannot restore the preference
editor or sensitive draft. Consent reads enforce a 15-second transport timeout
with AbortController and a cleaned-up timer/listener; timeout and supersession
cannot publish a late result. Room revalidation keeps cards and scroll mounted,
disables likes until successful reconciliation and offers retry after failure;
uncertain attendance does not become an empty room or false arrival cue.
Validation passed: consent SQL/input/fixture scripts, lint, TypeScript, production
build and nine controlled Chromium mobile tests, including missing AbortSignal
composition APIs, timeout recovery, confirmed withdrawal/read failure and delayed
or failed candidate revalidation. No shared fixtures were created. Actual Safari,
shared Supabase integration and Vercel/device inspection remain outstanding.

Concurrent-block correction: successful and refused block attempts both start a
replacement room reconciliation after invalidating older reads. Three controlled
room browser tests passed, including the two block outcomes with a delayed old
response arriving after the replacement: remaining likes recover and a confirmed
blocked participant stays absent. Lint, TypeScript and production build passed;
no shared accounts or fixtures were created. The existing hosted/device gates
remain outstanding.

Post-application validation: the real three-participant withdrawal journey,
anonymous signup-to-chat and preference-cooldown journey passed against Supabase
from localhost and against the protected Vercel checkpoint `c58fecb`. The consent
journey was repeated at 320 px; agent-inspected preview screenshots cover active
agreement, withdrawal with fresh unchecked answers, and renewed agreement with
cooldown. These tests created only owned fixture identities and venues, then ran
their teardown; permanent QA rooms were not reset. Lint, TypeScript, build and
consent SQL/input/fixture scripts passed after type regeneration. This is targeted
preview evidence, not the full hosted gate, a physical-phone/Safari check or final
public disclosure approval under #203.

The real venue-night lifecycle suite also passed after aligning its analytics
retention expectation with already-applied #257: require populated identifiable
events before terminal cleanup, their erasure afterward, exact aggregate report
counts through the admin RPC, and report stability on repeated cleanup. The
original checks for access expiry before cron, physical conversation deletion,
identity/safety/audit retention and an unaffected live night remain. All owned
lifecycle fixtures were removed; permanent QA night states remain healthy.

### Saved-profile Recrop source lifecycle (#181, 2026-09-23)

Edit (formerly Recrop; #320) opens a cancellable modal with the existing localized
processing message before awaiting the private original. Confirmation remains disabled until the
source, decoded dimensions, restored coordinates and current preview are ready.
Escape/Cancel abort the active download; an obsolete success, error or finally
callback cannot reopen the modal, replace a draft or finish a newer request.
Under #320, failures keep the dialog open with a localized source-load alert and
choose-another input; closing it permits a fresh retry from Edit. Profile editing
alone does not download an original.

One successful source response may be retained in a page-local ref, keyed by the
session owner's UUID, photo-version UUID and nonnegative integer revision. These
are existing server values, without trimming or coercion; they are never persisted
to browser storage or a public/shared cache. The source remains the validated
`File` returned by `loadPhotoSource`: nonempty JPEG/PNG/WebP, at most 50 MiB,
with existing percentage-crop validation and legacy metadata. Session equality
is checked before reuse. Unmount, owner/session change, version/revision change,
photo replacement and successful submission discard the retained source. A
revision change also aborts pending loading and closes a saved-source editor.
Cancelled edits do not change the accepted crops or make the profile dirty.
Sources under mandatory correction are never retained, so the server checks
their time-dependent retention on every opening. HTTP authorization, private
no-store transport, submission revision checks and independent crop validation
remain unchanged; no prefetch or migration is introduced.

`tests/profile/recrop-source-loading.spec.ts` controls source responses and session
signals in real browsers without shared DB writes. It covers loading/dismissal,
retry, request races, memory reuse/page exit, revision/version invalidation and
session isolation. Actual source access control remains covered separately by
`tests/validation/photo-source.spec.ts`.

### Participant invalidation (#195, applied 2026-09-30)

`participant:<own UUID>` is a private Broadcast topic derived only from the current
authenticated session, including anonymous Auth sessions. Its only accepted event
is `state_changed`. Payload must be a non-null, non-array JSON object with required
numeric literal `version: 1`, optionally an `id` string containing a canonical
36-character hyphenated hexadecimal UUID. No trimming or coercion is performed.
Additional keys, wrong types, missing version and malformed IDs are ignored before
reads. The transport ID is random, unrelated to any profile/match/request, and is
never a query argument. No participant change reason or content belongs in payloads
or application logs. Topic receive policies bind both row topic and subscribed
topic to `auth.uid()`; restrictive policies reject foreign recipients and client
sends even if a future feature adds broad policies.

`my_participant_revision()` accepts no arguments and requires an authenticated
session. It returns only the caller's opaque UUID revision, or SQL/JSON null before
the first recorded invalidation; null is a valid initial state, not a failure.
Clients validate the runtime response as null or a canonical 36-character UUID
string, without normalization. Other responses fail verification and retry; no
arbitrary participant argument or private change metadata is supported. The
revision table is in `private`, has RLS and no client/service-role grants, is absent
from the Realtime publication, and cascades with the owner's profile. The revision
and last transaction ID deduplicate one recipient per transaction without exposing
event counts or keeping an unbounded history.

The local `amourette-participant-refresh` event has no data payload. It requests
currently authorized view reads, never grants access or acknowledges a chat notice.
Private signals coalesce over 200 ms; visible-tab revision
checks run every 30,000 ms, with failed reads retried after 5,000 ms and coordinated
requests bounded to 15,000 ms. Hidden tabs recover when visible. View disposal and
newer generations invalidate responses. Profile drafts are retained. Malformed
signals produce no user-facing message; existing neutral unavailable/error states
handle failed authorized reads. Missing pre-application RPC uses legacy recovery.
The visible recovery tick also retries transient photo failures at an unchanged
revision; successful photo reads clear that retry request and avoid repeated downloads.
An aborted revision read is not a successful verification: timeout keeps the forced
refresh pending and schedules the five-second retry. A superseding request or
unmount still follows the coordinator's trailing-read/disposal path. For an open
room, foreground/focus, online and channel reconnection also force the room-read
coordinator to abort an obsolete read before recovery; normal events remain coalesced.
Routine 15,000 ms view polls and the 30,000 ms revision poll only request a read
when their coordinator is idle. They do not invalidate an in-flight response,
queue a redundant trailing read or shorten the existing failure backoff. Actual
participant/photo signals still invalidate immediately; foreground recovery still
aborts obsolete work. The deterministic refresh regression covers the slow-response
poll race, idle coalescing, mutation precedence, retry preservation and disposal.
For an open chat, an authorized empty `chat_partner_state` result closes the conversation and
clears its partner/messages before calling `match_presence_state`; the latter's
unavailable-match error must not prevent closure after a remote block.

The SQL, refresh logic and browser tests cover audience transitions, no-op/rollback,
owner-only requests, private access, burst coalescing, stale replies, drafts and
missed-event recovery. Real hosted transport and preview verification require the
founder-approved migration; local mocks do not prove those boundaries. The migration
was applied as `20260930093016` on September 30. Real own-channel delivery,
foreign-channel denial, remote-block convergence and unrelated-feed isolation passed
against Supabase from the local production build. Preview inspection remains pending.

### Live founder moderation queue (#232, 2026-09-20)

The private Realtime topic `founder-moderation` accepts only the literal event
`queue_changed` with a required JSON object payload `{ "version": 1 }`. The deployed
`realtime.send()` adds an optional `id`: a non-null, exactly 36-character UUID v4
string (hexadecimal, case-insensitive, canonical hyphens). This random transport
message ID carries no report or participant identity and is never used for reads.
Version is an integer literal; null, arrays, strings, malformed IDs, missing keys,
other extra keys and other versions are ignored before any refetch. There is no trimming, coercion, caller identity,
report ID, note, reason, timestamp, size-dependent text or unit-bearing value.
The database constructs the fixed payload; no report data travels in the signal
or application logs. The client validates the transport-added ID before refetching.

The migration's statement triggers cover inserts, updates and deletes on
`reports` and `moderation_cases`. Realtime SELECT is restricted to authenticated
founders on that topic; a restrictive policy protects it against unrelated broad
receive policies. Authenticated clients cannot INSERT signals for the reserved
topic, including founders. Existing report RLS and the founder-only
`admin_moderation_queue()` RPC remain the authority for the unchanged narrow
queue reads. Reporters retain their existing access to their own reports.
Notification failure never rolls back a safety report or moderation action.

Invalidations coalesce for 200 milliseconds. Reads serialize, with one follow-up
when invalidated in flight, and each page request times out after 15 seconds. Reconnect,
online and visible-tab return trigger immediate reads. Visible tabs also recover
every 30 seconds, covering dropped signals and time-dependent queue metadata.
Background read failures retain the last successful queue and inspected report,
show stale feedback and offer Retry; initial failures offer Retry without a false
empty state. Explicit authorization failures or session changes clear cached report
data. Selection remains by report ID; a deleted report shows an unavailable detail
rather than silently selecting another report. The clock used for report age and
suspension labels advances on successful reads; priority rules are unchanged.

Queue reads use keyset pagination: reports ordered by `id` ascending and metadata
ordered by `report_id` ascending, at most 200 rows requested per page. Each cursor
is the last returned database UUID, required to advance strictly, and is passed
unchanged to PostgREST's exclusive `gt` filter. It is internal read state, never
user-entered, trimmed or persisted. Continue until an empty page, including when
the server returns fewer rows than requested. Both complete ID sets must match
before replacing the visible queue; failed pages retain the last complete view,
and authorization refusals still clear it. Aborting a refresh stops further pages.
Independent reads are not a shared snapshot: an insert/delete between them can
still require the existing invalidation follow-up or fallback retry. No SQL,
grants, priority policy, or shared API row limit changes are required.

Validation: `test:moderation-live` executes refresh races, signal refusal and the
actual migration in isolated PostgreSQL with a Realtime transport stand-in.
`tests/moderation/queue-recovery.spec.ts` covers controlled browser read/transport
states without shared writes. `tests/moderation/live-queue.spec.ts` requires the
approved migration and checks two founder sessions, participant reporting,
review/removal/restoration, recovery and private/public channel isolation.
Local lint, the full logic gate and production build pass on Node 22.22.1.
The controlled Chromium journey passes at Pixel 7 and 1440×1000 viewports; local
screenshots cover loading, initial failure, live/stale detail and empty state.
The logic run uses a checkout-local temporary directory because the existing
pick privacy assertion falsely matches macOS's `/private` temporary path.
Aymane authorized application of the prepared migration on September 21. The
branch is rebased onto `e00dc84` (#269/#267); their input contracts and tests remain
intact. Supabase management access was verified on September 21.
Integrated local arrival-to-chat and recovery tests pass. The deployed `fa7f9c2`
preview also passes controlled recovery at Pixel 7 and 1440x1000; the agent inspected
loading, initial error, live/stale detail and empty screenshots. The harness uses
the existing optional `E2E_VERCEL_BYPASS` value unchanged and only on the application
origin, matching shared fixtures; it never forwards it to Supabase or logs it.
Draft CI passes with `full false` evidence: browser execution is explicitly deferred.
The shared migration was applied as `20260921202501_live_moderation_queue`.
Remote catalogs confirm both statement triggers, all three reserved-topic policies,
and denied direct client execution of the trigger function. Generated public types
match after retaining existing nullable-result and trigger-supplied refinements;
this migration introduces no public-schema types. Security advisors have no ERRORs;
the authenticated-role warning includes the intentional founder-only Realtime policy.
Existing project warnings remain (including public `pg_net`, callable guarded RPCs,
anonymous-session policies and disabled leaked-password protection).
The first real preview run exposed Realtime's added random UUID; the validator and
transport stand-in now cover that actual envelope. Real-session acceptance and the
full hosted gate must pass before moving the draft to Ready for review.

#### Profile review reuses the founder signal (#348, 2026-11-15)

No new topic, event, payload, argument or grant. The prepared migration
`20261115000001_live_profile_review_signal.sql` adds statement triggers calling
the same `private.notify_moderation_queue()` after INSERT and UPDATE on
`photo_state` and after UPDATE on `private.profile_reviews`, each with a
transition table so zero-row statements stay silent. There are no DELETE
triggers, so profile-deletion cascades emit nothing from these tables. The
payload remains the fixed `{ "version": 1 }` plus the transport UUID; it names
no participant, photo or field. Founder-only receive and the denied client send
are the unchanged #232 policies.

An accepted signal on a visible tab also dispatches the window event
`amourette-profile-review-refresh`, which carries no data and is ignored unless
the unified review is mounted. The review rereads its current position through
the existing founder-only `admin_profile_reviews` RPC, serialized and coalesced
for 200 milliseconds. An empty review shows the new profile; an inspected
profile is never replaced, only counts and navigation update. The 15-second
poll, online and visible-tab rereads remain the fallback, so the admin behaves
as before until the migration is applied.

Validation: `test:moderation-live` runs the prepared migration in isolated
PostgreSQL (one signal per changed statement, silent zero-row statements and
cascades, content-free payload, founder-only read, a failed send never blocks a
photo submission). `tests/moderation/queue-recovery.spec.ts` drives the mounted
admin with a paused clock, so only a signal can cause the reread, at Pixel 7 and
1440x1000. `tests/moderation/unified-profile-review.spec.ts` adds the shared-DB
journey (real upload, founder receives, participant is refused the channel and
the RPC); it fails by design until a founder applies the migration.

### Profile preference edits (#230, 2026-09-22)

Applied with founder approval on 2026-09-23, remote version `20260923081456`,
from `20260922000001_profile_preference_cooldown.sql`. `get_my_profile_edit_state()`
takes no arguments. `update_my_profile_preferences(p_gender,p_interested_in,
p_expected_version)` accepts a required exact `woman|man|nonbinary` string, a
required one-dimensional array of 1–3 distinct non-null values from that same
enum, and a required nullable UUID version. No trimming, coercion, case folding
or ordering semantics; malformed UUIDs fail at the SQL boundary. No owner ID is
accepted: both RPCs require `auth.uid()` and an existing owned profile.

Both return gender, preferences, nullable opaque UUID `version`, nullable
`available_at` timestamptz and `server_now` timestamptz. The write additionally
returns exact `saved|unchanged|stale|cooldown`. Clients runtime-validate every field,
including finite timestamps and enum/array/version bounds. Initial absence of
private state means null version/deadline. Effective changes create a fresh
version; identical sets do not. Target equality succeeds before comparing the
expected version. Otherwise a stale version or active cooldown refuses all effects.

Changing gender or adding any preference starts 12 hours (43,200 seconds), measured
after eligibility/profile lock waits. `server_now >= available_at` allows edits.
Removing choices alone neither starts nor extends the deadline. The database
trigger protects direct writes and mixed bio/preference writes atomically, with
no role exemption. Validation occurs before auxiliary state or like cleanup.
State cascades with profile deletion, has no participant grants or Realtime feed.
Existing profile column grants and `get_my_profile()` remain unchanged.

Bio saves send only normalized `bio`, retaining the existing 300-code-point rule.
Preference drafts and versions stay in memory. A short confirmation states the
12-hour restriction and remaining reduction access. The fields show proposed
values; the persistent message displays the actual server deadline. The founder
requested removing the redundant recap and indicative time on September 23.
EN/FR/ES messages distinguish loading, success, cooldown, conflict and transport
failure. On uncertain writes, reread before retry; failed rereads preserve drafts
and disable writes until verification succeeds. Foreground/expiry reads preserve
drafts; a changed version requires an explicit action to adopt the current state.
The editor receives required, non-null boolean `consentVerified` and
`consentLoading` flags from the owner consent hook, without coercion or inference
from a cached active state. During a pending background read, an existing valid
restricted draft may open its in-memory confirmation; this has no database effect.
The confirmation's write and direct reduction saves still require successful
preference and consent verification, no pending preference read/mutation, no
version conflict and the existing server cooldown contract. Completed failed
verification disables the main Save and final confirmation until a fresh read
succeeds. Existing EN/FR/ES loading/error copy appears inside an open confirmation.
Controlled browser coverage inserts a consent recheck between pointer down/up,
holds both reads independently, refuses writes while either is pending or failed,
and verifies exactly one unchanged RPC payload after recovery.
The editor's leave guard includes bio, photo, preference and unsubmitted name
correction drafts; saving one group does not clear another group's dirty state.

Remote types were regenerated after application and reconciled to the two #230
RPCs, retaining nullable version/deadline/expected-version refinements. Unrelated
photo-crop and email-campaign schema stays with its owning branches. Read-only
checks confirmed zero initial state rows, RLS enabled, no Realtime publication,
no direct state privileges for anon/authenticated/service_role, and authenticated
only RPC execution. Security advisors added only the expected private-table
no-policy notice and the two intentionally authenticated SECURITY DEFINER RPC
warnings; the owner checks and privilege boundaries are explicit above.

### Moderated first-name corrections (#229, 2026-09-21)

Applied with founder approval on 2026-09-22 at 07:27 UTC from
`20260921000002_profile_name_corrections.sql`, remote version `20260922072725`.
The shared preflight found 158 valid existing names and the expected limited
participant UPDATE grants. No existing name is rewritten by migration. Deploy the
editor without `first_name` in ordinary saves together with this behavioral cutover;
older editor saves are refused after grant revocation. Initial creation retains
the existing photo/onboarding validation, normalization and required-name contract.

- `submit_name_correction(p_request_id, p_proposed_name)`: required non-null UUID
  and string. UUID parsing rejects malformed IDs before function effects; name raw
  payload is capped at 16 KiB, boundary trimmed with the shared ECMAScript whitespace
  set, 1–30 Unicode code points, no case folding/NFC/internal whitespace rewriting.
  Reject the normalized current name. Client validation gives localized feedback
  and preserves drafts; SQL validates before writes. The private table CHECK repeats
  the bounds/normalization. Owner comes only from `auth.uid()`, with no venue requirement.
  A partial unique index allows one pending proposal. The UUID and normalized
  proposal recognize network retries, including after terminal decisions; reusing
  an ID for another owner/proposal fails. No quota or cooldown. The browser retains
  the request ID in memory on uncertain submission and blocks double submissions.
  A successful reread of that ID confirms it, allowing a fresh ID for a subsequent
  request after cancellation/decision even when the original response was lost.
- `my_name_correction()` has no arguments. Return current name plus nullable latest
  request ID/proposal/status/timestamps; no request exists when those fields are null.
  The owner never receives admin attribution. `cancel_name_correction(p_request_id)`
  requires the exact non-null owned UUID and returns its actual current status;
  only pending transitions to cancelled. Proposals and terminal decisions are immutable.
- `admin_name_corrections(p_request_id?)`: admin-only; null/omitted UUID selects
  the global oldest-first pending queue, an exact UUID selects that history row.
  `decide_name_correction(p_request_id,p_action)` requires a non-null UUID and exact
  case-sensitive `approved` or `rejected` string (no normalization, free-text reason,
  aliases or null). Check admin and input before effects. Return `applied` Boolean
  and actual status; stale/repeated decisions do not overwrite history. The UI shows
  the resulting status and requires closing/reviewing again before another decision.
  Store decision time and admin UUID privately, preserving attribution if Auth is
  subsequently removed. An approval atomically applies the proposal and versions
  existing-match notices. A private, transaction-bound permit protects auxiliary
  privileged UPDATE paths; participant name UPDATE is revoked.
- `chat_partner_state(p_match_id)`: required non-null UUID, current authenticated
  match member, live nonterminal night, unexpired match/night, and no block in either
  direction. Return zero rows otherwise. Projection includes partner ID/name/bio,
  allowed photo (nullable), latest correction UUID, seen UUID (both nullable), and
  authoritative expiry timestamp. Name/version share one SQL snapshot. Preferences
  and departure do not revoke existing profile read. Proposals/rejections and all
  correction/notice tables have no participant table grants or Realtime publication.
- `acknowledge_name_correction(p_match_id,p_correction_id)`: two required non-null
  UUIDs, no coercion/normalization; exact current applicable version plus the same
  chat authorization, evaluated against wall-clock expiry after lock waits. Returns Boolean; stale/wrong/unauthorized versions have no
  effect. Rows cascade on match deletion. Multiple unseen changes collapse to the
  latest version; matches created after approval have no historical notice.
- Local storage `amourette-name-seen:<owner UUID>:<match UUID>` stores JSON
  `{correctionId: UUID, expiresAt: number}` with expiry in Unix milliseconds,
  never names/proposals. Parse only objects up to 160 UTF-16 units with a UUID and
  finite future expiry; malformed/expired values are ignored and pruned. It is a
  local duplicate-suppression hint, never an authorization input. Write only after
  visible rendering, before the network receipt. Prune on chat mount, foreground return and expiry;
  browser suspension defers cleanup to the next active chat. Storage failure leaves
  server receipts usable; network failure leaves local suppression usable.

The visible visit notice is held independently of profile rerenders and stays until
navigation/reload, even after successful acknowledgement. Hidden reads never consume
it. Reuse chat's 15-second visible poll, foreground, online and channel reconnection
refresh; ignore superseded responses and continue refreshing after a notice is read.
EN/FR/ES participant strings follow the active locale; internal admin copy is English.

PGlite executes the migration and authorization/boundary/replay assertions; the
existing PostgreSQL 17 gate includes actual concurrent approval/refusal/cancellation,
submission replay, matching and terminal cleanup. Browser transport mocks exercise
client states independently. Remote types have been regenerated and selectively
reconciled, retaining nullable result fields and excluding unrelated #181 schema.
Security advisors report no ERRORs; private no-policy tables and authenticated
SECURITY DEFINER RPCs intentionally implement the authorization boundary. Real
Supabase/browser and Vercel viewport verification follows the authorized cutover.

### Transactional like commands (#231, 2026-09-18)

Applied with founder approval on 2026-09-21 at 17:50 UTC from
`20260918000002_like_write_authorization.sql` (remote version `20260921175045`).
The cascade follow-up `20260921000001_like_cascade_invalidation.sql` was applied
at 17:54 UTC (remote version `20260921175405`), retaining the same input contract.
`room_candidates(p_venue_id)` requires a non-null UUID venue and an authenticated
session. It returns the public card fields, `checked_in_at` (timestamptz), exact
`venue_night_id` and opaque UUID `like_token`; never gender/preferences or another
participant's likes. There is no text normalization or caller identity parameter.
The database checks the shared discovery predicate, including live wall-clock
expiry, visibility, presence, mutual preferences, photo eligibility, blocks and
unexpired ejections, before creating private pair state. No token is stored in
browser storage or published through Realtime. Presence/profile/photo discovery
first materializes candidates from the authenticated requester's exact visible,
active venue night, then applies that unchanged shared predicate. This execution
boundary prevents unrelated venues from reaching the private predicate without
weakening the authorization result.

`write_like(p_venue_night_id,p_target_id,p_action,p_request_id,p_token)` accepts:

- Night, target and request: required non-null PostgreSQL UUIDs (malformed strings
  fail at the PostgREST/PostgreSQL cast boundary); self-targets are refused.
- Action: required non-null string, exactly `like` or `unlike`, case sensitive;
  no trimming, coercion or aliases. Its enum is the length bound.
- Token: opaque UUID required for `like`, omitted/null for `unlike`; no trimming
  or token substitution. It must match this ordered pair and exact night and
  remain unexpired after locks. A token from a different pair/night fails.
- Actor: authenticated `auth.uid()` only, including anonymous Auth sessions;
  unauthenticated EXECUTE and extra caller-supplied identity arguments are denied.

Input errors fail before effects. Eligibility refusals return `accepted=false`;
valid live-night refusals consume a private request receipt. Receipts compare
all command fields with null-safe token equality. Same-ID/different-content calls
are refused; identical replays never reapply an effect. Responses contain Boolean
`accepted`, Boolean currently-authorized `liked`, and nullable UUID `match_id`.
Unlike requires prior participation in that exact live night and affects only the
caller's direction; it never removes an established match. Actor/request and
pair/night uniqueness remain database enforced. Participant INSERT/UPDATE/DELETE
on likes and matches is revoked, as are historical TRUNCATE/TRIGGER/REFERENCES
grants for participants and unauthenticated roles; trusted service fixtures retain inserts/deletes,
with new likes guarded by the same eligibility and pair locks. Like UPDATE is
also revoked from `service_role` because likes are immutable commands.

The UI captures the rendered card's token and creates a fresh UUID per gesture.
It reconciles all projections after success, refusal or uncertain transport,
discards superseded refreshes and deduplicates match reveals by ID. A neutral
EN/FR/ES notice exposes no reason for refusal and expires after six seconds,
independently of other errors. Only a successfully applied reconciliation gets
refresh-success wording; a failed/superseded reread uses unable-to-refresh
wording, including after an accepted command. Dependent read failures propagate
rather than count as successful empty results. Notices live only in component
state; a new gesture or session teardown clears them. An expired gesture is never
automatically resent with a fresh token. Failed reconciliation removes actionable
cards until a later successful refresh.

Compatibility interruptions rotate private tokens and clean unmatched ineligible
likes atomically in both directions; established-match rules remain unchanged.
No-op, compatible and bio-only edits preserve existing valid tokens. Night terminal
transitions delete pair state/receipts. The new SQL and PostgreSQL 17 tests cover
these boundaries, malformed/null inputs, direct-write refusals, replay and lock
ordering; Playwright covers stale gestures, lost HTTP responses and reveal dedup.
The full hosted gate passed on September 21 (20 Chromium mobile journeys,
including the actual REST/Realtime flows), along with the targeted shared-Supabase
venue-night lifecycle regression and its real scheduled cleanup. The deployed
Vercel preview passed the like-authorization journey at 360 × 800. Agent visual
inspection covered resting/pending, refreshed refusal, lost-response recovery,
failed refresh, match reveal and dismissal; supplementary FR/ES notice checks
covered keyboard activation, reduced motion, wrapping and timed dismissal.
This is browser emulation, not physical-device testing. See PR #269 for hosted
evidence; founder review/merge and the production application cutover remain.
RPC types were regenerated after application and reconciled to this branch's scope,
retaining nullable results and trigger-supplied fields.
Permanent venue deletion keeps its existing required UUID and admin/test-venue
validation, but now acquires the exclusive eligibility barrier before the venue
row and its foreign-key cascades. The PostgreSQL gate uses the real cascade shape
to verify both the lock order and deletion of per-night private command state.
Direct privileged venue DELETE takes the same statement barrier. Invalidation
updates only pair state whose night and profiles still exist; their FK cascades
remove pairs during parent deletion without creating intermediate FK violations.

### Server-authorized discovery and private preferences (#227, 2026-09-18)

Applied with founder approval on 2026-09-18 at 19:20 UTC from
`20260918000001_mutual_discovery_authorization.sql` (remote migration version
`20260918192025`). This is a coordinated behavioral cutover; the application PR
has completed integration and preview validation; its founder-authorized release
is tracked in PR #266.

`get_my_profile()` accepts no arguments or caller-supplied identity. PostgreSQL
uses the authenticated session UUID unchanged; no trimming, coercion, bounds or
units apply. Anonymous Auth sessions have the `authenticated` role and work;
requests without a session are denied. The result is zero or one row containing
`id`, `first_name`, nullable `bio` and `photo_url`, `gender` and `interested_in`.
Their existing stored-value constraints remain unchanged (name 1–30 and optional
bio at most 300 trimmed Unicode code points; the three gender values; 1–3 distinct
interests). No row means onboarding; RPC failures retain the existing localized
home/editor error feedback. The editor's direct owner UPDATE remains validated
by the existing input triggers and constraints; it does not request preferences
in RETURNING.

Participant card queries select only `id`, `first_name`, `bio`, `photo_url`.
Technical `created_at`/`updated_at` timestamps remain readable under the same RLS.
`gender` and `interested_in` cannot be selected, filtered, ordered or read through
joins, even for compatible candidates; column SELECT privileges enforce this
before execution. Owners use the RPC above. Founder moderation projections and
service-side analytics keep their existing authorization boundaries.

The private discovery helper accepts no inputs and returns presence UUIDs for
mutually compatible, visible, photo-eligible participants in the same live,
nonterminal, unexpired night, excluding blocks in either direction. Presence IDs
scope authorization to the exact attendance record. Profile RLS separately allows
self and established matches under the existing live-night/block rules. Match
access never grants discovery presence. `profile_photo_source` retains its UUID
input and nullable source output, and Storage uses the same profile boundary
for each fresh download. Own and founder photo access remains separate.

The removed RPCs `preview_room_profiles(uuid)` and
`set_venue_profile_preview(uuid, boolean)` have no replacement or accepted input;
old calls fail as missing functions. The unused private preview-like helper is
removed. The historical venue Boolean field is retained and constrained to false.
No participant discovery or photo authorization depends on it.

Profiles are excluded from the Realtime publication, including old UPDATE and
DELETE data. Existing presence payloads contain no profile preferences; Supabase
RLS protects current rows and delete payloads are limited to the presence primary
key. Existing night aggregate counts, owner attendance confirmation and room
invalidation contracts are unchanged. Already-rendered card invalidation is #195;
like-edit consequences and new like/match authorization remain #229/#231.

`test:discovery-sql` runs the migration in isolated PostgreSQL through the logic
gate: all 441 gender/preference combinations, direct reads/joins, forbidden
preference predicates, owner reads/edits, photo-path access, moderation, preserved
matches, blocks, hiding, departure, night expiry and removed preview functions.
The hosted moderation journey reuses existing identities for real participant
REST, Storage and WebSocket checks in `tests/helpers/discovery-authorization.ts`.
Local lint, TypeScript, the full logic gate and production build pass.
The deployed moderation/discovery journey passes on the Vercel preview with
isolated password fixture sessions, including REST, Storage and Realtime checks.
The #263 venue lifecycle/profile journey also passes locally after removing the
retired preview channel from its expected counts. Its chat-photo assertion uses
a generated 32×32 JPEG in private Storage: Chromium could not decode the hosted
favicon previously used as the fixture, independently of profile authorization.
The test-only optional image argument is a trusted Buffer generated by Sharp,
uploaded under the isolated owner UUID with JPEG content type and zero cache age;
fixture cleanup removes those bytes. It adds no application input or permission.
The browser fixture aborts only the injected Vercel feedback script, as the existing
visual harness does, because its toolbar intercepts mobile dialog controls; no
deployment protection setting changes. The first full hosted run passed
17/19 tests; its two failures were test expectations (an absent first-card primer
in an empty feed, and the removed preview subscription), corrected and verified
in targeted reruns. The full hosted gate then passed all 19 tests on `b7cfc92`
with default anonymous sessions; `d55642e` also passed all 19 tests and the final
Vercel venue lifecycle/profile/chat journey passed. Integration with #265 keeps
the explicit auth-mode argument third and moves the optional JPEG Buffer fourth.
The final merge validation follows main's ordinary password fixture default plus
the common journey's two anonymous participants; its results are tracked in PR #266.

Storage assertions use the same fresh cache nonce and `no-store` transport as the
application, and fixture uploads use `cacheControl: 0`: replaying a previously
authorized CDN response does not re-evaluate current SQL permissions. Realtime
profile edits use the owner session because the service role deliberately lacks
UPDATE on preference columns. No database permissions were widened for tests.
The preview screenshots of compatible/empty discovery, owner editing, moderation, and neutral
chat avatars were inspected at the Pixel 7 viewport; physical devices have not
been tested. E2E preflight refuses to create fixtures without that migration. Types
were regenerated and reconciled to this task, retaining nullable SQL results and
trigger-supplied fields; the unrelated remote photo-staging API was not imported.
Security advisors reported no ERROR findings. WARN findings include authenticated
SECURITY DEFINER functions (the new owner RPC is intentional and session-bound),
existing anonymous-auth policies, token-based unsubscribe RPCs, `pg_net` in public,
and disabled leaked-password protection. INFO findings concern service/helper-only
tables with RLS and no participant policies. No Auth settings were changed.
### Venue feedback (#198, 2026-09-18)

`submit_venue_feedback` accepts a required presence UUID and required text body.
The presence UUID is resolved against the signed-in profile and an unterminated
waiting or live venue night before its closing time, before any insert. Since #617
the presence may have ended (the form is offered on the screen after leaving), but
a guest with an active removal for that night is refused. Null, malformed, foreign,
ejected or expired presence IDs are refused.
The body is valid PostgreSQL text of at most 16 KiB raw UTF-8, with no NUL or
unpaired surrogate; boundary whitespace uses `private.trim_input`, with no
internal folding or Unicode normalization. The trimmed body must contain 1–500
Unicode code points. The form mirrors this rule with `isValidText`, counts code
points, and retains the draft on failure. The RPC and table check enforce the
same limit; one row per profile and venue night is enforced by a unique
constraint. A refusal leaves no feedback row and displays a localized error.
`has_submitted_venue_feedback` accepts one required venue-night UUID and derives
the profile identity from the authenticated session. Null input and unauthenticated
calls are refused. It returns only a boolean for that identity/night pair; it never
returns stored feedback or another participant's status. Feedback row SELECT is
founder-admin-only under RLS. The migration was applied to the shared development
database as remote version `20260919214445`; preview behavior was subsequently
verified on the deployed branch.

### Venue entry lifetime and owner-presence confirmation (#47, 2026-09-18)

The room's existing validated venue slug and authenticated bootstrap resolve the
venue UUID, night UUID and presence UUID. Departure and visibility writes target
that exact presence plus its owner, with `left_at IS NULL`; existing RLS and SQL
constraints remain authoritative. Departure writes use an untrimmed ISO timestamp
in UTC from the browser clock, as before; no new API/RPC or database constraint.
A successful departure write requests only `id, left_at`. If it returns no row,
an owner-scoped read of those same columns must confirm the outcome. Errors keep
the Leave dialog retryable with the existing localized error; they never count
as a successful departure.

The owner response is null (absent row) or an object with the exact expected
presence ID and required `left_at`. Null `left_at` means active; a non-null value
must be an ISO-shaped, parseable timestamp string of at most 64 characters.
Missing fields, another ID, arrays, non-string/non-null values and malformed dates
are rejected before changing the screen. Values are not trimmed, normalized or
coerced. Successful absence or a valid timestamp confirms a remote departure;
a failed or malformed read keeps the screen active and retries on its existing
poll. Reads remain constrained by participant RLS, including the owner exception
for historical presence; they do not expose another participant's attendance.

`venue_night_public_state` Realtime updates now serve only as invalidation signals:
no payload fields are cast into screen state. The existing typed, venue/night-scoped
REST projection supplies status, counters, timestamps and `updated_at`. Its
untrimmed PostgreSQL revision timestamp is compared for equality, never interpreted
as a client clock or authorization token. The existing status/terminal-reason,
integer count/threshold and timestamp database contracts are unchanged. A revision
is verified only after a successful owner check. Reconnect, foreground and online
events carry no data and force a check; concurrent signals coalesce into one
pending rerun. A second successful night read after an ended/absent presence gives
pause/end/cancellation precedence. Errors do not advance the verified revision.

Entry abort signals are memory-only and never grant access. Cancelled operations
cannot update candidates, matches, unread counts, overlays or status, including
after a slug change or explicit re-entry. Departed screens ignore subsequent
night/photo/focus/online triggers; Auth and global photo checks retain their
existing lifetimes. Logic tests cover resource states, cancellation, coalescing
and malformed owner responses; the isolated room browser journey observes HTTP
and WebSocket traffic and exercises departures, retries and recovery.

Room unread badges (#669). The Realtime `messages` INSERT payload is a
server-produced row already filtered by RLS; the room reads `id`, `match_id`,
`sender_id` and `created_at` from it and ignores a row whose `match_id` is not
one of its current matches. `id` (message UUID) is used only as a memory-only
deduplication key: a message already counted by a read is not counted again
when its event arrives later. A timed reread of the same four columns, limited
to the current matches, runs every 20 s while the room is visible and the guest
has a match; it replaces the unread counts only when no Realtime message, room
reread, like, participant change or match change happened meanwhile
(`lib/room-unread-poll.ts`). A failed read changes nothing and shows nothing.
Nothing is persisted and nothing is authorized by these values.
`scripts/test-room-unread-poll.ts`, `tests/room/unread-without-realtime.spec.ts`.

### Returning-home bio display (#209 review follow-up, 2026-09-18)

The optional, boundary-trimmed bio still accepts at most 300 Unicode code points;
normalization, API/database enforcement and form feedback are unchanged. The
returning-home profile card displays all accepted text, including 300 characters
without spaces, within its padding. Long words wrap when needed; ordinary prose
wraps at spaces. No ellipsis, line clamp, truncation or new migration is used.
`tests/onboarding/bio-layout.spec.ts` creates real profiles, checks persisted and
rendered text, and measures text bounds at 320, 375 and 393 CSS pixels. Its
unbroken-text case failed against the original deployed preview before the fix;
the ordinary-prose case passed. Physical-phone revalidation remains a separate
gate recorded in PR #255.

### Room-card bio display (#209 follow-up, 2026-09-18)

The room card uses the same unchanged 300-code-point input contract. Its two-line
preview remains intentionally clamped; tapping the card reveals the full bio,
retaining the existing vertical scroll limit for shorter screens. Both states
wrap long unbroken words within the text column instead of clipping a single
wide line or requiring horizontal scrolling. Ordinary prose still wraps at spaces.
`tests/profile/chat-preview.spec.ts` reuses its two isolated participants and test
venue through `tests/helpers/room-bio-layout.ts` to verify both states at 320, 375
and 393 CSS pixels, including the complete expanded text and a reachable like control. Before the fix, the real preview
failed the unbroken-bio width assertion (2,130 px in a 250 px column); prose passed.

### Private photo staging and bio boundary (#31/#209, 2026-09-18)

`POST /api/profile-photo/upload` keeps the bounded JSON manifest, signed owner
ticket and source/crop limits specified in the photo transport amendment below.
Its optional initial profile bio follows the current 300-code-point boundary
after trimming, with the same 16 KiB raw UTF-8 text cap. An otherwise valid
301-code-point bio returns HTTP 400 `{ error: "bio_too_long" }` before a staging
token or Storage object is created; a 300-code-point bio can proceed. The
legacy multipart finalization path enforces the same limit before image work,
and the client maps this refusal to the bio field. The database constraint and
photo RPC remain authoritative. `tests/validation/photo-staging.spec.ts`
covers the staged boundary; `photo-api.spec.ts` covers multipart.

### Photo revalidation responses (#256, 2026-09-18)

The existing `profile_photo_source` input remains a required profile UUID; its
authorized result is an unchanged, untrimmed source string or null (no visible
photo). Storage still checks participant RLS on each private download with a
fresh nonce and `no-store`. HTTP status is a numeric SDK response; absent/zero
Storage status, RPC status zero, HTTP 408/429 and 5xx indicate a temporary failure.
Other errors fail closed. No payload limits, source/path formats or grants change.

While a check is pending, the same participant's displayed image remains visible.
A null projection or definitive download refusal clears it; transient failures
keep the previous participant image until an existing synchronization retry.
Transient source/Storage and owner photo-state/version failures now
request a coalesced retry on the next visible 30-second recovery tick, even if
the durable invalidation revision is unchanged. A successful refresh stops these
retries; null projections and definitive refusals do not request retries.
Without a previous image the neutral avatar remains. New images decode before
display, failed decoding clears the image, and superseded responses are ignored.
Owner/founder review failures continue to clear the affected images, with the
same periodic retry for transient failures. In-memory,
payload-free refresh events request revalidation; a separate payload-free reset
event clears images on session-identity changes. Neither event grants access.
No private bytes are added to persistent browser storage. Browser regression
coverage lives in `tests/moderation/photos.spec.ts` alongside real RLS tests.

### CI selection, reuse and fixture Auth inputs (#264, 2026-09-18)

`scripts/ci-plan.mjs` accepts no argument, `--paths-only`, `--run` or `--github`;
unknown/multiple arguments fail before execution. `CI_BASE`/`CI_HEAD` are required,
untrimmed lowercase 40-character hexadecimal commit SHAs for PR/local selection.
Git must resolve both and their merge base. `GITHUB_EVENT_NAME` is absent locally
or exactly `pull_request`/`workflow_dispatch`; other nonempty values fail. Manual
dispatch always runs full validation. In `--github` mode it reads its checked-out
head and merge base with `origin/main` for evidence; PR mode requires a boolean
`pull_request.draft` in the runner-owned JSON event file. Missing/malformed JSON or
state fails selection. Ordinary local `--run` does not defer E2E as a draft.

Whole-PR paths use `git diff --name-only --no-renames -z base...head`; reuse uses
an ancestry check plus a direct tested-head/current-head diff. Outputs are bounded
to 16 MiB, NUL-separated, untrimmed and never shell-interpolated. Deleted and both
renamed paths count. Unknown/empty diffs select full coverage. Reuse admits only
the exact Markdown paths in `scripts/ci-reuse.mjs` and, from a raw rename-disabled
diff with full blob ids, pure renames of migrations the PR adds (same suffix and
blob, later 14-digit timestamp, absent from both bases, the PR's own migrations in
the same relative order, old timestamp absent from every other tracked file per a
fixed-string `git grep` whose exit 1 alone means no match, proven base an
ancestor of the current one); everything else must be unchanged. SHA validation precedes Git
reuse commands; missing refs refuse reuse.
Dictionary exemptions still require unchanged AST structure outside plain string
property values in the three maintained dictionaries; parse/read failure refuses
exemption. Maintained suite names are passed to npm as literal argv.

GitHub event/repository/branch/run metadata and `GH_TOKEN` come from the runner.
The read-only token queries only this repository's `ci.yml` workflow (50 recent
runs, at most 100 jobs per candidate, 30 seconds and 16 MiB per API call). Evidence
must match the exact `CI evidence v1 <base SHA> <head SHA> <docs|copy|targeted|full>
<true|false>` format, the run's source SHA, workflow path, branch and repository,
and completed/success statuses. Only `pull_request` and `workflow_dispatch` sources
qualify. The current run is excluded. Base equality and sufficient coverage are
mandatory; a newer equivalent failure/incomplete run prevents older reuse. API
errors or malformed evidence fall back to execution, never success. Reused URLs
are constructed from the current repository and run ID, not arbitrary artifact
content. Runner-owned `GITHUB_OUTPUT`/`GITHUB_STEP_SUMMARY` paths receive scope,
execution status and proof links; write errors fail the command. No secrets or
participant sessions are included. No remote-state immutability is asserted.

`E2E_FIXTURE_AUTH` is optional, untrimmed and case-sensitive: absent means
`password`; only `password` and `anonymous` are accepted, empty/other values fail
before fixture creation. A typed per-identity override preserves anonymous smoke
participants regardless of the environment default. Password credentials are
fresh UUIDs with a unique `e2e-<UUID>@example.com` address, confirmed server-side;
tokens are obtained via ordinary password login with the publishable key. The
returned user must have role `authenticated` and the requested `is_anonymous`
boolean. The administrator is limited to fixture preparation/inspection/cleanup.
All returned Auth user IDs are registered before later failures. Anonymous signup
also includes a non-secret UUID run tag in user metadata; trusted cleanup uses
tracked IDs, not user-editable metadata. No automatic Auth retries are added.

The reporter classifies observed Auth/Supabase 429/rate-limit messages as
infrastructure failures, retaining the failed result. Per-test fixture-count
annotations are internal JSON `{password: number, anonymous: number}` counters,
not browser input; the summary aggregates actual creations without credentials.
Tests cover invalid mode input, partial setup/login failure ownership, wrong
identity mode, no-session refusal, and the maintained anonymous journey. Queue
capacity/scheduling, remote quota settings, runner loss and live provider state
cannot be reproduced by local deterministic tests; see `docs/workflow.md`.

### Venue-pitch demo room CLI (2026-11-11)

`scripts/seed-demo-venue.mjs` accepts one optional command, exactly `status` (default,
read-only), `seed`, `arm` or `clear`, then only `--confirm-shared-write`, `--help` and,
for `arm` only, `--tester-profile-id` followed by a canonical UUID (versions 1 to 5,
case-insensitive, no trimming). Unknown commands, flags and missing or malformed values
are refused before any network call; write commands without the confirmation flag are
refused before any database effect. The roster in `scripts/demo-venue-roster.mjs` is a
committed, trusted input validated at startup by `validateRoster`: unique `demo-NN` keys,
unique first names of 1 to 30 code points and bios of at most 300 code points, both
already trimmed (the database checks remain authoritative), gender and 1 to 3 distinct
`interestedIn` values from `woman`/`man`/`nonbinary`, boolean `armed`, at most 8 armed.
Photo paths are derived only from that key and a fixed extension list under
`public/demo-profiles/`, else a committed placeholder. Every delete is scoped to the
test-marked `demo` venue or to Auth users tagged `venue-pitch-demo-v1`; the seed refuses
a `demo` slug owned by a non-test venue. `arm` targets the only human checked in, or the
explicit UUID, and requires that profile's active presence and matching preferences.
`test:demo-venue` covers the roster contract, feed order and armed positions.

### Development-only target for service-role tooling (#367, 2026-11-16)

`NEXT_PUBLIC_SUPABASE_URL` (environment or `.env.local`) is validated by
`developmentTargetRefusal` in `scripts/development-target.mjs` before any Supabase client
is created by `scripts/qa.mjs`, `scripts/seed-test-venues.mjs`, `scripts/seed-demo-venue.mjs`
(every command, `status` and `clear` included), `scripts/rotate-seed-passwords.mjs`, the
four real-database scripts (`test-email-delivery-e2e`, `test-email-subscriptions`,
`test-email-subscription-revocation`, `test-venue-night-lifecycle`) and the Playwright
fixtures (`tests/helpers/env.ts`). Required string, parsed as a URL without trimming;
accepted only when the scheme is `https`, the host is exactly the development project
host, and it carries no port or credentials. Any other project, a lookalike host, a
custom domain, a local stack, a missing or unparsable value refuses with one fixed
message that does not echo the value, before any network call or database effect. The
accepted project is a constant, not an input: `SEED_ALLOWED_PROJECT_REF` is retired.
Application routes under `app/` and `lib/` are not gated; they run against production.
`scripts/test-development-target.mjs` covers acceptance, each refusal and the presence
and order of the guard in every file that reads the service-role key.

`scripts/schema-fingerprint.mjs dump` takes a project ref (exactly 20 lowercase letters,
else refused before any request) and an output path; it sends fixed catalog queries in
read-only mode with `SUPABASE_ACCESS_TOKEN` and may target any project, production
included. `diff` reads two local JSON files and optional category names.

### Seed account credentials and rotation CLI (#370, 2026-11-16)

Each synthetic account created by `scripts/seed-test-venues.mjs` and the `seed` command
of `scripts/seed-demo-venue.mjs` receives a password of 32 random bytes generated
per account and per run, held only in process memory for the participant's own consent
sign-in, never printed or stored. No argument, file or roster value contributes to it.

`scripts/rotate-seed-passwords.mjs` accepts one optional command, exactly `list` (default,
read-only), `rotate` or `verify`, then only `--help`, `--scope` followed by exactly
`test`, `demo`, `other` or `all` (default `all`) and, for `rotate` only,
`--confirm-shared-write`. Unknown commands, flags and values are refused before any
network call; `rotate` without the flag prints the affected accounts and exits non-zero
without a write. Accounts are selected from trusted Auth data only: `app_metadata.test_seed`
equal to the QA or demo seed tag, any other non-empty seed tag, or an email matching
`<key>@seed.amourette.invalid` / `@seed.paramour.invalid` in full. The only write is one
Auth password update per selected account. `verify` treats anything other than an
`invalid_credentials` refusal as a failure, so a rate limit never reads as success.
`test:seed-accounts` covers the absence of any non-random password in both seed scripts,
target refusals, account selection (founder, anonymous, E2E and look-alike addresses are
never selected) and the single flag-gated write.

### Worktree preparation input (#253, 2026-09-14)

`scripts/prepare-worktree.mjs` accepts exactly one required non-null string argument,
`feature/<slug>` or `fix/<slug>`, at most 100 characters total. The slug consists of
lowercase ASCII letters/digits separated by single hyphens. No trimming or case
normalization is performed; unknown flags, extra arguments, path traversal and
shell metacharacters are rejected before Git effects. Commands use argv arrays.
The source repository comes from the helper file location and Git's canonical
common directory, never a caller-supplied destination. The target is the canonical
main root plus `--<slug>`. Occupied/unregistered or symlink destinations and existing
unattached branches are refused before fetch/creation. Existing worktrees must
match the branch and destination; they are not reset or deleted.

The optional main `.env.local` must be a regular non-symlink file. Exclusive copy
preserves any existing destination, including a symlink; values are never logged.
Missing source env produces a setup warning. Dependency installation uses
`npm ci --no-audit --no-fund` when `node_modules/.package-lock.json` is absent;
failures propagate and preserve the prepared tree for inspection/retry. Git/npm
configuration, hooks and lifecycle scripts are trusted local development inputs,
not an isolation boundary. `test:pick` covers invalid arguments with unchanged Git
state, create/resume, collisions, env symlink refusal/non-overwrite and npm argv.

### Text, syntax and normalization

Text bounds count Unicode code points after trimming. The boundary-whitespace set
is exactly U+0009–000D, U+0020, U+00A0, U+1680, U+2000–200A, U+2028–2029,
U+202F, U+205F, U+3000 and U+FEFF, matching ECMAScript `trim`. U+0085 and U+200B
are not boundary whitespace. Preserve internal whitespace and original Unicode
composition; no NFC/NFKC transformation. PostgreSQL cannot store NUL or lone UTF-16
surrogates, so application text validation rejects them too. Raw text may occupy
at most 16,384 UTF-8 bytes before trimming. Optional blank text becomes SQL `null`.
SQL normalization triggers run before workflow triggers, with CHECK constraints
protecting persisted values. Rejected submissions retain the draft and show feedback.

| Input | Maintained write contract | Enforcement / coverage |
|---|---|---|
| First name | Required, 1–30 code points; unrestricted writing systems | Profile creation/edit/wizard, profile trigger and CHECK; logic, SQL and onboarding boundary assertions |
| Bio | Optional string/null; empty → null; at most 300 Unicode code points after boundary trimming, with the existing 16 KiB raw UTF-8 cap and invalid-text rejection | Shared creation/edit field; counter emphasized from 270, 300 valid; excessive input preserved and progress/save blocked; localized singular/plural removal feedback. Trigger, CHECK and photo RPC enforce the contract; #209 migration applied remotely on 2026-09-14; application deployment and preview inspection pending |
| Message | Required, 1–2000 code points | Submit and retry guards, trigger and CHECK; logic, SQL and chat rejected-draft assertions |
| Report reason/note | Existing five reasons; `other` requires a note; note at most 500 code points | Report RPC before case creation plus table CHECK; room/chat feedback and SQL snapshots |
| Private block reason/note | Existing five reasons; every note optional, including `other`; at most 500 code points | Room/chat submit guards, table trigger/CHECK; SQL and standalone chat-block browser assertion |
| Legacy ejection note | Optional/null, at most 500 code points | Same safety-note trigger and durable CHECK; no new admin note feature |
| Gender/preferences | `woman`, `man`, `nonbinary`; preferences contain 1–3 distinct values in one dimension | Runtime profile guards, draft restoration and PostgreSQL; duplicate/null/nested-array tests |
| Marketing email | Optional signup; submitted address required. ASCII only; 64-byte local part, 254-byte complete address | All capture surfaces share `isValidEmail`; bounded JSON API, service RPC and table CHECK; syntax and exact boundaries in logic/SQL/HTTP tests |
| Marketing locale/source/consent | `en`/`fr`/`es`; existing five sources; server chooses the matching consent version | Runtime guards; RPC validates before the idempotent return; existing enums plus source/version CHECK |
| Unsubscribe token | Exactly the generator's 32 random bytes encoded as 43 unpadded base64url characters, with canonical final bits | Page, POST, one-click and SQL functions reject malformed values before hashing. Preserve case and bytes, idempotent statuses and token expiry/revocation |
| Venue name/slug/location | Name 1–120 code points; unique slug 1–80 lowercase ASCII letters/digits/hyphens; existing Paris/Europe-Paris or New York/America-New_York pairing | UI, both venue-save RPCs, triggers and table CHECKs; direct-write and invalid RPC tests |
| Night schedule/threshold | Finite valid instants; entry < launch < close; existing nonoverlap/lifecycle rules. Threshold integer 1–2147483647 | UI integer/int4 guard, existing ordered/nonoverlap rules plus finite-date CHECK; existing venue-time tests and new SQL refusal tests |
| New admin password | At least 12 code points, unchanged bytes; confirmation must match | Independent submit checks in change/reset handlers plus native feedback. Remote Auth accepted 11-character changes in an isolated test on September 11; provider enforcement remains unresolved. Do not apply this minimum to existing login passwords |
| Moderation/other admin commands | Non-null case/venue IDs and explicit allowed action/boolean; UUIDs stay typed in SQL | NULL action/case refusal before any moderation lock or mutation; legacy live/preview boolean guards. Isolated authenticated no-side-effect tests preserve authorized review/removal/restore |
| URL and relationship identifiers | Canonical UUID shape for chat IDs; bounded venue slug for room/profile lookups | Runtime route guards plus PostgreSQL UUID/FK/RLS. UUID syntax never establishes authorization |
| Onboarding draft | Object; bounded strings; allowed gender; deduplicated interests; literal adult boolean; integer step 0–5 | Bounded raw storage read and runtime guards; profile submission remains authoritative |
| Chat retry/read/typing state | Retry records belong to the current owner and match, valid message/UUID/date/state, bounded collection; finite read-marker dates; typing is a strict boolean from the expected participant | Runtime guards, retry revalidation and logic tests. Presentation state does not confer access |
| Analytics | Existing events and acquisition limits (120/160/500); optional acquisition blank → null; properties object ≤4096 UTF-8 bytes with event-specific keys | RPC raw checks, normalizing trigger and table properties CHECK. IDs are UUID strings, visible count a nonnegative int4, source/status nonblank text ≤120. No new analytics feature |
| Dormant phone | No supported participant capture; existing values/column preserved | Participant phone INSERT/UPDATE revoked; used adult-confirmation writes retained. SQL tests prove the narrower grant |
| Webhook/worker | Signed Resend envelope with valid offset timestamp, bounded typed IDs/type/recipient list; unknown event names remain accepted. Worker limit stays normalized to 1–100, default 25 | Stream caps, runtime guards, service RPC prevalidation and event/provider-ID CHECKs; signature, malformed-calendar and no-side-effect tests |

Venue URLs are derived separately from the preserved venue name. Long generated
slugs use a shortened ASCII stem plus a random suffix; names without an ASCII stem
use a generated `venue-…` identifier. Neither case shortens or transliterates the
persisted venue name. Existing slugs remain unchanged on editing.

Marketing email syntax uses an unquoted ASCII dot-atom local part: no leading,
trailing or consecutive dots; punctuation such as `+` and apostrophes remains
allowed. Domain labels contain 1–63 ASCII letters/digits/hyphens with no leading or
trailing hyphen, at least two labels and a nonnumeric final label. Preserve the
existing lowercase storage convention for the full address. Validate ASCII before
case folding so a non-ASCII character such as the Kelvin sign cannot become an
accepted ASCII address during normalization. Quoted local parts,
domain literals and internationalized addresses are outside this V1 capture
syntax; this is not a claim that every rejected address is invalid under every mail
standard. Ownership, mailbox existence and deliverability remain in #63.

### Request and photo boundaries

| Boundary | Application ceiling / rule |
|---|---|
| Subscription JSON | 16 KiB, counted from the stream before parsing; invalid root/type → 400, oversized → 413 |
| Unsubscribe JSON | 1 KiB; malformed tokens retain `invalid_token`; oversized body → 413 |
| Email worker JSON | 1 KiB; preserve default/clamped operational limit; reject an oversized body |
| Signed Resend webhook | 256 KiB before signature/JSON processing; event/provider ID ≤200 code points, event type ≤120; up to 100 recipient strings ≤254; signature header ≤4096 characters |
| Photo multipart | 5 MiB file plus 64 KiB multipart overhead, counted before parsing; this is an application bound, **not evidence that Vercel accepts it** |
| Photo submission metadata | One file and one canonical decimal revision, integer 0–2147483647; optional single profile JSON field, at most 16 KiB UTF-8. Profile object has only first_name/bio/gender/interested_in/adult_confirmed; approved text/preferences types and literal adult `true` |
| Photo content | Nonempty genuine JPEG/PNG/WebP, ≤5 MiB; declared MIME must match full image decoding. Sharp's 25-million-pixel decode budget follows #194's resource protection. #77 adds no resize/compression |
| Storage bucket | Deployed 5 MiB and JPEG/PNG/WebP allowlist; retain #194's private bucket and all upload/reader policies |
| Local onboarding JSON | At most 32,768 UTF-16 units before parsing; field strings at most 16,384 units before restoration, with UTF-8/semantic checks on submission |
| Local chat retry JSON | At most 2 MiB raw text and 100 records; submission pauses at 100 unconfirmed messages while preserving the new draft; malformed or foreign records are ignored, never retried |

Photo filenames are untrusted labels, never proof of format. The integrated #194
uploader retains its immutable owner-prefixed UUID path, private Storage, existing
decode/re-encode transformation, revision checks and atomic submission RPC. #77
adds stream bounds, MIME/full-content validation and typed profile metadata before
Storage writes. The deployed `20260911000001_validate_photo_submission_inputs`
migration rejects null/negative revisions, absent owners/paths, noncanonical paths,
wrongly typed or excessive JSON and profile values before any RPC writes/locks;
the existing #194 transaction body and grants are preserved. SQL null metadata
means replacement; explicit JSON null is invalid profile data. No participant
profile INSERT, photo UPDATE or public upload permission is restored.

### Deliberate exceptions and release dependencies

- **#194 / PR #243:** fresh GitHub verification on 2026-09-11 found the PR merged
  at 10:11 UTC (head `0f45717`, merge `601022d`) and #194 closed. Its release note
  records production deployment. The earlier draft observation is superseded.
  Its application and generated types are now integrated locally, with #77's bounded
  reader and profile metadata checks. Existing photo processing is preserved.
- **5 MiB transport:** [Vercel's documented 4.5 MB request ceiling](https://vercel.com/docs/functions/limitations)
  is smaller than the approved photo source cap, even before multipart overhead.
  A reviewed transport change (for example, a private staged upload followed by
  server decoding/submission) is now tracked in [#249](https://github.com/getamourette/amourette-webapp/issues/249).
  Neither local decoding tests nor
  a nominal 5 MiB bucket ceiling verifies that end-to-end path. #246 remains the
  automatic optimization owner and #31 the manual crop owner.
- **Auth policy:** on 2026-09-11, a disposable Auth account tagged with
  `app_metadata.e2e_run` accepted all four password changes: 11 ASCII characters,
  11 code points including an emoji, 12 ASCII characters and 12 code points including
  an emoji. The two expected refusals failed: the deployed provider does not enforce
  the approved minimum. The account was deleted and absence confirmed; no email was
  sent and no founder credentials were used. No Auth-config inspection/update tool
  or Management API access token is available in this session, so the configuration
  value remains unread and unchanged. Follow [the Auth setup procedure](../admin-password-management.md)
  to set the minimum and repeat both ASCII and Unicode boundary checks. The finding
  and required follow-up were added to existing [#196](https://github.com/getamourette/amourette-webapp/issues/196)
  at Marwane's request; the policy mismatch remains unresolved.
- **Existing data:** `scripts/input-validation-preflight.sql` reads counts only.
  On 2026-09-11 it found one incompatible first name and two incompatible venue
  locations; all returned other text/email/preferences/slug/schedule counts were
  zero, and no stored phone values were found. Marwane then identified these as
  disposable test data and explicitly authorized deletion. Targeted cleanup removed
  the one anonymous test identity/profile and its single photo through the Storage
  API, plus `wiggle-room` and `chat-e2e-edeb6f22-9161-4a46-9029-d2e55ad33fce` and
  their two closed nights. Pre-deletion inspection found no associated presence,
  matches or reports. No shared permanent QA venue was reset. Follow-up catalog
  counts confirmed all targeted records and the photo object absent; the aggregate
  preflight now returns zero for every reported incompatibility. Empty tables may
  be absent from the text aggregate. No constraint exception or text truncation was
  introduced. Recheck before applying migrations because this is a shared database.
- **Presence clocks / adult confirmation:** retain existing ownership, timestamps
  and literal confirmation semantics. No DOB collection, new clock-skew policy or
  public authorization is introduced. Scheduled-night order, expiry and overlap
  remain authoritative; the UI's same-date/next-day editor is a convenience, not a
  new maximum night duration.
- **Historical subscription runner:** `test-email-subscriptions.mjs` still assumes
  revoked direct participant writes and is not validation evidence for #77. The new
  isolated tests assert those writes stay forbidden; targeted deployed revocation
  and delivery runners need their fixture/consent assumptions checked before use.

### Validation evidence and pending checks

`test:validation` is included in `test:logic`, so the existing required CI check
executes these regressions. It exercises the real prepared SQL against an explicitly
minimal PostgreSQL/PGlite substrate, including participant grants, invalid direct
writes and moderation snapshots. It is not a full Supabase stack: Auth HTTP,
Storage, deployed RLS/trigger composition and provider transport remain separate.
The HTTP suite under `tests/validation/api.spec.ts` exercises the production Next
handlers before any Auth/service call and creates no remote fixtures. Local lint,
`test:logic`, production build and both HTTP tests passed on 2026-09-11. SQL coverage
also verifies atomic rollback when historical content prevents constraint tightening.

After integrating #194/#247, lint, the production build and `test:logic` passed.
The combined photo SQL suite also applies #77's actual profile trigger/CHECK
statements and new submission guard, including malformed-profile snapshots and
valid 30/500-code-point inputs, while retaining #194's moderation/retention tests.
The general SQL substrate now models #194's revoked participant profile INSERT
and photo UPDATE; accepted participant metadata UPDATEs exercise the constraints.

Before the batch deployment, the full anonymous Chromium run exercised 13 tests: 11 passed, including the new
authenticated photo HTTP boundary test. Two new assertions failed for test-harness
reasons (an ambiguous alert locator and an unauthorized service-role block read).
The alert now targets the actual validation feedback; the block assertion reads
through the blocker's existing owner policy. Both affected journeys passed on a
targeted rerun. No permissions or behavior expectations were weakened. This is
coverage across the full run and two corrected reruns, not a fresh all-green full
gate run after the test corrections. Disposable fixture teardown completed.

Browser coverage now includes Unicode name limits, preserving an overlong chat
draft, optional private blocking, initial photo submission, and #194's photo
replacement/moderation journeys. The photo HTTP test rejects invalid metadata,
revision, MIME, corrupt/empty bytes and oversized envelopes before persistence,
then accepts exact Unicode boundaries. The post-deployment run and direct database boundary checks are recorded below.
Vercel preview inspection was completed during final delivery, as recorded below.
On 2026-09-11, after Marwane explicitly authorized this specific correction,
`20260909000002_reject_invalid_moderation_commands.sql` was applied through the
Supabase MCP as remote version `20260911135725`, named
`reject_invalid_moderation_commands`. A fresh pre-application catalog read confirmed
the original NULL fallthrough. Post-application inspection confirmed the exact
prepared function body, unchanged signature and unchanged execution grants. The
isolated SQL suite passed immediately before authorization; no remote moderation
command or sanction was executed. Security advisor findings were identical before
and after application, including the existing authenticated SECURITY DEFINER
[advisory](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable);
the function retains its internal administrator check. Generated remote types
confirmed the existing `moderate_case` signature; unrelated #194 type changes were
not copied into this branch. This verifies deployment and isolated behavior, not
a complete remote moderation browser journey.

All nine #77 migrations are now applied: the earlier moderation NULL guard and
Marwane's explicitly authorized batch of eight. No Auth setting or PR merge was
performed. Final-delivery Git publication is separately authorized. Existing Auth and transport gaps
remain owned by #196 and #249 respectively.

Primary technical references: [ECMAScript whitespace](https://tc39.es/ecma262/#sec-white-space),
[trim semantics](https://tc39.es/ecma262/#sec-string.prototype.trim),
[PostgreSQL string functions](https://www.postgresql.org/docs/current/functions-string.html),
[SMTP sizes](https://www.rfc-editor.org/rfc/rfc5321#section-4.5.3.1),
[PGlite in-memory execution](https://pglite.dev/docs/filesystems), and
[Supabase Auth configuration](https://supabase.com/docs/reference/api/v1-update-auth-service-config).

### Applied shared-database deployment batch (2026-09-11)

Fresh read-only checks before requesting approval found no text, email/consent,
preference, venue, schedule, webhook, delivery-ID or analytics-property
incompatibilities. All 65 existing analytics rows fit the prepared property
contract. Before deployment, none of the eight names was recorded remotely, the
private photo bucket had no bucket-specific limits, and first names still allowed
50 characters. Marwane explicitly authorized the entire batch without individual
migration confirmations. Supabase MCP confirmed successful application in order:

| Migration under `supabase/migrations/` | Remote version | Effect |
|---|---|---|
| `20260909000003_input_validation_contract.sql` | `20260911145829` | Canonical text, email, preference, venue and schedule constraints |
| `20260909000004_validate_rpc_inputs.sql` | `20260911145832` | Reject invalid command arguments before effects |
| `20260909000005_validate_unsubscribe_tokens.sql` | `20260911145834` | Reject malformed unsubscribe tokens before hashing |
| `20260909000006_bound_dormant_inputs.sql` | `20260911145836` | Narrow dormant phone grants and bound analytics properties |
| `20260909000007_validate_analytics_rpc.sql` | `20260911145838` | Validate analytics RPC inputs |
| `20260909000008_bound_photo_storage.sql` | `20260911145839` | Private bucket: 5 MiB and JPEG/PNG/WebP allowlist |
| `20260909000009_validate_email_event_inputs.sql` | `20260911145840` | Validate provider event arguments and persisted identifiers |
| `20260911000001_validate_photo_submission_inputs.sql` | `20260911145842` | Validate #194 submission metadata before writes/locks |

Catalog checks confirmed all eight remote versions, the 30-code-point name CHECK,
a private 5,242,880-byte JPEG/PNG/WebP bucket, denied participant phone/photo writes,
denied direct profile/subscription INSERT, denied analytics TRUNCATE, and preserved
adult-confirmation UPDATE. Security advisor findings were unchanged, with no ERRORs.
Remote types were regenerated and compared: only the existing documented manual
corrections (trigger-filled likes fields and nullable RPC arguments/results) differ
from the generator. They were preserved; no type shape changed in this batch.

The batch changes shared database behavior immediately. It did not rewrite or
delete participant content, change Auth configuration (#196), solve the Vercel
upload transport (#249), or publish local application changes. The subsequent
Git publication and preview inspection are recorded below.

Post-deployment verification exercised the production build against the shared
development database. `npm run test:e2e` built successfully; four Chromium tests
passed, while nine stopped during anonymous fixture creation because Supabase's
signup rate limit was reached. The documented `E2E_FIXTURE_AUTH=password` local
fallback reran those nine with isolated confirmed accounts: eight passed. The
remaining photo moderation journey timed out at the admin gate; its trace showed
an unsuccessful `am_i_admin` network request (status -1) and the sign-in screen.
This does not establish a database permission regression or its underlying network
cause. No Auth limits, grants or test expectations were weakened.

The unchanged remaining journey passed on a targeted password-fixture rerun
(54.9 seconds). All 13 journeys therefore have post-deployment passing evidence
across the initial run and explicit reruns. That evidence alone was not a clean,
complete anonymous gate run; the subsequent full run below closes that gap.
After the final rerun, aggregate checks found zero remaining E2E-tagged Auth
accounts and zero `e2e-` venues created during the preceding 30 minutes.

A subsequent `npm run test:e2e` on September 11 passed the production build and
all 13 Chromium mobile journeys in one anonymous-fixture run (2.7 minutes), with
no retries or password fallback. Hosted checks and preview verification followed
during final delivery, as recorded below.
Post-run cleanup checks found zero E2E-tagged Auth accounts and zero `e2e-` venues
created during the preceding 15 minutes.

The passing photo boundary test also bypassed the application with ordinary
participant REST writes: PostgreSQL rejected 31-code-point names, 501-code-point
bios, excessive raw padding and duplicate preferences without changing the saved
profile. Exact 30/500 boundaries passed; ECMAScript boundary whitespace normalized
correctly, including an optional blank bio becoming null. Participant phone writes
remained forbidden. A malformed service-only photo submission was rejected before
changing the photo revision or displayed/pending pointers.

### Final-delivery preview inspection (2026-09-11)

The inspection below covered rendered input states, not successful photo upload
on Vercel. The September 14 finding below supersedes the earlier conclusion that
preview validation was sufficient for review readiness.

The agent inspected the real Vercel deployment of application commit `5191d76`
at [the branch preview](https://amourette-webapp-git-feature-input-validation-873ed8-tothe-moon.vercel.app),
using the existing project automation credential without changing deployment
protection. Two temporary Playwright inspection scripts used the repository's
isolated confirmed-account fixtures and teardown; 17 screenshots were visually
reviewed locally, not published with credentials or test sessions.

- At 360×800: onboarding empty/disabled, 31-code-point refusal, 30-code-point
  acceptance, unsupported-photo feedback, and email syntax errors in EN/ES.
- At 390×844: profile name/bio errors in EN/FR, an intact rejected chat draft,
  sending feedback, required/overlong report notes and optional private-block notes.
- At 1280×900: venue-name refusal and the 11-code-point new-password refusal.
- At 360×800: keyboard Tab/Enter sending, confirmed message feedback, Escape
  dismissal with restored profile-trigger focus, and report validation focusing
  the note. At a reduced 360×430 viewport, the report remained scrollable and its
  cancel action reachable. Reduced-motion preference was enabled.

Error copy, focus outlines, wrapping and action placement were readable in the
inspected states, with no horizontal page overflow. All fixture accounts and
venues were removed; a post-inspection aggregate check found zero recent leftovers.
This is real Chromium browser inspection with mobile emulation, not physical
iOS/Android keyboard or camera testing. It does not validate Vercel uploads at
the full 5 MiB source limit (#249), paid photo review, real email delivery or the
provider password policy (#196). Both required hosted checks passed on `5191d76`;
the final documentation-only commit must also pass them before Ready for review.

### Preview upload configuration blocker and resolution (2026-09-14)

Marwane reported five HTTP 400 photo submissions on the #208 preview on September
11 between 20:23 and 20:24 UTC, with successful authentication but no observed
Storage or submission-RPC calls. That deployment (`2b54906`) contains #194's upload
route and does not contain #77's new application guards.

A read-only Vercel environment inventory found `SUPABASE_SERVICE_ROLE_KEY` scoped
to production and only two preview branches: `feature/admin-photo-replacement`
and `feature/empty-room-states`. No general preview value or override exists for
#208 or #77. The public Supabase URL/key are available to both preview and
production. The server client is constructed after decoding the image; constructing
it without this key throws `supabaseKey is required.`. Both routes catch that
exception and incorrectly report HTTP 400 with an empty JSON body.

The failure was reproduced independently on the immutable #208 deployment
`amourette-webapp-3bp2d8a7e-tothe-moon.vercel.app` and #77's branch preview. Each
request used a newly created isolated confirmed fixture account, a fully decoded
32×32 JPEG of 275 bytes, revision zero and valid profile metadata. Both returned
400 `{}`, with no profile or Storage object created. Both accounts were removed.
This establishes a reproducible configuration blocker independently of the
original participant's image. The historical Vercel log query returned a tooling
HTTP 400; the five original requests were not independently re-inspected.

Before review readiness, configure the existing server-only key for the affected
trusted preview branches, redeploy them and verify successful profile creation
with isolated fixtures on the actual deployment. Missing server configuration
should also be distinguished from invalid image input in the upload response.
No Vercel configuration, application code or database schema was changed during
this diagnosis. Earlier local/CI upload tests had the service key and therefore
did not detect this deployed configuration gap. This is separate from #249's
large-upload transport limit and from the tested #77 database constraints.

Marwane then approved a common Preview configuration instead of repeating the
setup for each new branch. The existing development service key was added as one
sensitive project-level `SUPABASE_SERVICE_ROLE_KEY` targeting Preview with no
`gitBranch` restriction. A fresh inventory confirmed the new default and unchanged
existing variables, including production and the two prior branch overrides.
New previews inherit the default automatically; the two affected previews were
explicitly redeployed to receive it.

| Branch / code | New deployment | Verified browser outcome |
|---|---|---|
| #77 / `dfaadf5` | `dpl_5urAs9qHzv2PNVtBtXtCjcBVVEdy` | Anonymous photo onboarding passed |
| #208 / `2b54906` | `dpl_ziesCQT45ykHPDPZLVuAGrgQu7XD` | Anonymous photo onboarding passed |

Both stable branch aliases now target these ready deployments. A Chromium mobile
journey completed the real onboarding form, uploaded the same valid 32×32 JPEG,
received HTTP 200, and verified the saved profile, displayed photo pointer, one
Storage object and active venue presence. Each journey used an isolated anonymous
account and venue, removed by the existing teardown. The first diagnostic test
queried presence while the room still showed its welcome screen; it was corrected
to wait for asynchronous check-in, keeping the same assertion. Both corrected
journeys passed in approximately ten seconds each. No application code, migration,
production setting or deployment protection was changed for this fix.
Post-test aggregate checks found zero remaining E2E accounts and venues created
in the preceding fifteen minutes. The workflow and environment example now state
the shared Preview requirement and the successful deployed-upload check.

## Historical audit and approved product discussion (2026-09-09)

The remainder records the pre-implementation audit and staged approvals. Its pause
statements and observations are retained as history; use the current contract and
validation status above for ongoing work.

## Approved text contract

Marwane approved this block after reviewing the inventory:

| Field | Required state | Limit after boundary trimming |
|---|---|---|
| First name | Required, nonempty | 1–30 Unicode code points |
| Bio | Optional | At most 500 Unicode code points |
| Message | Required, nonempty | 1–2000 Unicode code points |
| Report note | Required and nonempty for reason `other`; otherwise optional | At most 500 Unicode code points |
| Block note | Always optional, including reason `other` | At most 500 Unicode code points |

Remove leading/trailing whitespace; whitespace-only input is empty. Preserve
internal spaces. Use the same Unicode code-point count in every enforcement layer,
not UTF-16 code units or grapheme clusters. Reject overlong submissions with clear
feedback rather than silently truncating persisted content. Preserve accents,
apostrophes, hyphens and non-Latin writing systems in names; do not introduce an
ASCII letters-only filter. The final rule block also approved storing optional
blank text as `null`. The exact shared whitespace definition, Unicode normalization
and raw payload caps still need to be specified; this approval does not silently
decide them.

These are approved target rules, not a claim that the implementation already
enforces them. All three proposed rule blocks have now been reviewed, but Marwane
explicitly requested that implementation not start yet.

## Approved marketing-email contract

Marwane approved the following capture scope for V1:

- Marketing signup stays optional in the participant journey. Submitting that
  signup requires a complete address shaped as `local@domain.extension`, with the
  same validation at every capture surface and enforcement boundary.
- Trim surrounding whitespace and reject internal whitespace.
- Accept ASCII addresses only for V1, with at most 254 bytes in the complete
  address and 64 bytes before `@`. Within ASCII, bytes and characters coincide.
- Preserve aliases such as `name+tag@example.com`: do not remove plus tags or
  dots, and do not restrict signup to a list of popular mailbox providers.
- Reject malformed or overlong addresses with appropriate feedback. Syntax
  acceptance does not establish mailbox existence, ownership or deliverability;
  that work remains in #63.

ASCII-only support is an explicit V1 product restriction, not a claim that
internationalized addresses are invalid. End-to-end transport support must be
verified before expanding that scope. Existing casing behavior was not changed
or newly approved in this discussion; its cross-layer consistency remains part
of implementation review. This contract applies to marketing capture, not a new
restriction on existing founder Auth accounts.

Reference: [SMTP length limits](https://www.rfc-editor.org/rfc/rfc5321#section-4.5.3.1)
and [internationalized SMTP](https://www.rfc-editor.org/rfc/rfc6531).
The 254-byte address limit reserves the enclosing punctuation within SMTP's
256-byte path limit; the local-part limit is 64 bytes. The complete syntax rule
must also specify domain-label and local-part structure without silently treating
every address containing an `@` and a dot as acceptable.

## Approved remaining-field contract and scope

Marwane approved the final proposed block while explicitly keeping implementation
on hold:

| Input | Approved target rule |
|---|---|
| Dating preferences | 1–3 distinct choices from the existing allowed values |
| Photo | Nonempty genuine JPEG, PNG or WebP image, maximum 5 MiB; verify actual file content |
| Venue name | Required, 1–120 Unicode code points, using the approved text counting policy |
| Venue URL slug | 1–80 ASCII lowercase letters, digits or hyphens; unique |
| Launch threshold | Strictly positive integer |
| Schedule | Valid dates, entry before launch before close, no overlapping nights |
| New admin password | Retain the 12-character minimum and verify its enforcement in Supabase Auth; existing login passwords are not subject to a new minimum |
| Optional blank fields | Store optional blank text as `null` |

Reject invalid commands before any side effect, especially absent moderation
actions. Bound file/request sizes at the server and validate external identifiers,
arrays and restored browser data at runtime. Exact endpoint byte caps and relevant
platform constraints still require technical verification before implementation;
approval of a file limit is not proof that every upload path supports that size.

The photo cap is retained for this alignment task, not justified as an optimal
long-term product limit. It originated in commit `7d1a1a7` on 2026-06-20 without a
documented rationale for the exact value. Automatic resizing/compression before
upload is tracked separately in [#246](https://github.com/getamourette/amourette-webapp/issues/246),
covering onboarding and replacement, with source/output limits to decide there.
[#31](https://github.com/getamourette/amourette-webapp/issues/31) remains the related
manual crop/resize task. Coordinate upload/moderation with #194 and filename handling
with #159; do not implement photo optimization inside #77.

The future-field framework remains part of #77: engineering conventions, a
development/PR checklist, a maintained field contract and tests in the existing CI.
No implementation, migration, commit, push or shipping is authorized at this stage.

## Method and limits

Inspected all application forms, API routes, browser-storage readers, shared helpers,
local migrations and generated types. Queried the configured shared Supabase project
read-only for columns, CHECK constraints, functions, write policies/grants, migration
history and Storage bucket configuration. Confirmed that the MCP project matches the
application environment. Generated current types in memory for comparison only.

No application code, migration, remote data or configuration changed. No participant
records were read. Findings below are source/catalog analysis, supported by pure SQL
and JavaScript expressions where stated; rejected writes and browser journeys have
not been exercised. Auth provider settings, platform-wide request/upload ceilings,
and the server upload path from the separate photo work remain unverified.

## Deployment drift to reconcile before implementation

- The local first-name migration sets 30, but remote `profiles_first_name_check`
  still accepts 1–50 after SQL trimming. Do not assume a checked-in migration ran.
- Remote `photo_moderation` and `photo_conflict_status` migrations from September 9
  add four photo tables, nullable `profiles.photo_url`, a private bucket and a new
  service-only submission RPC. This branch still uploads directly and treats the
  photo URL as required public text. Coordinate with #194; do not overwrite that
  schema or regenerate unrelated changes into #77 blindly.
- Remote analytics objects exist in local generated types, but their original
  definitions are not in this branch's migrations and no runtime analytics caller
  was found here. Their callable input surface still belongs in the inventory.
- Remote migration versions can differ from local filenames. Compare migration
  names and actual definitions, not just timestamps.

## Inventory

“Required” describes the write contract unless the row explicitly distinguishes UI
and DB. Limits below are observed behavior, not a new specification. SQL text
length counts characters/code points; the browser's native `maxLength` uses UTF-16
code units. Neither is a user-perceived grapheme count.

| Input / surface | Observed UI and application rule | Remote enforcement / discrepancy |
|---|---|---|
| Profile `first_name` — creation and edit | Required string; JS trim; 30 native input units and 30 code points at submit; no alphabet restriction | NOT NULL; `length(trim(first_name))` 1–50. Raw stored length and full whitespace normalization are not bounded by this check. Local migration says 30. |
| Profile `bio` | Optional string; JS trim; empty becomes `null`; 500 native input units and 500 code points at submit | Nullable text, raw length ≤500; empty strings and whitespace-only text also accepted. |
| Profile `gender` | Required choice: `woman`, `man`, `nonbinary`; shared TS union; submit checks nonempty | NOT NULL and matching CHECK. TS row remains `string`; runtime casts do not validate external values. |
| Profile `interested_in` | At least one choice from the same set; UI toggles distinct values | NOT NULL text array; cardinality 1–3 and allowed membership. Duplicate values and multidimensional arrays are not excluded. Draft restoration filters allowed values but retains duplicates. |
| Profile photo bytes / MIME / filename | Required on creation, optional replacement; JPEG/PNG/WebP; ≤5 MiB; picker advertises broader `image/*`; no explicit nonempty-byte check; path includes original filename | Review API repeats MIME/size checks only when review is enabled; no content decoding or pre-parse body cap there. Remote bucket has no bucket-specific size/MIME caps, is now private and has no participant upload policy. New service-only photo RPC checks path, fresh object, metadata size 1–5 MiB and MIME; its uploader is absent here. A null bucket cap is not proof of unlimited platform uploads. |
| Profile `photo_url` / new photo path | This branch writes a generated public URL and requires it | Remote column is nullable unrestricted text after photo work; service RPC uses an owner-prefixed `.jpg`, `.png` or `.webp` path. Local row/insert/update types are stale for this column. |
| Private adult confirmation | Required boolean in onboarding; app writes client time as `adult_confirmed_at`; not requested again on normal edits | Nullable timestamp, ownership RLS; `check_in` requires non-null. No chronology check. New photo-creation RPC checks confirmation and writes DB time. Do not replace this with DOB collection. |
| Private `phone` | No current input or application writer found | Nullable unrestricted text, owner-write policies. Dormant writable column: explicitly retain as unused or restrict; do not invent a phone feature. |
| Marketing email — landing, live popup, waiting/empty room, preferences | Required through shared helper; JS trim + lowercase; simple `local@domain.suffix` regex. Only room surfaces have native max 254; landing disables native validation; preferences uses native email validation without a max | Service RPC requires a dot too; table CHECK only requires `local@domain`; neither RPC nor table has a length cap. Direct participant subscription writes are revoked. `abc@gmailabc` is rejected by the current shared helper/RPC: the issue's motivating example is not the full current behavior. Syntax never proves ownership or delivery (#63). |
| Marketing `locale` | `en`, `fr`, `es`; selected/preferred locale and API allowlist | Required text with matching CHECK. |
| Marketing `source` | `landing`, `room_popup`, `waiting_room`, `empty_room`, `subscription_management`; API allowlist | Required text with matching CHECK. No free-form source. |
| Consent / `consent_version` | Checkbox on room/preferences surfaces; landing uses submission and displayed copy. Server chooses the version from source; client sends email/locale/source only | Required nonblank version in DB, no max or source/version pairing CHECK. Client-controlled version is not accepted by this API. Consent UI evidence is separate from mailbox ownership. |
| Subscription JSON envelope / Authorization | JSON parsed with a TS assertion; individual field checks; Bearer token validated through Auth before service write | Root JSON `null` reaches `input.email` outside the parse catch and throws. No explicit application body-size ceiling. Wrong-shape/type cases need consistent 400 responses. |
| Unsubscribe token — page, JSON POST, one-click query | String from URL/body; missing or invalid JSON becomes invalid token; no length/format cap | Generator emits 32 random bytes as 43-character unpadded base64url; validators hash arbitrary strings and check expiry/revocation. Preserve case and exact bytes, and existing idempotent status behavior. Do not trim or lowercase tokens. |
| Chat `body` | Required after JS trim; native max 2000; submit and retry have no independent max check | NOT NULL; `length(trim(body))` 1–2000. Raw padding can exceed the nominal cap, and SQL trim does not reject all JS-whitespace-only strings. Matching membership, liveness, presence and block rules remain separate authorization requirements. |
| Chat message/match/sender IDs | Strings in TS; new message UUID generated for retry identity; route match ID forwarded to typed queries | UUID types, FKs, message PK, sender/match RLS. Malformed IDs need controlled UI errors; a valid UUID alone never establishes authorization. |
| Report reason | Fixed set: `harassment`, `fake_profile`, `underage`, `unsafe_behavior`, `other` | RPC allowlist plus NOT NULL table CHECK. Reporter derives from Auth, target/night are UUIDs and shared-night existence is checked. |
| Report note | Optional except `other`; JS trim, blank → `null`; native max 500, both room and chat | RPC requires SQL-trimmed note for `other`; nullable raw length ≤500 in table. Whitespace and counting mismatch; `other` requirement lives in RPC, not a table CHECK. |
| Block reason / note | Same reasons; default `unsafe_behavior`. Room allows blank `other` note; chat requires one. Notes trim to `null`, native max 500 | Reason required/allowlisted; note nullable, ≤500; no conditional requirement. Product choice must settle the room/chat disagreement without adding friction to blocking. |
| Block IDs / venue context | Actor/target UUIDs, optional venue ID; UI supplies current context | FKs, no-self CHECK, unique pair, actor RLS. The note's existence must not substitute for permission checks. |
| Room venue slug / profile `venue` query / `edit` query | Slug used for lookup; profile resolves venue before choosing return destination; edit only when exactly `1` | Slug stored as unique required text matching `[a-z0-9-]+`, no max. Lookup does not itself require a UUID. Validate route input without introducing alternate destinations. |
| Likes / check-in / scan / chat-start identifiers | IDs selected from app data; RPC parameters or direct typed writes | UUID/FK/ownership checks; check-in derives actor/night, like trigger derives night/expiry from shared visible live presence. Broader compatibility/concurrency work belongs to #227/#229/#231. |
| Presence `is_visible`, `last_seen_at`, `left_at` | Boolean toggle and client timestamps on own presence | Typed columns, ownership/night RLS and scoped update grants; no field chronology CHECK found. Server time/clock-skew policy needs an explicit decision if changed. |
| Admin sign-in email / current password | Email trimmed; login uses native required email; recovery click checks only nonempty. Password passed unchanged | Supabase Auth owns validation and secrets, plus admin membership gate. Live Auth email/password policy was not inspected. Do not apply marketing normalization or new-password minimum to existing login passwords. |
| Admin new password / confirmation | Native required/min 12 on both fields; handler checks equality; no explicit JS minimum or max; never trimmed | Supabase Auth is authoritative; deployed policy alignment unverified. Confirmation is local-only and is not persisted. |
| Venue `name` | Required after JS trim; no max | `save_venue_details` checks SQL-trimmed nonempty; table only NOT NULL. Authenticated admins also have direct INSERT, so RPC-only rules are not durable table invariants. |
| Venue `slug` | Generated from lowercased name, ASCII normalization, hyphens; retained on edit; no max | RPC/table pattern and unique constraint. Leading/trailing/repeated hyphens allowed by DB pattern. Non-Latin-only names can generate empty slug. No canonical size yet. |
| Venue `city`, `timezone` | Paired Paris/Europe-Paris or New York/America-New_York choices | Current details RPC checks rollout values/pair, but nullable city plus SQL null logic leaves gaps. Older callable `save_venue_configuration` lacks the same rollout validation; direct admin INSERT has only column types. |
| Night date, entry, launch, close | Required date/time; venue-local resolver rejects DST gaps/ambiguities; launch later on same date; close may roll into next date; overlap feedback | Required timestamps; ordered times, no overlapping nonterminal nights, future close and edit lock enforced. RPC/table do not require finite timestamps or all the UI's same-date/next-date restrictions. These restrictions need classification as product invariant vs UI convenience. |
| Night launch threshold | Number input, min 1, default native integer step; JS `Number` conversion; no max | Required SQL int4 >0. App type is broad `number`; no explicit finite/integer/range validation in handler. Decide whether an operational upper limit is needed beyond int4. |
| Admin moderation action / case ID | Buttons use `review`, `remove_for_night`, `restore`; UUID case ID | Admin-only `moderate_case`: `p_action NOT IN (...)` does not reject SQL NULL. NULL skips review/restore and reaches removal. Confirmed by source and SQL null expression, not an executed sanction. |
| Other admin actions / booleans / ejection note | Named RPCs for open/launch/close/reopen/cancel/delete; profile-preview toggle; legacy ejection reason/note RPC remains | UUID existence/admin checks; ejection note has no length CHECK. Legacy `set_venue_live(NULL)` takes its close branch, but authenticated/anon EXECUTE is revoked remotely, making it a latent privileged-path issue. |
| Delete-venue typed confirmation | Must exactly match venue name before UI sends UUID | Deliberate local mistake-prevention step, not a secret or DB authorization input; server checks admin and deletion eligibility. |
| Local onboarding draft | Checks scalar types, allowed genders, strict adult boolean; step accepts any number; strings unbounded at load | Browser data is untrusted; storage has no DB contract. Profile submit rechecks text; restored step/array deduplication and bounds need explicit handling. |
| Local chat retry records / read markers | JSON asserted as `StoredMessage[]`; broken parses caught; read markers parsed as dates | Object elements, lengths, IDs, owner/match, timestamps and collection size lack a full runtime guard. Retry sends restored content; RLS remains the write authority. |
| Realtime typing payload | TS assertion; checks `profile_id !== me.id` and truthy `typing` | No strict payload object/boolean check or explicit expected-other-ID check in handler; channel authorization is a separate concern, not proved by a payload validator. |
| Language preference / UI dismissal markers | Supported locale guard and fallback; local/session markers control presentation | Local-only state; cannot authorize venue access, consent ownership or admin actions. |
| Analytics event/session/acquisition values | No runtime caller in this branch; callable RPC still exists | Six event names; session length 8–120; QR/source/medium ≤120, campaign/content ≤160, referrer ≤500. Optional acquisition text SQL-trimmed to null. |
| Analytics `properties` | JSON value in generated types | RPC allowlists keys per event but not their value types/sizes. Table has no object/size/value-shape CHECK; authenticated direct INSERT remains granted. Include inactive callable paths when settling scope. |
| Email worker `limit` / secret | Service endpoint checks Bearer secret; default 25, numeric truncation and clamp 1–100; parse failure defaults | Intentional operational normalization rather than user-form rejection. Check finite values; no explicit request-size ceiling. Never persist the secret as field data. |
| Resend webhook envelope, IDs, timestamp, recipient | Signed raw body verified before processing; five-minute signature window; JSON asserted, then truthiness checks; optional recipient array accessed at index 0 | Signature establishes provider origin, not shape. Root null, wrong field types, malformed dates and nested values need guards; no application payload ceiling. SQL persists provider IDs/types without length caps. Preserve unknown-event forward compatibility deliberately. |

## Priorities and proposed rules for discussion

1. **Reject invalid administrative commands before any mutation.** Explicit NULL
   checks for action/boolean/required RPC inputs, starting with `moderate_case`.
   Preserve admin authorization; malformed founder requests must never imply a
   sanction. Include a no-side-effect rejection test with isolated fixtures later.
2. **Approved product text limits:** first name 30,
   bio 500, message 2000, safety note 500. Align required/optional states and
   boundary errors. Reject overlong submissions instead of silently truncating
   saved content. Review existing rows before any tightening migration.
3. **Approved text counting policy:** Unicode code points for persisted text,
   trim boundary whitespace, preserve internal spaces and accents. Optional blank
   text → null was approved in the final block. Native `maxLength` alone cannot express
   code-point limits. Unicode NFC and the exact whitespace set remain unspecified;
   grapheme counting was not selected. Validate raw payload bounds too: a
   post-trim length check alone leaves arbitrarily padded input possible.
4. **Approved email scope:** use the marketing-email contract above across capture
   surfaces/API/RPC/DB: ASCII for V1, 254 bytes total and 64 before `@`, boundary
   trimming, no internal whitespace, aliases preserved and no provider allowlist.
   Specify the detailed local/domain syntax in the implementation contract. #63
   retains ownership/deliverability work.
5. **Approved safety-note rules:** retain a required explanation for report reason
   `other`; an optional note for every private block lets users block quickly.
   Align room/chat behavior with the approved text contract above.
6. **Approved preferences:** 1–3 distinct allowed values. Specify one-dimensional
   payload validation and reject malformed external structures.
7. **Approved admin and technical block:** venue name 1–120, slug 1–80, positive
   integer threshold, valid ordered/nonoverlapping schedules and a 12-character
   new-password minimum. Runtime guards and server payload limits are approved;
   precise endpoint ceilings, token format and unused admin-note bounds still need
   technical specification. Preserve multipart overhead and legitimate signed
   provider events rather than inferring one global limit from a text field.
8. **Coordinate overlapping work.** Photo transport/moderation and nullable photo
   types with #194; discovery/write authorization with #227/#231; edit consequences
   with #229/#230. High-risk findings must be fixed here or linked to concrete
   follow-up scope before #77 is complete. No follow-up issue was created in this
   initial audit. Photo optimization was subsequently captured in #246. Analytics,
   dormant phone writes and legacy RPC disposition need review.

## Evidence and existing coverage

Primary local sources:

- [Profile rules](../../lib/profile.ts), [profile submit/upload](../../app/profile/page.tsx),
  [draft readers](../../app/profile/draft.ts), [field widgets](../../app/profile/fields.tsx).
- [Shared email validation](../../lib/email-subscriptions.ts),
  [subscription route](../../app/api/email/subscribe/route.ts),
  [email subscription migrations](../../supabase/migrations/20260728000001_canonical_email_subscriptions.sql),
  [delivery foundation](../../supabase/migrations/20260802000001_resend_email_delivery_foundation.sql).
- [Room safety forms](../../app/v/[venueSlug]/_room/safety),
  [chat writes and safety forms](../../app/chat/[matchId]/page.tsx),
  [current moderation/admin RPC definitions](../../supabase/migrations/20260729000001_admin_review_corrections.sql).
- [Core SQL constraints](../../supabase/migrations/20260619000001_bloc0_core_schema.sql),
  [local first-name tightening](../../supabase/migrations/20260904000001_limit_profile_first_name_to_30.sql),
  [current venue UI](../../app/admin/VenueDetail.tsx), [venue-time logic](../../lib/venue-time.ts),
  [Auth operating contract](../admin-password-management.md).

Read-only expression checks confirmed: `length(trim(E'\t\n')) = 2` in PostgreSQL
versus JS trim length 0; 10,000 leading spaces plus `x` passes a trimmed-length
check of 1 while the stored string is 10,001 characters; `😀` is one SQL character
and one JS code point but two UTF-16 units; repeated preference values satisfy the
existing membership check. `NULL NOT IN (...)` returns NULL, not true.

Existing `test:logic` covers lifecycle/entry/admin/time/email/chat behavior but has
no unified field-boundary contract. Email UI checks largely inspect source/copy;
onboarding/chat Playwright journeys cover important interactions rather than the
full validation boundary set. `test-email-subscriptions.mjs` still expects direct
participant writes to succeed, conflicting with later write revocation; do not
reuse it as proof of the current subscription path. Inspect and adapt the current
revocation/delivery tests instead of restoring revoked permissions.

After rules are approved, target pure validation tests plus authenticated direct
write/RPC rejection tests and selected browser feedback states. Cover min/max ±1,
empty/whitespace/null, Unicode, duplicate/nested arrays, malformed JSON and IDs,
oversized raw input, and admin no-side-effect failures. Follow the existing full
review gate and preview inspection; none ran for this documentation-only audit.

## Future-field framework to finalize after alignment

The founder approved making validation part of each future field's work, rather
than repeating the whole audit per feature. Proposed concrete delivery:

- A short durable requirement in `AGENTS.md`, applicable to added **and changed**
  inputs, including API/RPC/URL/file/realtime values outside visible forms.
- A checklist in `docs/workflow.md`: type and required/null behavior; normalization;
  allowed values; min/max and units; trust boundary and DB invariant; user error;
  tests; types/migration; intentional exceptions and deployment coordination.
- Evolve the reviewed inventory into a maintained field contract. Clearly separate
  observed bugs from approved rules so this dated audit does not become misleading.
- Put a concise validation prompt in the PR template/review workflow; this branch
  currently has no PR template. Describe covered boundaries or why not applicable.
- Run committed contract tests in the existing logic/CI gate. Tests detect covered
  drift; they do not discover every new input automatically. Agents and reviewers
  remain responsible for adding coverage with each behavior change.

The exact contract layout and checklist are proposals. No new validation framework,
dependencies, CI code or PR template was implemented at this stage.

## Photo transport amendment — 2026-09-14 (#249, #31)

- Source files remain static JPEG/PNG/WebP, 1–5 MiB and at most 25 million
  decoded pixels. Full decoding and MIME matching remain server-side.
- `POST /api/profile-photo/upload` accepts authenticated JSON up to 20 KiB:
  exact MIME, integer source byte size, nonnegative revision through 2147483647,
  optional existing validated profile fields, optional crop. Crop has exactly
  four finite percentage numbers (`x`, `y`, `width`, `height`), positive size,
  and a rectangle inside the oriented source.
- A non-upsert signed token permits direct upload to one private staging path.
  The HMAC ticket binds owner, path, manifest and a ten-minute expiry. Finalization
  accepts only `{ticket}` JSON up to 40 KiB; the ticket itself is capped at 32 KiB.
  It verifies ownership/signature/expiry before download or deletion, then checks
  actual byte size/type and decoded content. Existing bounded multipart requests
  remain accepted for already-loaded clients; new clients send no photo bytes
  through Vercel.
- Uncropped image payloads are not re-encoded. Identifying metadata is removed;
  orientation and rendering information are preserved. Crops save native pixels
  as lossless PNG (16-bit when appropriate), without resizing or JPEG compression.
  Crop output exceeding 50 MiB fails with `crop_too_large` and tighter-crop guidance.
- Initial profile creation and profile editing both open the crop dialog before
  accepting a selected file. Confirmed onboarding drafts retain the original
  file plus the four-number crop in IndexedDB for at most 24 hours, keyed by
  the anonymous user. Restore revalidates MIME, source size and crop bounds,
  reconstructs only a display preview, and drops invalid/corrupt drafts.
  Cancellation keeps the previous selection. The signed server manifest remains
  the authoritative crop validator; a browser draft never grants access.
- The crop dialog's alternate file input accepts JPEG/PNG/WebP up to 5 MiB and
  rejects empty or oversized files before replacing the current crop candidate.
  Canceling the native picker leaves that candidate intact; malformed selections
  get inline feedback. The server still verifies the selected bytes and manifest.
- Returning-screen photo recovery reads the current owner's
  `photo_invalidation.revision` as a nonnegative safe integer. A missing row
  leaves the initial state unchanged; malformed or failed reads trigger a
  conservative photo access refresh. An unchanged revision leaves the visible
  image mounted; a changed revision triggers the existing authorized source
  and Storage recheck. Visibility and network-return events still force an
  access recheck, including for founder-inspected photos whose access can change
  without the founder's own revision changing. RLS limits the revision read to
  the signed-in owner.
- Staging has no participant read/list/update/delete policies. Final files remain
  service-written, immutable unique paths under the existing moderated lifecycle.
  Revision conflicts cannot delete another successful attempt's final object.
  Verified staging is removed after finalization; abandoned files older than
  three hours are collected by the service-only cleanup RPC (upload tokens last
  two hours). Unknown RPC transport outcomes defer final-object deletion to the
  existing unreferenced-object collector.
- Deployment prerequisite: founder-approved migration
  `20260915000001_private_photo_staging.sql`; verify the project's global Storage
  limit permits 50 MiB, regenerate DB types and run security advisors after apply.
  Local image fidelity/ticket tests and PostgreSQL tests cover these boundaries;
  signed Storage transport and preview checks require the migrated shared project.

### #209 implementation verification — 2026-09-14

The maintained bio limit above supersedes the dated 500-character inventory.
Counter and inline errors are associated through `aria-describedby`; they are not
live regions. Raw input stays editable without `maxLength` or truncation. Existing
bounded localStorage drafts retain excessive bios; restoration cannot reach the
final preview until the bio validates. Legacy profile reads preserve the bio.
Dedicated server-error state clears on bio edits; confirmation refusals return to
the bio step and focus the field. EN/FR/ES include counters and singular/plural
removal messages; other invalid text gets separate feedback.

Photo submission retains its request and profile JSON byte caps. An otherwise
valid profile whose bio exceeds 300 receives HTTP 400 `{ error: "bio_too_long" }`
before decoding/review/upload. The client routes this to bio feedback. SQL length
refusals use `bio_too_long`/23514; `profiles_bio_check` is also recognized without
classifying unrelated constraints as bio errors. RPC failure still removes the
uploaded object. See the 2026-09-14 decision for the authorized test-profile cleanup.

The new migration runs in the isolated photo SQL suite, including preflight
refusal without data changes, exact Unicode boundaries, raw payload rejection,
RPC refusal snapshots and existing photo transitions/grants. The shared migration
was subsequently authorized and applied (see deployment verification below).
Vercel mobile inspection remains pending; no preview has been pushed for this task.

Pre-deployment verification: lint, the complete logic gate (including isolated PostgreSQL)
and the production build passed. The full Chromium mobile suite initially had
15 passing tests and two failures: a test-only legacy-response mock shape (fixed;
both bio journeys then passed on a fresh build) and the intentional new direct-DB
301-character refusal, which the then-deployed 500-character constraint accepted.
The photo HTTP pre-validation and exact 300-character creation passed before that
DB assertion. That assertion was retained for post-migration verification. The targeted bio rerun passed creation, restored
excessive preview draft, emoji preservation, 270 emphasis, correction/save,
API/constraint error focus, unrelated constraint separation, and EN/FR/ES copy.
Physical mobile keyboard and Vercel visual inspection remain unverified.

### #209 shared deployment — 2026-09-14

Marwane explicitly authorized application of the reviewed migration. A fresh audit
found zero bios above 300 using `private.trim_input`; the existing trigger/RPC
still matched the reviewed 500-character definitions. Supabase MCP applied local
`20260914000001_limit_profile_bio_to_300.sql` as remote version
`20260914165345` (`limit_profile_bio_to_300`). No participant content was rewritten.

The deployed `profiles_bio_check` is validated and enforces 300. Both functions
emit `bio_too_long`; the photo RPC remains executable only by its owner and
`service_role`. Security advisor findings are identical before and after the
migration (excluding observation timestamps), with no new finding. Existing
[security advisor guidance](https://supabase.com/docs/guides/database/database-linter)
still applies; this task makes no unrelated policy/Auth changes.

Types were regenerated via MCP and compared with `lib/database.types.ts`. No
profile or photo-RPC type changed. Existing manual corrections for trigger-filled
likes columns, nullable photo-source results and nullable RPC arguments were
preserved instead of replacing them with the generator's less precise output.

Post-migration production build passed. The full E2E run completed with 4 passed
and 13 failures, all `AuthApiError: Request rate limit reached` during anonymous
fixture sign-in. No cleanup failure was reported. The two chat journeys passed
against the migrated database; the bio/photo journeys could not run past session
setup. Retry those journeys and the complete gate when the shared anonymous Auth
quota recovers; limits and fixture authentication were not changed. This is not a
passing post-deployment UI gate. Vercel preview/mobile keyboard inspection and
application publication remain pending.

### #209 delivery verification — 2026-09-14

PR #255 publishes the implementation. GitHub CI run `34872301978` passed both
required jobs on `41085c7`, including all 17 Chromium mobile journeys against the
migrated shared database. This verifies the formerly blocked direct 301-character
refusal as well as creation with photo, editing, chat and moderation regressions.
Local runs encountered anonymous-signup quota exhaustion; no assertions or Auth
limits were relaxed, and no password/admin-session substitution was used.

The agent visually inspected the deployed Vercel branch preview in real Chromium
with Pixel 7 emulation (393×727), plus 320×568 and a focused 390×440 reduced-height
viewport. Creation and editing were inspected empty, at 269/270/300 and excessive
301/302, including EN/FR/ES, disabled actions, focus and long emoji content. The
counter emphasis and inline errors remain legible without horizontal overflow.
Profile/session responses were mocked only for this visual pass to avoid using
more shared Auth quota; the hosted integration suite used actual anonymous
sessions, Storage and database writes. Physical phone keyboard behavior awaits
founder confirmation; reducing the viewport is not a native keyboard test.

Preview: https://amourette-webapp-git-feature-improve-profile-76ad56-tothe-moon.vercel.app
The PR remains draft until outstanding delivery checks are resolved. See its
validation section for the final local rerun and phone verification status.

### Legacy portrait-relative photo framing — #31 / PR #181 (2026-09-21)

| Boundary | Contract and enforcement | Feedback / coverage |
| --- | --- | --- |
| Signed upload manifest | Optional `roundCrop` joins `crop`; each is exactly `{x,y,width,height}`, finite numbers in percentages, x/y ≥ 0, width/height > 0, sums ≤ 100 (1e-6 floating-point allowance). No string coercion or unknown keys. HMAC binds both crops, owner, revision, source type/size, path and expiry. Existing file, pixel and ticket bounds remain unchanged. | Invalid manifests refuse before issuing upload permission; genuine decoding and pixel-square validation precede uploads/moderation. Ticket and image logic tests include malformed coordinates and all eight EXIF orientations. |
| Native crop geometry | Portrait coordinates reference the oriented complete source. Optional round coordinates reference the resulting portrait; width/height in native pixels differ by at most one rounding pixel. UI uses fixed 9:19.5 and ×1–×3; server/database permit legacy client crop proportions. Crops never resize or recompress native output lossily. | Server rejects invalid square/bounds; database CHECKs and new command enforce dimensions, containment and square shape. SQL tests assert refusals leave profile/version/state/audit unchanged. |
| Owner source GET | `/api/profile-photo/source?version=<uuid>&revision=<integer>`; exactly two query parameters, UUID (case-insensitive, normalized to lowercase), revision 0–2147483647, authenticated bearer owner. Version must be their current pending/displayed version within retention; stale revision is 409. Service downloads only an admitted private source path or a known stored legacy photo path, never an arbitrary external URL. `private, no-store`, MIME and nosniff response headers; response crop headers are parsed defensively. | Unavailable/expired legacy source prompts a new selection. No source Storage access for any authenticated client, even owner, admin or matched peer. |
| Existing-version recrop POST | JSON `{version,revision,crop,roundCrop?}` (40 KiB route limit), no extra fields, UUID and integer as above, required portrait crop, optional round crop. Owner/version/revision checked before processing or writing; command rechecks under state lock. Source reused without browser reupload. Initial-profile payload is prohibited for recrops. | Rejected content retains local work; stale commands refuse with 409; every accepted replacement stays pending until moderation. |
| `submit_profile_photo_crop` | Service-only RPC; owner/path/revision plus oriented source and resulting image dimensions (positive integers, product ≤25M pixels), validated crop JSON, optional from-version and initial-profile payload. Source and output must exist in their respective buckets; path must be UUID-owned, MIME JPEG/PNG/WebP. New sources fresh within 15 minutes; reused source must match admitted version and dimensions. Old RPC remains restricted to service role. | Atomic existing submission transition, then version metadata association in the same transaction. Tests exercise ownership, malformed input, stale revision, rejection and retention. |
| `profile_photo_presentation` | Authenticated authorized projection returns `{source: string, roundCrop: object|null}` for the displayed version in one snapshot. No original path/dimensions or pending coordinates. Missing round crop preserves centered display; the old `profile_photo_source` RPC remains available. | Definitive refusals clear images; transient errors retain the existing image and request the existing coalesced retry. |
| Browser draft and controls | IndexedDB stores original File and optional portrait/round crops; both structurally validated before restore. Existing 24-hour expiry and 5 MiB source cap unchanged. Older crop ratios/zoom are fitted to the new reference and ×1–×3, preserving the center where possible; incompatible round coordinates reset. File cancellation/invalid replacement preserve prior file, crop and draft. Confirmed main-crop changes reset round crop; reopening restores both. Range input is numeric 1–3, step .01, pinch/drag/keyboard supported. | First acceptance advances directly to gender; returning to photo shows explicit change/recrop actions. Failed sends keep work. Browser interaction coverage includes reload, cancellation, invalid replacement, independent zoom and resizing. |
| Cleanup | Service-only `expired_profile_photo_source_paths()` returns at most 100 source paths, older than 24h with no retained dependency. Current pending or displayed versions protect the source; rejected displayed sources expire after the existing 30-day correction window. Expired sources cannot be revived by recrop. Auth/profile deletion releases dependencies. | Existing secret-authenticated worker deletes through Storage API; source never becomes an indefinite version archive. Shared-dependency and profile-deletion SQL tests. |

Owner-source admission checks the requested version's membership before revision:
a foreign version returns 404 even when the caller has a different photo revision.
A replayed upload ticket refuses with 400 if staging is gone, or 409 if Storage
still serves cached staging bytes and the revision is stale; both paths leave the
photo state and version set unchanged. Integration assertions cover both outcomes.

Each crop mode keeps gestures, zoom/reset and confirmation unavailable until its
image and restored coordinates are ready. Switching quickly cannot apply a zoom
before restoration and lose it to a later media-load callback. The existing
independent-crop browser journey exercises this transition without arbitrary waits.

Deployment: Marwane authorized migration application and preview publication on
2026-09-22. Applied `20260921000001_photo_crop_sources.sql` through MCP as remote
version `20260922070910_photo_crop_sources`. Types were regenerated and reconciled
to the photo scope, preserving existing nullable and trigger-supplied refinements.
Security advisors report the intentional authenticated SECURITY DEFINER projection;
private source Storage remains service-only. No existing photo is rewritten.
Physical Safari iPhone gestures, Photos selection and browser chrome remain
unverified until a real-device pass. Ready status is retained by explicit user
instruction and does not waive these gates.

Local verification for this follow-up: lint, production build/TypeScript and the
complete `test:logic` gate pass. PostgreSQL tests execute the new migration in
PGlite, including table CHECK refusals, service-only grants, matched-peer source
privacy, revision atomicity, displayed/pending projection, rejection and source
retention after profile deletion. Image tests cover all eight EXIF orientations,
repeatable native pixels from the stripped original, native square coordinates,
legacy files above the new-upload cap, and older-draft ratio/zoom normalization.

Four local Chromium mobile journeys pass: draft/independent crop restoration,
EN/FR/ES layout and preview, legacy/pending editor reopening with a failed-send
retry, and the complete portrait/return-to-chat interaction. The latter two
explicitly stub upcoming source/presentation metadata endpoints; real fixture
sessions and stored displayed photos are used, but these are **UI contract tests,
not proof of the new hosted API**. Agent inspection of local screenshots covers
320×568 and 390×844 framing, round adjustment and feed treatment, plus the chat
portrait at 320×568 and 430×932. After migration application, both real API tests
pass against the shared remote with a local production server: owner-only source
access even after matching, source reuse, stale/invalid command refusal, pending
moderation and original downloads above 4.5 MiB. Four owned fixture accounts were
cleaned up. The same streaming route still requires deployed Vercel verification.

The earlier publication hold is superseded by Marwane's 2026-09-22 authorization.
The existing PR stays Ready for review at his request; this does not waive pending
hosted and physical-device verification. No merge or shared QA reset is authorized.

Remaining verification: run the full hosted browser gate on the new head;
inspect the updated Vercel preview; then verify physical Safari iPhone Photos
selection, drag/pinch and visible zoom/reset, cancellation, Safari bars and safe
areas, orientation changes, draft reopening, pending-photo editing and retry.
Use selfies (centered and off-center/near an edge), full-body and landscape images;
compare the same displayed profile on two phone proportions and its round crop
in matches/chat. Open the chat profile sheet to confirm the whole portrait and
accessible dismissal. Do not reset `test-crowded` or the other shared QA venues.

### Independent round framing — current #31 / PR #181 contract (2026-09-22)

This supersedes the portrait-relative round editor above. Old requests and stored
`round_crop` values retain their original meaning for compatibility.

| Boundary | Contract and enforcement | Feedback / coverage |
| --- | --- | --- |
| Upload permission/ticket and recrop JSON | Optional `roundSourceCrop` is exactly `{x,y,width,height}`, finite numeric percentages of the complete oriented source. Same bounds/tolerance as `crop`; unknown keys and simultaneous `roundCrop` + `roundSourceCrop` are rejected before effects. The signed manifest binds this field. New UI always supplies its independently selected or centered default square. Old clients may still send portrait-relative `roundCrop`. | Server checks pixel-square shape before review or uploads. Tests cover signature binding, malformed/ambiguous fields, EXIF and pixels outside the main portrait. |
| Round output | Server extracts a lossless native square PNG from the stripped source; width/height are the smaller rounded native crop dimension, at most 25M pixels and 50 MiB. No full original becomes participant-visible. Private `profile-photo-rounds` permits reads only when `private.can_read_photo` authorizes the same version's main path. No client writes. | Pending assets stay owner/founder-only; displayed assets follow existing discovery/match authorization and revocation. AI review, if enabled, checks both outputs before one submission. |
| Atomic command/metadata | Service-only `submit_profile_photo_framing` takes all existing source/portrait metadata plus required owner-scoped UUID `.png` `p_round_path`, bounded `p_round_source_crop`, and positive integer `p_round_side`. Source dimensions and square shape are validated; side must match the native extraction and Storage must contain a fresh PNG within the existing size limit. Calls the existing revision/version-checked crop command and attaches round metadata in one transaction. Durable CHECKs enforce path ownership, dimensions, containment and completeness. | Invalid/stale commands leave state, versions and audit unchanged. Both outputs enter and leave moderation as one immutable version. |
| Read projections | `profile_photo_presentation` adds nullable `roundSource` to the same displayed-version snapshot; `source` and legacy `roundCrop` stay compatible. New circular clients download `roundSource` from the round bucket, else use the legacy main/crop. `admin_photo_framing(p_night?,p_profile?)` wraps the existing founder-authorized queue and adds both displayed/pending round paths; old queue unchanged. | Founder detail/enlargement presents both images from the reviewed version. No private source coordinates/path are in participant projections. Browser tests exercise pending denial and joint approval. |
| Owner restoration and browser draft | Owner GET adds `X-Photo-Round-Source-Crop`: bounded source-relative coordinates or null. Older saved portrait-relative settings are projected into the source using native dimensions. IndexedDB now stores optional validated `roundSourceCrop`; original/portrait and 24-hour/5 MiB expiration stay unchanged. Legacy unsaved drafts retain their file and portrait but start a centered independent round crop. | Two crops use the original independently with ×1–×3 zoom. Main changes/reset do not reset the round. Round reset does not change the main. Cancellation, failed send, reopening and reload preserve the new coordinates and separate previews. |
| Retention | Service-only `expired_profile_photo_round_paths()` returns at most 100 unreferenced round assets older than 24h; displayed/pending and the existing rejected-display 30-day grace protect retained bytes. Existing cleanup worker deletes through Storage. Profile deletion releases both outputs and the source. | SQL tests cover active retention, invalid inputs, owner/founder/participant access, matching, moderation projection and deletion. Owned test fixture cleanup also removes the round bucket prefix. |

Migration `20260922000003_independent_round_photos.sql` passed isolated PostgreSQL
tests and was applied with Marwane's explicit approval as remote version
`20260922083926_independent_round_photos`. Types were reconciled with regenerated
MCP output and security advisors inspected. Real legacy/independent API and Storage
tests pass, including pending denial, joint approval, original privacy and reopening.
Hosted CI and updated Vercel/Safari verification follow publication. Main `1017720`
(#274) is integrated, so profile editing keeps the separate first-name correction
workflow and never restores direct writes.

### Crop source decoding follow-up — #181 (2026-09-22)

The browser-local image URL still references the selected/restored original File;
file formats, 5 MiB upload bound, saved coordinate validation and server contracts
are unchanged. Loading now awaits native image decoding and requires positive
natural width/height in pixels before normalization or editor initialization.
Decode rejection uses the existing load/export error feedback; pending source
decoding shows the localized processing text. The mode-specific restoration gate
still disables gestures/zoom/reset/confirmation until its media and coordinates
are ready. Cancellation/unmount still discards late asynchronous results, and the
page retains ownership of accepted previews independently of dialog-owned URLs.

`tests/profile/recrop-loading.spec.ts` covers final-step reopening when the detached
load callback is suppressed (native decoding remains real), both crop settings,
cancel/confirm and readable accepted previews. A held decode across cancellation
checks that old work cannot overwrite a later dialog or the draft. The first case
fails on the previous callback-only loader. These controlled schedules reproduce
the silent blank state; they do not establish the underlying physical Safari bug.

### Guided photo controls (#320, 2026-10-21)

| Input | Runtime contract and enforcement | Feedback / coverage |
|---|---|---|
| Local crop navigation | Internal non-null mode is exactly `portrait` or `round`, initially portrait on every opening/replacement. Next requires settled coordinates, a current portrait preview and completed source validation; Back restores the portrait and retains the independent round crop. Confirm is available only in round mode and exports both crops through the existing pipeline. No persistence/API/schema argument is added. | Bottom primary action is disabled during interaction, restoration, selection, validation or export. Existing processing status and preparation/load/export alerts remain; Escape cancels either stage and returns focus. |
| Crop and zoom gestures | Finite numeric scale 1–3 inclusive. Drag/pinch/wheel/native gesture geometry uses react-easy-crop; keyboard `+`/`=` and `-` change zoom by 0.1 with clamping. No visible range input, readout, Reset or preview-mode command remains. Source-relative portrait and square percentage crops retain existing fitting, validation and server pixel limits. No string normalization. | Interaction frames, StableCropper restoration, preview cache and final export remain. Tests inspect rendered transforms and output pixels, including interrupted input and independent restoration. |
| Source selection | The empty portrait frame labels the single file input. A filled frame is one Edit button; stage 1 contains the choose-another file input, stage 2 contains none. The same required nonempty `File`, supported JPEG/PNG/WebP/HEIC/HEIF formats, 1–20,971,520 byte bound, decode/preparation, draft and server contracts apply. The alternate input rejects empty/oversized files before preparation; validation/selection disables it. | Invalid replacement retains the accepted source/crops and existing localized error. No client-only limit replaces authenticated preparation, original/source ownership, upload admission or durable moderation rules. Both onboarding and ordinary editing share these controls. A failed saved-source download keeps an alert and replacement input inside the loading dialog, using the same file preflight, so the single Edit entry cannot trap someone with an unavailable original. |

### Crop zoom interaction follow-up — #181 (2026-09-22)

Zoom remains a finite numeric scale from 1 to 3 inclusive, with keyboard +/-
increments of 0.1 (clamped); pointer, touch, wheel and native
gesture geometry are still normalized by react-easy-crop. No string trimming,
new persisted input, upload format, API argument or server/database bound changes.
Both crops keep their existing source-relative percentage validation and independent
restoration. These browser events control only local preview scheduling, never
authorization or server admission.

During an active crop/zoom interaction, update the visible image and coordinates
but defer portrait PNG generation. Release/end, pointer/touch cancellation,
keyboard release/Tab and window blur finish the interaction after queued animation
updates settle. Confirmation and advancement to the round stage are disabled until the final
portrait area has a matching rendered preview. Reuse that preview if the final
area/source are unchanged, including round-only edits; keep its object URL alive
until replacement or dialog unmount. Closing discards queued work and preserves
the previously accepted draft. The media/coordinate restoration gate remains intact.

`tests/profile/crop-zoom.spec.ts` exercises live pinch updates without intermediate
exports, a release with a final frame pending, one final export, independent round
restoration, key/wheel input, interrupted input, cancellation and recovery
from a failed export without revoking the last valid preview. Stage navigation
waits until its remounted cropper has settled. Auth and
reads are mocked for these local browser tests; native image decoding and PNG
exports remain real. Synthetic input in Chromium/Linux WebKit is not physical
Safari performance validation. Source-loading feedback remains unchanged.


## 2026-09-23 — Larger originals without quality loss (#246)

This section supersedes earlier 5 MiB selected-source and 1600 px/JPEG
preparation contracts. Crop geometry and output quality remain unchanged.

| Input | Contract and enforcement | Feedback / verification |
|---|---|---|
| Selected source and restored draft | Required for creation, optional replacement; nonempty static genuine JPEG/PNG/WebP, 1–20 MiB inclusive (20,971,520 bytes), existing 25,000,000 decoded-pixel server ceiling. No filename trust or lossy normalization. Main picker, alternate crop picker, draft restore, signed manifest and server decoder enforce their relevant bounds; source orientation/colour/transparency retained, identifying metadata stripped. IndexedDB expiry stays 24 hours. | Existing localized 20 MiB picker error; corrupt/decode/upload errors remain recoverable, prior accepted selection retained. HEIC/animation unsupported. |
| Upload manifest / ticket | Existing exact keys, integer size/revision, crop and owner/expiry/signature validation unchanged; size now at most 20,971,520. Original bytes go straight to private staging, never through a larger Vercel multipart request. | Over-limit/invalid manifests rejected before signed upload creation. Existing multipart/review request ceiling stays 5 MiB + 64 KiB; small JSON commands unchanged. |
| Storage staging | Migration `20260923000001_larger_photo_sources.sql` changes only existing private staging file_size_limit to 20,971,520. MIME allowlist, grants, policies and three-hour staging cleanup unchanged. Source/final/round bucket and lossless-output bounds remain 50 MiB. | Applied with Aymane approval on 2026-09-24 UTC as remote version `20260924003410`; verified staging 20 MiB, other photo buckets 50 MiB, all private with unchanged MIME allowlists. Hosted end-to-end/device validation remains outstanding. |
| Cropping / recropping | Complete source retained; portrait and independent round coordinates, source authorization, pixel budget, native lossless crops, revision checks, retention and preview-only scaling unchanged. No 1600 px source substitution. | Existing browser journeys extended to >5 MiB sources and stored source sample comparisons. Deterministic tests cover colour/transparency/fidelity, full-source recrop and excessive pixel refusal. |


### Photo finalization latency (#246, 2026-09-23)

No input contract changes. Validated fresh portrait/source/round files upload
concurrently; all must finish successfully before the existing publication RPC.
Rollback waits for all writes and touches only fresh server-generated paths.
Reused sources are excluded. Authenticated, signature-verified staging cleanup
runs after the response; the existing three-hour collector covers failures.
Successful responses add Server-Timing millisecond durations for auth, source,
revision, preparation, review, storage and publication, without identifiers.
Timing is diagnostic only, not an accepted user-facing latency budget.
### Durable night-report inputs (#257, 2026-09-15)

Applied to the shared development database on 2026-09-30 after reconciling #231
and #195. Ten historical partial reports were saved before source cleanup.

| Input | Runtime contract and normalization | Enforcement and feedback |
|---|---|---|
| `record_venue_scan(p_venue_id)` | Required existing UUID, no trimming/coercion; account comes from `auth.uid()` | Authenticated RPC rejects missing/unknown venue; resolves and locks its exact waiting/live, nonterminal, unexpired night. A closed venue produces no event. First-scan profile state is server-derived and immutable; repeat scans deduplicate by account/night, including test venues. Collection failure is logged without blocking entry. |
| `record_room_arrival(p_venue_night_id, p_visible_count)` | Required UUID and non-null integer 0–2147483647, units: profiles actually available in the first successfully rendered live feed, after active matching consent and feed freshness are confirmed. No text normalization, truncation, or client-supplied account/time. | PostgreSQL UUID/int4 parsing, explicit NULL/nonnegative validation and a private CHECK; active visible presence in that exact live, unexpired night required. Invalid input fails before effects. The first accepted observation wins across retries/devices. Client failures leave the observation missing and retry on a later feed refresh. This is a client observation, not an independently verified server profile count. |
| `admin_venue_night_report(p_venue_night_id)` | Required existing UUID, no normalization | Founder check precedes lookup/lock; NULL/unknown IDs reject. Participant/no-session access rejects. Typed RPC returns nullable counters, four-bin distributions (`0,1,2,3+`), three-bin arrival distribution (`0,1–4,5+`), sample counts, seconds for the median, and version/coverage. Report errors display a retrying error state rather than zeros. |
| Report JSON aggregates | Gender rows are exactly the three allowed genders with distinct keys, nonnegative safe integer cohort/activity counts and senders/receivers no larger than cohort. Attendance is an array of finite parseable timestamp strings and nonnegative safe integer maxima. | SQL builds only these fixed shapes from private counters; no participant-linked arbitrary JSON reaches the report. Runtime client parsers reject malformed aggregate payloads as unavailable. Saved timezone comes from the validated venue configuration; counts/denominators remain visible. |
| Booking totals (#560) | `booked`, `arrived`, `absent`: nullable nonnegative integers, units: confirmed paid reservations; `arrived` (verified) and `absent` (the rest) never exceed `booked`. `arrival_times`: array of `{at, count}`, `at` a parseable timestamp at the start of a 30-minute bucket aligned on the venue's local midnight, `count` a nonnegative safe integer, empty buckets omitted. `bookings_by_gender`: exactly four rows in the order `woman`, `man`, `nonbinary`, `unspecified`, each with nonnegative safe integer `booked` and `arrived` no larger than `booked`. All five are null for a night without booking event, a cancelled night, or a report not yet final. | Written only by `private.finalize_night_report` from private reservation, payment and arrival rows, in the terminal transaction; nothing comes from a client. Table CHECKs keep the counts nonnegative and within `booked`. The client parsers (`attendanceBuckets`, `bookingGenders`) reject a malformed payload, which shows `Not available`; a null `booked` hides the Bookings block. |
| Existing generic/legacy analytics writes | Existing event/property validation is unchanged. An event must resolve to an open exact night to be retained. Supplied source IDs are never copied into durable reports. | Scope triggers acquire the night lock for insert/update and ignore unassigned or terminal writes. Cleanup removes all five source tables' rows for the finalized night and the added private sources. Unassigned old rows are counted by table and deleted without inferred night attribution. |

Private counters accept only nonnegative integers and allowed gender values;
client roles have no source-table or report-table privileges. Reports are exposed
only through founder RPCs. Migration backfill consolidates duplicate explicit
account/night scan keys before changing uniqueness; first/last times are preserved.
SQL tests cover validation refusal without mutation, deduplication, role grants,
terminal cleanup and rollback. Browser tests use intercepted synthetic report
responses; the deployed grant check confirms RPC execution for `authenticated`
and denies direct report/source-table reads and `anon` RPC execution. End-user
Auth/RLS and Vercel remain unverified until hosted and preview checks run. The
shared fixture test has passed a real
`write_like`/arrival/cancellation race, scheduled `pg_cron` cleanup and stable
report re-read. The follow-up `night_report_guard_error_code` migration preserves
the existing `42501` rejection contract for writes after expiry.

## Native HEIC display amendment (#289, 2026-10-09)

Completed temporary investigation (2026-10-10): `/photo-loading-check.html` on the
earlier diagnostic preview accepted one nonempty `File`, at most 20 MiB, with normalized
`image/heic` or `image/heif` type. Empty/octet-stream types used the same bounded
4096-byte file-type-box routing check; no filename-based authorization. Invalid
inputs showed an inline refusal. Sequential image probes had a 6000 ms wait bound,
release their object URLs/images, and allow a one-pixel display-only canvas read
only for positive dimensions with area at most 25,000,000 pixels. A bounded source
buffer supplied the memory-backed comparison and SHA-256 digest; nothing was
uploaded or saved. The page displayed MIME, byte count, native dimensions, browser
user-agent, visibility and timings as text, with no filenames/account IDs/photo
bytes. Clipboard export required an explicit button click and reported failure.
This temporary diagnostic never authorized source publication and is removed from
the fixed branch. Its independent browser check covered successful WebKit
decode, unsupported Chromium, no HTTP upload and mobile wrapping.

This supersedes the normalized-PNG-only browser display requirement below, without
changing accepted source formats or server conversion/publication contracts.

| Input / boundary | Runtime contract and enforcement | Feedback / coverage |
| --- | --- | --- |
| Native display candidate | A selected, nonempty HEIC/HEIF `File` within the existing 20 MiB source bound. Await the native image's `load` event using a private object URL; no user-agent inference or client conversion. Positive oriented dimensions, at most 25,000,000 pixels. Abortable capability attempt, at most 2,500 ms; load failure uses the existing authenticated PNG preparation. An already complete image also settles immediately. The reporting phone loads in 11 ms but explicit `decode()` takes 3,430 ms, so native display must not wait for that API or start its extra decoding work. The original File remains the submission/draft source. | Show the native image and permit crop gestures while server preparation runs. Confirmation and replacement selection stay disabled until server validation succeeds. Processing status and Cancel remain available. No native preview authorizes publication. |
| Validated dimensions | Authenticated preparation success additionally returns `X-Photo-Width` and `X-Photo-Height`: decimal strings representing oriented positive integer pixel dimensions generated by the strict converter's PNG IHDR; product at most 25,000,000. Only an exact match to the native decoded dimensions authorizes that display for confirmation. Missing/mismatched headers require the existing bounded full PNG download and crop reset. | Cancel the unneeded PNG response body on a match. Preserve gestures made during validation. Server refusal restores the previous candidate and retains the accepted source and independent crops. Cancellation ignores late validation and restores the previous selection. |
| Resource ownership and timing | Native object URL and loaded image share the existing mounted-page cache lifetime. Pending replacement retains the previous candidate until validation succeeds; cancellation/refusal restores it. Actual account change/unmount aborts validation and disposes owned URLs. Bounded local measures `crop.load` and `prepare.native-load` replace the native explicit-decode timings; `prepare.native-validation`, `selection.visible` and `crop.interactive` still distinguish display/gestures from fully validated `crop.ready`. Saved/normalized sources retain `decode()` readiness and the warm cache. | Six deterministic browser cases cover delayed success, refusal, cancellation with late completion, mismatched dimensions, held explicit decode, and a dropped `onload` property callback. Event listeners and complete-image checks establish native readiness. Real WebKit preview checks supplement Chromium's simulated decoder capability. Existing HDR, corrupt-file, owner isolation, native precision/ICC/orientation and server publication tests remain authoritative. |

## Picker without HEIC (#278, 2026-11-25)

The shared picker hint `PHOTO_ACCEPT` (`lib/heic.ts`) now lists only
`image/jpeg,image/png,image/webp`, so iOS hands the browser a JPEG copy of an
iPhone photo instead of the original HEIC. Only the hint changes: the selected
file, draft, preparation, ticket and final submission contracts below still accept
exact `image/heic` / `image/heif` within the same bounds, and a HEIC file that
still arrives (Files app, a browser that ignores the hint) keeps the server
conversion path and its feedback. `scripts/test-photo-accept.mts` fails if the
list offers a HEIC type or if a file input under `app/` uses another list.

## HEIC/HEIF input amendment (#279, 2026-10-01)

Integration amendment (2026-10-08): the current request-time profile route keeps
the same validated entry parameters and correction-return behavior. HEIC
selection/preparation now lives in `ProfileForm`, including the focused
photo-correction picker. Its required corrected photo uses the same nonempty
File, MIME normalization, 20 MiB source, bounded private preparation and
authoritative final-submission contracts below. Preparation refusal preserves
the correction draft, shows the selected locale's HEIC feedback, and issues no
final upload or review submission. Crop confirmation remains local; only the
explicit Send for review gesture stages the photo and submits the verified
review revision. No API, database, storage or consent boundary is expanded.

This supersedes the HEIC exclusion in the larger-source amendment. The staging
MIME migration was applied with founder approval on 2026-10-01 (remote version
`20261001195731`). Deployed/device evidence and remaining acceptance checks are
recorded in [the HEIC QA audit](heic-photo-support-qa.md), a snapshot taken before
the successful final hosted validation recorded below.

| Boundary | Contract and normalization | Enforcement and feedback |
| --- | --- | --- |
| Selected file / restored draft | A required nonempty `File` for creation, optional replacement. Existing JPEG/PNG/WebP plus exact `image/heic` / `image/heif`; 1–20,971,520 bytes inclusive. Empty or `application/octet-stream` MIME may become `image/heic` only after a bounded first-4,096-byte HEVC still-image `ftyp` check. Filenames and extensions are picker hints only. Existing supported MIME takes precedence over filename. | Every profile photo picker, including focused corrections, uses the shared accept list. Server checks type, size, brands and actual decode independently. Wrong format, corrupt data and preparation errors retain the accepted photo/crops. Unsupported colour/HDR and oversized normalized output have distinct localized feedback. |
| Preparation request | Authenticated `POST /api/profile-photo/prepare`; at most 2,048 JSON bytes. Exactly `{type,size}` with required HEIC/HEIF MIME and safe integer byte count in the source range, or exactly `{ticket}`. No coercion, normalization, crop/profile fields or arbitrary paths/URLs. | Server returns an owner/UUID private staging path, signed upload token and HMAC ticket. Missing session: 401. Malformed manifest: 400 before upload authorization. |
| Preparation ticket | Purpose exactly `heic-preview`, authenticated owner UUID, server-generated owner/UUID `.heic`/`.heif` path, MIME, byte size, safe-integer expiry in milliseconds. Valid for ten minutes. Common token envelope limit 32 KiB; preparation JSON cap is narrower. | Constant-time HMAC verification, owner/path/expiry checks, no unknown fields. Preview and finalization tickets cannot be interchanged. Downloaded staging MIME and size must exactly match the signed manifest. Only verified-owner paths enter cleanup. |
| HEIC decode | HEVC still brands `heic`/`heix` required; AVIF and sequence brands refused. One top-level primary image. Native and transformed image area at most 25,000,000 pixels. Pinned libheif-js 1.23.2 raw WASM ABI; strict decoding and warnings refused. Before parsing: max 256 tiles, 512 items, 1 MiB colour profile, 200 MiB native allocation block, 256 MiB libheif-accounted memory. Other library limits stay enabled. | At most two active conversion workers per server instance, no waiting queue; 20-second timeout, termination on abort, 128 MiB JS old-generation limit. The libheif budget and V8 limit are not a total process RSS limit: codec, WASM and Sharp allocations are also bounded by the source/pixel/output checks. Busy/timeout/unavailable conversion: recoverable 503. |
| Colour and orientation | Preserve main still resolution and decoded sample precision in 16-bit PNG, retain its RGB ICC profile. NCLX-only input supports sRGB transfer with BT.709 or Display P3 primaries, attaching the matching standard ICC without changing samples. PQ/HLG, unknown unprofiled colour variants, premultiplied alpha and multiple top-level images are refused. Alpha is retained. HEIF transformations apply to decoded RGB in their declared order; legacy EXIF orientation applies only without HEIF rotation/mirroring. | No resize, lossy encode or HDR tone mapping. HEIF clean aperture defines the visible main image; its entire oriented extent is the crop source. Auxiliary depth/thumbnail/gain-map payloads are not retained: v1 supports the main SDR still, not enhanced HDR rendering. GPS/EXIF/XMP and identifying metadata are absent from the normalized result; rendering ICC remains. |
| Normalized response / browser preview | Nonempty `image/png`, at most 52,428,800 bytes inclusive. Authenticated streamed response with `private, no-store` and `nosniff`; no public URL. Browser counts response stream bytes, requires PNG MIME, and cancels oversized reads. Crop display uses this PNG; crop confirmation and IndexedDB retain the original HEIC plus existing percentage coordinates. Draft expiry remains 24 hours. | Preparation never creates a profile or photo version. Cancellation ignores late upload/response results. A transient HEIC draft conversion failure does not delete the original draft. The page retains one prepared preview blob; reopening a selected photo reuses it when available. |
| Final submission / recrop | Final upload manifest additionally permits HEIC/HEIF within the same original 20 MiB bound. The server decodes the original again through the same pinned conversion, validates the resulting PNG up to the existing 50 MiB output bound, then uses existing crop/moderation/publication logic. Full normalized source is private; both crops reference that source. Recrop uses retained PNG and never re-decodes HEIC. | Existing stale-revision checks, moderation, private-source owner authorization and 50 MiB per-output limits remain authoritative. Repeating conversion avoids trusting a client-supplied prepared source or introducing expiring prepared-source draft references. It adds preparation latency; physical preview timings remain unverified. |
| Staging configuration / cleanup | `20261001000001_heic_photo_staging.sql` adds only `image/heic` and `image/heif` to the existing private 20 MiB staging bucket. It refuses an unexpected public/mis-sized bucket. Other buckets, policies and grants unchanged. | Applied and bucket settings verified remotely with founder approval. Completed preparation removes the verified staging path; abandoned uploads use the existing three-hour collector. No HEIC original is placed in participant-readable storage. |

Coverage: `test:heic` verifies generated genuine 10-bit P3, all eight orientations,
ICC/sample retention, metadata removal, native crops/recrop, corrupt/pixel/byte/HDR
refusals, cancellation and purpose/owner/expiry/tampering boundaries. Photo SQL
checks the exact idempotent bucket change and retained privacy. Browser tests cover
onboarding/replacement cancellation/refusal with controlled transport; the real
staging test verifies preparation ownership, non-publication and full-source
retention. Real Storage transport passed against both the local development and
rebuilt production servers after fixing Turbopack's worker-data rewrite. A native
worker decoded the fixture using only the preparation route's traced deployment
files, including explicitly traced Sharp runtime dependencies.
The initial automated deployed test was blocked by Vercel Authentication before
reaching the app. A later native Safari 26.0.1 inspection on macOS 15.7.1 reached
the actual preview, rendered the synthetic 10-bit P3 fixture, and inspected the
loading, portrait and independent round-crop states. This is desktop evidence;
remaining deployed mobile/device checks are listed in the linked QA audit.
The founder reported successful Photos and Files selection/crop/recrop on an
iPhone 13 Pro Max (reported iOS 26.6.2), with approximately 10 seconds of initial
Files preparation and 9 seconds reopening recrop. Those delays are tracked in
#289; the picker-delivered MIME and exact timings were not instrumented. Android
Chrome remains unverified because no physical device is available.

Post-audit validation: the founder-approved full hosted run
[36945542753](https://github.com/getamourette/amourette-webapp/actions/runs/36945542753)
passed on `07708c23a4093ea730908a3017df971c38767404`, base
`05a6ac8ad6a95c9dbb122375cdae5095c426f877`, on 2026-10-02 UTC (2026-10-01 New York).
Lint, logic, PostgreSQL 17 ordering and production build passed, together with all
94 Chromium mobile browser cases in 13.5 minutes. This includes both HEIC browser
journeys, real private HEIC preparation/publication, crop/recrop and the three
corrected synchronization regressions. The completed run supersedes the QA audit's
pending hosted-validation status; the documented physical-device/preview gaps and
#289 performance follow-up remain open. PR #288 stays draft while those acceptance
gaps remain.

Latest physical-preview follow-up (2026-10-02 UTC / 2026-10-01 New York): the
founder confirmed that all four requested checks passed on the current `7b78ba6`
preview in iPhone Safari, using the previously reported iPhone 13 Pro Max and iOS
26.6.2. Photos and Files selections appeared clear and upright; independent
portrait/round adjustments retained their framing after confirmation and recrop;
cancelling another photo during processing retained the previous valid photo.
This supersedes the earlier audit's missing latest-iPhone crop/cancellation
evidence. Picker MIME and exact Safari version remain unrecorded; deliberately
invalid-file refusal and moderation-denial states were not part of this manual
checklist. Physical Android Chrome remains unavailable. No new latency measurement
or resolution of #289 is claimed. The code and automated-test inputs are unchanged.

Review-scope decision (2026-10-01 New York): Aymane explicitly deferred physical
Android Chrome testing because no device is available and requested the review
handoff to Marwane. Android remains untested; Chromium mobile automation does not
replace physical-device evidence. The full hosted gate and latest physical iPhone
pass above remain the completed coverage, with the recorded metadata and manual
refusal-state limitations unchanged. This supersedes the earlier draft disposition:
PR #288 may become Ready for review and #279 In review after the required promotion
checks verify the existing full-run evidence. No application code, automated-test
input, remote schema or #289 latency claim changes for this documentation handoff.

Subsequent quality report (2026-10-01 New York): before promotion, Aymane reported
blur after selecting/uploading a photo and paused review. The affected selection
path and first blurred stage are not yet identified. PR #288 remains draft and
#279 In progress while this is investigated. The prior full-run and iPhone results
do not establish resolution of the new report; no quality fix is claimed.

The founder clarified that this is a central light after saving, not blurred
detail. The feed and feed preview apply an existing `room-key` CSS spotlight;
the profile editor's small photo does not. The affected surface is being confirmed.
No input contract, stored pixels or crop processing has changed for this report.

Aymane subsequently accepted the existing light effect and confirmed that it
looks good. This resolves the review pause without an image-processing or design
change. Resume the requested handoff after required checks verify the full-run
evidence; physical Android Chrome remains explicitly deferred and untested.

### Participant photo replacement race follow-up (#279, 2026-10-01)

An authenticated participant's refused Storage download can refer to a source
superseded between the presentation read and the download. The photo component
performs at most one additional `profile_photo_presentation` read with the same
profile UUID and existing runtime projection checks. That read has a 5,000 ms
AbortController deadline; no caller-supplied URL or new RPC argument is accepted.
A different authorized portrait/round source may replace the previously displayed
photo after download and decode. An unchanged source, null/invalid/refused
projection, transient recheck failure/timeout, or failed replacement clears the
photo. Superseded component/generation results remain ignored. Owner-direct and
founder-review downloads keep their existing denial behavior. Storage RLS remains
authoritative. The existing browser journey now forces the stale-projection race
and retains denial/null-projection and stale-response assertions, including
unavailable and timed-out authority rechecks.

Test-fixture cleanup progress uses fixed operation/bucket labels and ordinal
fixture indices only; it never serializes user IDs, paths, payloads or tokens.
The CI reporter prints the last label only for incomplete cleanup. Its existing
failure semantics, owned-ID cleanup boundary and 60-second budget are unchanged.

### Photo preparation cancellation scope (#279, 2026-10-01)

Existing validated photo-state version/revision updates now invalidate only
saved-source work. Each in-memory request carries an internal boolean indicating
whether it depends on a saved version; callers derive this from the existing
recrop metadata, never from file payloads. Saved-source caches and dialogs still
expire on revision/version changes. Newly selected local files keep their
preparation and existing refusal feedback through unrelated saved-photo refreshes.
User cancellation, account changes and page unmount still abort requests and
ignore their eventual responses. File bounds, ticket ownership/purpose, server
revision enforcement, pixel conversion and crop contracts are unchanged. A
controlled delayed approval refresh covers the new-file refusal/cancellation race.

### Bounded private photo display (Z2-B1, 2026-11-23)

| Boundary | Contract and enforcement |
| --- | --- |
| Browser source upload | A selected JPEG over 512,000 bytes with JPEG signature and at most 25,000,000 decoded pixels may be auto-oriented and resized to fit 2560 px (no enlargement), then encoded as JPEG at quality 0.88. Use the nonempty encoded JPEG only when smaller. Reproject optional square coordinates into the encoded dimensions; portrait coordinates remain percentages. Encoder/decode failures fall back to the original upload. The staging ticket and server still require matching MIME/byte count and fully validate the submitted bytes. Source cap remains 20 MiB. |
| Private display storage | Finalization (including old multipart and new recrops) validates the admitted source and crop before encoding. WebP portrait ≤1600 px on either axis and PNG avatar ≤512 px on either axis. Both are nonempty and limited to 512,000 bytes before Storage writes. Retry with a smaller encoding when above budget and return the existing crop size error if it still exceeds the cap. Preserve source-space crop dimensions and the original square side for the service-only framing RPC. Existing bucket allowlists, moderation, input schemas and revision checks still apply. |
| Participant presentation | The existing authenticated UUID lookup still returns the latest authorized portrait path and optional round path and crop. Reuse only an already loaded, mounted asset when the projection confirms the same bucket/path for the same profile. Clear on reset or definitive refusal, cancel superseded projection/Storage requests, and keep the bounded authorization recheck on a denied new download. The existing no-store private download applies when the path changes. No browser-persistent photo cache is added. |

### Onboarding photo draft storage format (#512, 2026-11-25)

| Boundary | Contract and enforcement |
| --- | --- |
| Browser storage (IndexedDB `amourette-onboarding` / `photo-drafts`) | The record keyed by the anonymous user id stores the original photo as `bytes` (an `ArrayBuffer`), plus `name`, `type`, `lastModified` (finite number), `savedAt` (finite number) and the optional validated `crop` and `roundSourceCrop`. Bytes, not a `Blob`, because WebKit refuses a `Blob` in IndexedDB in an ephemeral session (Safari Private Browsing). Restore accepts `bytes` as an `ArrayBuffer` or, for drafts saved before #512, `blob` as a `Blob`; any other shape is dropped. Existing bounds unchanged: 1 byte to the 20 MiB source cap, 24-hour expiry, `savedAt` not in the future, MIME and size revalidated against the profile photo allowlist before use. |
| Refused draft write | A write the browser refuses (transaction error or abort, unreadable file) is logged once with `console.warn` and no photo bytes or user data. The guest sees no message: the photo stays selected in the open page and only a reload would ask for it again. The draft never grants access; the signed server manifest stays the authority. |

### Onboarding draft lifetime (#286, 2026-11-26)

Supersedes the per-photo "24-hour expiry" wording of the earlier photo-draft rows:
the whole draft now has one deadline.

| Boundary | Contract and enforcement |
| --- | --- |
| Browser storage `amourette-onboarding-draft:<user id>` | Adds `editedAt`: a finite, nonnegative number of epoch milliseconds, not later than the device's current time. Set to `Date.now()` only when the first name, bio or adulthood answer changes; restoration, reloads, step moves and the sanitizing rewrite in `loadDraft` and `purgeStoredMatchingAnswers` keep the stored value. An empty form stores nothing. A missing, malformed or future `editedAt` grants no lifetime: the record is removed on its next read and never restored. |
| Draft deadline | The draft (text plus IndexedDB photo) is restorable while `now - max(editedAt, savedAt) < 24 h`, using only valid timestamps (`savedAt` follows the same validity rule and is set when a photo or its framing is confirmed). Exactly 24 hours after the last edit it is expired. `loadOnboardingDrafts` clears both records before any answer or photo is shown. | 
| Cleanup on app entry | `clearExpiredOnboardingDrafts` runs from the root `PhotoSync` on every page load: one readwrite IndexedDB cursor removes expired photo records, then expired or untimestamped text keys are removed. It touches only those keys and that store, never the session, settings or a profile. Storage that throws is tolerated. Nothing is deleted while the app is closed. Covered by `tests/profile/draft-expiry.spec.ts` (resume, boundary, reloads, deliberate edit, legacy/future timestamps, cleanup on another page). |

### HEIC save from the stored conversion (#278, 2026-11-25)

Supersedes the "Final submission / recrop" row of the HEIC section for new clients
(decision `docs/decisions/2026-11-25-reuse-heic-conversion-at-save.md`).

| Boundary | Contract and enforcement |
| --- | --- |
| Preparation response header `X-Photo-Source-Ticket` | Sent with every successful HEIC conversion. HMAC token over exactly `{purpose:"heic-source",owner,path,expires}`: owner is the authenticated user, path is the server-generated `<owner UUID>/<UUID>.png` in the private `profile-photo-sources` bucket, expiry at most ten minutes ahead. The PNG stored there is the conversion with non-rendering chunks removed (`stripPhotoMetadata`). The browser keeps the token in memory only, keyed by the selected file, and uses it for at most eight minutes. |
| Save command `{source, ...}` | Authenticated `POST /api/profile-photo`, JSON at most 40 KiB. Keys limited to `source`, `revision` (integer 0–2,147,483,647), optional `profile` (same `parsePhotoProfile` contract as the upload manifest), optional `crop`, `roundCrop`, `roundSourceCrop` (same crop contract; `roundCrop` and `roundSourceCrop` never together). Unknown keys or malformed values: 400 before any effect. A token that fails signature, purpose, owner, path or expiry checks, or whose object is missing: `400 source_missing`, and the client falls back once to the original upload. The stored PNG then goes through the same full validation (50 MiB output bound), revision check, moderation and revision-checked publication as any source; its path becomes the version's source without a second upload. |

Coverage: `scripts/test-heic-source-ticket.mts` (owner, path, expiry, purpose and
cross-ticket refusals), `tests/validation/photo-staging.spec.ts` (real route: stored
privately, foreign account refused, published source path and pixels identical to the
conversion), `tests/profile/heic-save-reuse.spec.ts` (browser sends the reference,
no second upload; fallback on `source_missing`).


### Photo save time limits and staged-ticket reuse (2026-12-07)

No server contract changes: `POST /api/profile-photo/upload`, the signed staging
upload and `POST /api/profile-photo` accept exactly the inputs above. What changes is
the browser's handling of their answers (`lib/photo-client.ts`, limits in
`lib/photo-upload.ts`, decision `docs/decisions/2026-12-07-photo-save-time-limits.md`).

| Boundary | Contract and enforcement |
| --- | --- |
| Time limits of a photo save | Session read 15 s, upload permission 20 s, staged upload 30 s plus 1 ms per 25 bytes of the uploaded file (about 200 kbit/s), each save or recrop request 45 s including its error body. A step past its limit, or a dropped connection, is the client error `network`: the fetch is aborted, a step that takes no signal is abandoned. The guest sees "The connection is too weak right now. Your photo and framing are kept, try again." and the same button retries; selection, crop and wizard fields stay in memory. |
| Automatic retry | One per save, only for a `network` failure of `POST /api/profile-photo`, with the identical body, announced as "Slow connection. Trying again…". The server's revision check under lock keeps it idempotent: after a lost answer, a `409` or `400 upload_missing` on the retry is reported as `stale`, and onboarding then reads the guest's own profile row (15 s database limit) and enters the room if it exists. |
| Staged ticket kept in memory | The last ticket of each selected `File`, with the exact command it signs (revision, profile fields, crop, round crop), for at most eight minutes (server limit ten). A later attempt with the same file and command sends only `{ticket}`; `400 upload_missing` then falls back once to a fresh permission and upload. Dropped after a successful save, a refusal from Storage or any server answer other than `converter_busy`; kept after `network` and `converter_busy`. Never written to browser storage. |

Coverage: `tests/profile/door-onboarding.spec.ts` stalls the real staged upload and
save requests (answer lost after the server succeeded, request never answered twice)
under a fake clock, and checks the message, the automatic retry and that a retry
reuses the ticket with no second upload or permission, or sends the photo again once when the kept ticket finds no staged file.

## Abuse quotas for free anonymous sessions — 2026-11-25 (#376, SEC-013)

No new input. Existing inputs gain per-account bounds, enforced in the database,
so an anonymous session (free to create) cannot make the server work without
limit. The guest's path at the door gains no step.

| Surface | Bound | Enforcement and feedback |
|---|---|---|
| Upload permission: `POST /api/profile-photo/upload` and the manifest form of `POST /api/profile-photo/prepare` | At most 30 per account per rolling hour; none while the account has 10 objects waiting in `profile-photo-staging`. | `public.claim_photo_upload_ticket(owner)` (service role only, per-account advisory lock) runs before an upload URL is signed. Over quota: 429 `{error:"too_many_uploads"}`, no URL, no ticket; unreadable quota: 503 `upload_unavailable`. The client shows its generic upload error. The staging collector frees the waiting budget after three hours. When the optional paid photo review is on, each publication (`POST /api/profile-photo`, every body form) also claims one before the provider call. Like and analytics counts are serialized per account by an advisory lock. |
| `write_like` receipts | At most 500 receipts per participant per night. | `BEFORE INSERT` trigger on `private.like_request_receipts`; the 501st request fails with `like request limit reached` (SQLSTATE `P0429`) before any effect. The night's terminal cleanup still deletes receipts. |
| `track_analytics_event` | At most 120 events per account per rolling hour (no participant caller today). | `BEFORE INSERT` trigger on `public.analytics_events` raises `analytics event limit reached` (`P0429`). |
| `POST /api/profile-photo/review` | Removed (404). | The optional vision review is server-internal (`lib/server/photo-review.ts`) and runs only inside publication, on the copy publication prepared; a disapproved photo still gets 422. |

Tests: `scripts/test-anonymous-abuse-quotas.mts`.

### Landing waiting ticket (#609, 2026-11-29)

The landing email form moves into the waiting ticket shown when no night can be
booked. Its input contract is unchanged: one email field, no native validation,
`isValidEmail` checked before any request (refusal shown under the field, no
request sent), then `subscribeEmail(email, locale, "landing")`, whose route and
service RPC remain authoritative and choose `landing-night-announcements-v2`.
A 400 reads as the invalid message; any other failure keeps the typed address
and can be retried. `tests/onboarding/landing.spec.ts` covers the refusal before
request, the failed save and retry, and the saved and already-listed results.


### Participant photos shared in memory across screens (#640, 2026-12-08)

No new input. The `profile_photo_presentation` projection keeps its runtime
checks (`source` string, `roundCrop` through `isPhotoCrop`, `roundSource` string;
anything else is no projection), now in `parsePresentation` of
`lib/photo-cache.ts`. A projection is read at most once per profile and photo
generation and is shared by every screen of that generation, and only while the
participant revision (`my_participant_revision`, unchanged contract) was confirmed
less than 45 s ago with no signal or recovery since; otherwise every screen reads
it again. A transient error (status 0, 408, 429, 5xx) is not recorded and retries
as before. Downloaded
images are kept as in-memory `Blob`s keyed by bucket and immutable Storage path
(the same `photoStoragePath` validation), bounded to 64 entries, evicted when a
later projection no longer names them, and emptied on every account change and
when the guest leaves or the night ends. Nothing is read from or written to
browser storage. Storage downloads keep their fresh nonce and `no-store`, and
Storage RLS remains authoritative for every download.

### Blocked browser storage (Z6-M2, #493, 2026-12-09)

No key, value, bound or parser changes. What changes is the failure mode: when
the browser refuses storage (Safari "Block All Cookies", some private modes, a
full quota), the getter or a write throws. `lib/safe-storage.ts` now reads
`localStorage` and `sessionStorage` for the language preference
(`amourette-locale`, legacy `paramour-locale`), the room hint, chat read
markers, the night a tab entered and the chat delivery recovery. An unreadable
store reads as empty, a refused write is dropped, and a language chosen while
storage is blocked holds in memory for the page. Every value read is still
checked as before (`isLocale`, `parseStoredMessages`, exact `"1"` flags; the
remembered night id is only a filter on a server read) and authorizes nothing;
the server remains the authority. Covered by `tests/layout/blocked-storage.spec.ts`.

### Crop coordinates rounded before sizing (#495, 2026-12-09)

| Input | Contract | Enforcement and feedback |
| --- | --- | --- |
| `crop`, `roundCrop`, `roundSourceCrop` of a photo save (ticket, stored source, recrop) | Unchanged shape and bounds (`isPhotoCrop`, pixel-square rounds). After validation the photo route rounds each value to a millionth of a percent (`quantizePhotoCrop` in `lib/photo-upload.ts`); a width or height that rounding would push past the image edge is clamped to it. `photoCropPixels` then computes each edge as an exact integer division rounded half up, the same result as the SQL `numeric` recomputation in `submit_profile_photo_crop` and `submit_profile_photo_framing`. The rounded values are the ones sized, stored and sent to the RPC. | No new refusal. Before, float rounding disagreed with SQL on half-pixel edges and a valid frame (for example the default frame of a 1290x2796 screenshot) was refused with `invalid photo dimensions` on every retry. A crop that rounding makes invalid is still refused by the existing `isPhotoCrop` and square checks with `invalid_photo`. `scripts/test-photo-sql.mjs` sends 849 frames (default frames of nine phone sizes, then random frames) through the route's sizing into the real RPCs and requires every one to be accepted. |


### Photo pixel count checked at selection (#495, 2026-12-09)

| Input | Contract | Enforcement and feedback |
| --- | --- | --- |
| Selected photo file (onboarding, editor, "Choose another photo") | Unchanged type, size and 25-million-pixel bounds. For JPEG, PNG and WebP the browser reads the pixel size the header declares (JPEG frame header, PNG `IHDR`, WebP `VP8 `/`VP8L`/`VP8X`) from the first 512 KiB, without decoding, in `photoHeaderSize` of `lib/photo-dimensions.ts`. Width times height above `MAX_PHOTO_PIXELS` (25,000,000, the server's `limitInputPixels`) is refused before the crop opens. A header that cannot be read, or that does not match the declared type, is not refused here. HEIC keeps its server conversion path. | Browser refusal at selection with `photoTooManyPixels` ("This photo is too big to send. Choose another one."); the crop does not open and another photo can be chosen at once. The server stays authoritative: `validatePhotoContent` still refuses the same sources. `scripts/test-photo-dimensions.mts` compares the header size with sharp for every format and variant, and checks that 5000x5000 passes and 5000x5001 is refused by both the selection check and the server; `tests/profile/door-onboarding.spec.ts` covers the refusal at selection for each format. |
