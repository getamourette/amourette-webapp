# Venue-night load test

- Issue: #262. Question for the first night (Thursday 2026-12-10, Amalgam, 20 to
  25 guests arriving between 20:00 and 20:30, most on the bar Wi-Fi behind one
  public address): do 25 guests get in, and if not, what breaks first?
- Runner: `scripts/venue-night-load.mjs`, 429 capture
  `scripts/venue-night-429-capture.mjs`, workflow
  `.github/workflows/venue-night-load.yml` (manual dispatch, or a pull request
  that changes one of these three files).
- Measured on a disposable local Supabase stack in a GitHub runner (4 vCPU,
  16 GB), never on the development or production project. Forge cannot run the
  stack: it has no container runtime and unprivileged user namespaces are
  blocked, so no figure here comes from Forge and the other threads' browser
  tests on Forge could not disturb it.

## Answer

RESULTS_ANSWER

## What the runner plays

Each participant is a real anonymous Auth user with its own session; RLS applies
to every measured request. The service-role key only creates and removes the
test venue and night, as a founder does in `/admin`.

1. **Scan**: anonymous sign-in, `venue_by_slug`, `record_venue_scan`,
   `venue_night_state`, own profile (none yet).
2. **Onboarding**: the participant revision RPC and the private
   `participant:<id>` channel start (`components/PhotoSync.tsx`); venue, owner
   profile and age reads; a pause (45 s ± 50 %); then the real photo journey
   through the application: `POST /api/profile-photo/upload`, Storage signed
   upload of a 1080×1350 JPEG, `POST /api/profile-photo` (Sharp processing,
   profile creation). Photo review is off, as on the browser suites.
3. **Entry**: the room entry sequence of `app/v/[venueSlug]/page.tsx`
   (venue, night, profile, age, presence history, `check_in`, night
   projection, feed, likes, matches, `record_room_arrival`). The night starts
   in `waiting` with a launch threshold of 4, so the first phones wait and
   re-enter together when it goes live.
4. **Room**: the app's own timers: night projection every 5 s (plus the owner
   presence read when its revision moved), participant revision every 30 s,
   heartbeat every 120 s; Realtime channels for the night, presence, matches
   and the unfiltered room messages; every participant signal and match event
   triggers the full room read (six reads plus one profile per match), with
   the app's 200 ms coalescing.
5. **Social**: each newly seen candidate is liked with probability 0.35 after
   4 to 36 s (`write_like` with the feed's token). A match opens the chat page:
   the room unmounts, the chat reads run, two channels join, the partner state
   is polled every 15 s, three messages are sent 4 to 12 s apart, then the room
   mounts again with a full entry.
6. **Removal**: every user and the venue are deleted at the end (cascades to
   nights, presence, likes, matches, messages and photos).

Arrivals: groups of one to three, uniformly spread. **The 30-minute arrival
window is compressed to 10 minutes** (three times the real rate for 25 guests,
six times for 50), so the arrival phase is harsher than the night.
Profiles alternate woman and man, each interested in the other.

## Results

RESULTS_TABLE

## First bottleneck

RESULTS_BOTTLENECK

## Sign-in refused with 429: what the guest sees

RESULTS_429

## Limits: documented, configured, measured

Documentation read on 2026-12-03:
https://supabase.com/docs/guides/auth/rate-limits,
https://supabase.com/docs/guides/realtime/limits,
https://supabase.com/docs/guides/realtime/postgres-changes,
https://supabase.com/docs/guides/platform/compute-and-disk,
https://supabase.com/pricing.

| Limit | Documented default | Production setting | Need for 25 guests on one address |
| --- | --- | --- | --- |
| Anonymous sign-ins (`rate_limit_anonymous_users`) | 30 per hour per IP, burst equal to the limit | 300 per hour per IP, set 2026-11-19 and read back through the API on 2026-11-20 (`docs/production-cutover.md`); to read again before the night | 25, plus retries and crawlers. 300 is 12 times the need; 30 would refuse from the 31st sign-in of the hour |
| Token endpoint, includes refresh (`rate_limit_token_refresh`) | 150 per 5 minutes per IP, burst 30 | 150 (unchanged, `docs/production-cutover.md`) | Tokens last 3600 s, so each phone refreshes about once an hour, spread like the arrivals. Modeled, not exercised: the runs are shorter than a token's life |
| Sign-ups and sign-ins with a password or OTP | 30 per 5 minutes per IP | default | Guests never use them; only founders |
| Realtime concurrent connections | Free 200, Pro 500 | plan default (Free) | One socket per phone: 25 measured for 25 guests |
| Realtime messages per second | Free 100, Pro 500 | plan default | RESULTS_RT_RATE |
| Realtime channel joins per second | Free 100 | plan default | RESULTS_RT_JOINS |
| Postgres Changes | every change is authorized against every subscriber, on one thread; a bigger compute does not speed it up | n/a | grows with guests squared; see the bottleneck |
| Database compute | Free plan: Nano, shared CPU, up to 0.5 GB, 60 direct connections, pooler 200 clients, pool 15 | Free (`docs/production-cutover.md`, 2026-11-16) | RESULTS_DB_NEED |

Not readable without the production dashboard, so not verified tonight: the
current values above, CAPTCHA state, compute size, Realtime settings and the
database's recent CPU and Disk IO. The exact clicks are in the pull request
and below ("Founder checks").

## What these figures prove and do not prove

- **Proven**: the application's request pattern for 25 and 50 guests, its cost
  in requests, the latencies and errors of a real Supabase stack (Auth,
  PostgREST, Realtime, Storage, Postgres with every migration) under that
  pattern, with the production Auth limits applied per address, and the
  guest's screen when Auth answers 429.
- **Approximated**: Nano. The local database is capped at half a CPU of the
  runner; Nano's shared CPU, its 0.5 GB of memory, its Disk IO budget and the
  network between Vercel in the United States and the database in Paris are
  not reproduced. Local round trips are about 1 ms; on the night each request
  adds the phone-to-Vercel and phone-to-Supabase latency of the bar network.
- **Not measured**: the hosted Realtime cluster and its quotas, Vercel's
  functions and their Hobby limits (the photo route ran on a local
  `next start`), token refresh, phones going to the background and coming
  back, network loss, departures, a sustained hour, iPhone Safari and Android
  Chrome on the real Wi-Fi, and photo review (off).

## Recommendation for 2026-12-10

RESULTS_RECOMMENDATION

## Founder checks before the night (production dashboard)

Project `amourette-prod`, https://supabase.com/dashboard, then:

1. **Authentication > Rate Limits**: read "Rate limit for anonymous users"
   (expected 300 per hour) and "Rate limit for token refreshes" (expected 150
   per 5 minutes).
2. **Authentication > Attack Protection**: "Enable Captcha protection" must be
   off. The app sends no CAPTCHA token, so if it is on, every guest's sign-in
   fails at the door.
3. **Authentication > Sign In / Providers**: "Allow anonymous sign-ins" on.
4. **Project Settings > Compute and Disk**: the compute size shown (expected
   Nano on Free).
5. **Project Settings > Realtime** (or **Realtime > Settings**): "Max
   concurrent clients" and "Database connection pool size".
6. **Reports > Database**: the CPU and the "Disk IO % consumed" charts of the
   last 7 days (a baseline before the night).
7. **Organization settings > Billing**: the plan (expected Free) and whether a
   spend cap is on.

## Production pass: plan, not run

#262 asks for a pass on the production database. It is **not run** and needs
Marwane's explicit approval in the thread. The plan:

- **When**: a weekday morning, not the 48 hours before the night, when no one
  is booking; 25 minutes in total, announced in the thread first.
- **Volume**: 25 participants, the same scenario as here at the real 30-minute
  arrival rate compressed to 10 minutes, from one machine (one address). That
  spends 25 of the address's 300 anonymous sign-ins per hour; it does not touch
  the bar's budget, which is per address.
- **Target**: a dedicated venue and night created by a founder in `/admin`
  (the runner cannot hold the production service-role key, which lives only in
  Vercel Production). The runner refuses production today; a production mode
  is a separate change to review on its own (guard, stop conditions: stop at
  the first 5xx burst or a p95 above 3 s).
- **Data created**: 25 anonymous Auth users, their profiles, photo files in the
  photo buckets, presence, likes, matches, messages, venue scans and room
  arrivals (which feed the founder analytics and the night report), possibly
  moderation queue entries for the photos.
- **Removal, verified by counts, founder approved**: end the night (its
  scheduled end deletes presence, likes, matches and messages); delete the 25
  users by the ids the runner records (profiles and photo rows cascade) and
  their Storage objects; delete the venue (nights and reports cascade); then
  count users, profiles, photo objects and analytics rows back to their values
  before the pass. Append-only moderation history is not touched because the
  pass removes nobody.
- **Risk for a real booking**: the booking pages share the Nano database. At 25
  guests the database stayed below a third of the half CPU here, so a booking
  during the pass should only be slower; the pass is still kept away from the
  hours people book. Photo uploads run Vercel functions on the Hobby plan: if
  photo review is on in Production (`PROFILE_PHOTO_REVIEW_ENABLED`), each photo
  is also a paid vision request, about 25 in total.

## Follow-ups proposed (not done here)

RESULTS_FOLLOWUPS

## Reproduce

Actions > "Venue-night load test" > Run workflow (once merged), or push a change
to one of the three files on a pull request. Locally, with a running
`supabase start` stack and `next start -p 3100`:

```bash
node scripts/venue-night-load.mjs --participants 25 --arrival-seconds 600 --steady-seconds 180 --label p25 --out p25.json
node scripts/venue-night-429-capture.mjs --out-dir captures
```
