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

**Yes.** 25 guests arriving three times faster than on the night, all from
one address, with the production Auth limits applied per address and the
database held to half a CPU: 25 of 25 got into the room in each of five runs,
with no request error and no 429. In the reference run (run 5), entering the
room took under 0.3 s for 95 % of guests, 99 % of requests answered within
1.2 s, and matches and messages reached the other phone within 1 s (p95).

**The margin is real but not wide.** At 25 the database averaged 6 to 7 % of
a CPU but its arrival bursts reached 28 to 41 % against a cap of 50 %, and in
one run of five a match took 4.6 s to reach the other phone. At 50 it degrades:
entries took up to 17 s (p95) and up to 46 s, requests queued until the
database connection pool timed out, likes and check-ins deadlocked, and 1 to 6
of 50 guests did not get in depending on the run. What breaks first is the database (CPU during bursts, and one row
every interaction of the night waits on), not a Supabase plan limit.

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
3. **Entry**: the room entry sequence of `app/v/[venueSlug]/_room/entry/useRoomEntry.ts`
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

Five workflow runs on 2026-12-03: 47004896631, 47009399335, 47013926037,
47021432194 and 47028773202. **Run 5 is the reference**, played by the final
runner. The review of this pull request found, in two rounds, that runs 1 to 3
sent the participant revision reads without the app's coalescing and left out
part of the chat refresh, and that run 4 still let night checks overlap (the
app runs one at a time) and did not retry a failed entry the way the room's
error screen does. Runs 1 to 4 are kept as a reproducibility check: their
25-guest results agree with run 5.

The database is capped at half a CPU in every pass (the attempt to lift the cap
in run 2 did not take effect: the database still peaked at the cap). Auth
per-address limits were off in run 1 (see "Sign-in refused") and on in the
others; 25 or 50 sign-ins never approach them.

| | 25 guests, run 5 | 25 guests, runs 1-4 | 50 guests, run 5 | 50 guests, runs 1-4 |
| --- | --- | --- | --- | --- |
| Guests in the room | 25 | 25, 25, 25, 25 | 49 (5 after an automatic retry) | 48, 50, 49, 44 |
| Request errors | 0 | 0 | 0.67 % (pool timeouts, deadlocks) | 0.06 to 2.0 % |
| Auth 429 | 0 | 0 | 0 | 0 |
| All requests p50 / p95 / p99 | 9 / 550 / 1,184 ms | 7 to 14 / 405 to 1,057 / 892 to 1,764 ms (runs 3, 4) | 97 / 3,592 / 7,105 ms | 80 to 306 / 2,702 to 5,994 / 5,570 to 10,003 ms (runs 3, 4) |
| Room entry after onboarding, p95 | 259 ms | 71 to 256 ms | 17.4 s (max 46 s) | 6.1 to 24.5 s |
| Photo publication (`/api/profile-photo`), p95 | 0.85 s | 0.7 to 1.7 s | 3.8 s (one refused, 400) | 4.1 to 8.9 s |
| Match reaching the other phone, p95 | 0.45 s (13 matches) | 0.8 to 4.6 s | 5.9 s | 5.0 to 11.2 s |
| Message reaching the other phone, p95 | 0.95 s (78 messages) | 0.47 to 0.52 s | 5.4 s | 2.0 to 9.9 s |
| Likes refused | 0 of 101 | 0 | 35 of 339 | 11 to 44 of 326 to 350 |
| Database CPU during arrivals, mean / p95 (cap 50 %) | 6 / 28 % | 4 to 7 / 9 to 41 % | 19 / 50 % | 15 to 28 / 50 to 51 % |
| Share of arrival samples at the cap | 0 % | 0 to 3 % | 24 % | 20 to 46 % |
| Requests per second after the arrivals | 7.7 | 7.5 to 8.9 | 14.3 | 12.5 to 14.7 |
| Runner load before the pass (1 min) | 1.33 | 0.89 to 1.07 | 0.43 | 0.01 to 0.37 |

CPU figures are `docker stats` samples of the database container (one every
4 to 5 s) over the first 600 s of each pass; "at the cap" means 48 % or more.

Cost of one guest, the same in every run:

- **25 to 27 requests from the scan to the room**: 5 at the scan (sign-in, venue,
  scan record, night, profile), 3 on the onboarding page plus the revision
  RPC, 3 for the photo (permission, Storage upload, publication), 13 for the
  room entry, then the arrival record.
- **What it costs the others**: each arrival made about 6 other phones reread
  the whole room at 25 guests (148 to 177 room rereads from participant signals for 25 arrivals)
  and about 11 at 50, each reread being 6 requests plus one per match, on top of 9
  to 16 private signals. The work an arrival causes grows with the room, and
  each reread also gets dearer as the room grows (the visible set is computed
  per request), so the total grows faster than the guest count.
- **Steady state**: 18 to 21 requests per guest per minute, mostly the 5 s
  night poll (2,253 to 2,576 of the 5,744 to 6,482 requests of a 25-guest
  pass in runs 1 to 3).
- **Realtime**: one socket per phone, 11 to 13 channel joins per guest over a
  pass, about 1.1 events per second for the whole room at 25 and 2 to 3 at 50.

## First bottleneck

**The database, in two ways.**

1. **CPU during arrival bursts.** At 25 guests the capped database averaged
   5 to 7 % of a CPU and touched the cap for at most a few seconds per pass
   (0 to 3 % of the arrival samples). At 50 it sat at the cap a fifth to a half of the
   arrival time, every read queued behind the others (entries of 6 to 25 s,
   matches arriving after 5 to 11 s), and PostgREST requests waited so long
   for a database connection that some timed out (504: 249 in run 4, at least 34
   in run 5; the
   local PostgREST pool, whose size on the hosted project is not known here). The statements that cost the most database time,
   in this order in every pass of runs 1 to 3: the 5 s night poll on
   `venue_night_public_state` (16 ms of database time each at 25, 88 ms at 50), the profile
   reads behind each room reread, `room_candidates` (request median 43 ms at 25,
   466 ms at 50) and the participant count. This matches the visible-set cost
   recorded on the issue (ex-Z3-I14, Z2-M6).
2. **One row for the whole night.** Each like, match and message locks the
   night's `venue_nights` row (`FOR UPDATE` in `private.lock_stats_night`,
   called by the statistics trigger `guard_stats_interaction`), so all the
   interactions of a night run one after the other, and a like that already
   holds other locks can deadlock with another. 19 of the 20 deadlocks logged
   in run 3, 19 of 20 in run 4 and 18 of the 20 logged in run 5, waited on that row; the
   others were `check_in` waiting on the like eligibility lock held by a like.
   At 25 no deadlock occurred in five runs; at 50 it produced the refused
   likes, nine messages refused by the statement timeout in run 3 (the chat
   marks them failed and offers a retry) and 4 to 5 failed check-ins (runs 4
   and 5; in run 5 the room's automatic retry let those guests in).

Neither is fixed by a larger Supabase plan with certainty: the CPU part would
gain from a larger compute, the single-row part would not.

## Sign-in refused with 429: what the guest sees

Measured on the local stack with the production value (300 per hour per
address) once per-address limiting was really on. **Supabase Auth applies its
per-address limits only when it is told which header carries the client
address.** The hosted platform sets it; the CLI's local stack does not, so in
the first run 479 anonymous sign-ins from one address all passed. The workflow
now recreates the local Auth container with `GOTRUE_RATE_LIMIT_HEADER` set to
the header the local gateway fills.

- Exactly 300 sign-ins were accepted from a full budget, then Auth answered 429
  (four times, runs 2 to 5). The budget is a bucket of 300 refilled at the hourly
  rate: after it is spent, one new guest gets in every 12 s (every 2 minutes at
  the default of 30).
- The guest scanning the QR then sees the room's load error screen: "Couldn't
  load this page. The connection failed. Amourette tries again on its own in a
  moment." with a Try again button (the French rendering is in the captures).
  Not a blank screen: the page retried on its own (2 to 3 refusals), got the
  next refilled place, and reached the first onboarding step without any tap,
  in French and in English.
- What the screen does not say: that the problem is not the guest's
  connection, or that mobile data would get through. At 300 per hour a
  first-night crowd of 25 never sees it.

Captures (390 px, refused then after the automatic retries) are in the pull
request.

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
| Realtime messages per second | Free 100, Pro 500 | plan default | About 1.1 events per second for 25 guests, 3 for 50 |
| Realtime channel joins per second | Free 100 | plan default | 11 to 13 joins per guest spread over the night; far below the limit |
| Postgres Changes | every change is authorized against every subscriber, on one thread; a bigger compute does not speed it up | n/a | grows with guests squared; see the bottleneck |
| Database compute | Free plan: Nano, shared CPU, up to 0.5 GB, 60 direct connections, pooler 200 clients, pool 15 | Free (`docs/production-cutover.md`, 2026-11-16) | 5 to 7 % of one CPU on average for 25 guests (capped local stand-in), short peaks at half a CPU; saturated at 50 |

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
  adds the latency of the bar network and of the hosted services.
- **Not measured**: the hosted Realtime cluster and its quotas, Vercel's
  functions and their Hobby limits (the photo route ran on a local
  `next start`), token refresh, phones going to the background and coming
  back, network loss, departures, a sustained hour, iPhone Safari and Android
  Chrome on the real Wi-Fi, and photo review (off).

## Recommendation for 2026-12-10

**Keep the Free plan for the 10th and change no setting.** 25 guests passed
five times out of five on a stand-in for Nano, with the arrival rate tripled,
and the real night spreads the same arrivals over three times as long.

- **Before the night**, read the values in "Founder checks" below. Two of them
  can stop the night at the door and matter more than the plan: the anonymous
  limit must still read 300 per hour, and CAPTCHA must be off.
- **Upgrading to Pro for a week is not needed for 25 guests**, and its benefit
  for the first bottleneck is not shown. Checked on the pricing page on
  2026-12-03: Pro is from USD 25 per month, charged up front and billed
  monthly, includes the Micro compute through USD 10 of monthly compute
  credits (compute is billed hourly), and the docs mention credits for unused
  time only on cancellation, not a weekly price. Micro is also a shared CPU, so
  its gain on the CPU part is plausible but not measured, and it does nothing
  for the single-row part. Reconsider only if the night is expected above
  about 30 guests, which is untested.
- **On the night**, keep the Supabase dashboard's database CPU chart open; if
  guests report a stuck room, the retry button and the automatic retries
  recover a refused check-in or read.
- **Do not plan a crowd of 50 on the current code** before the follow-ups
  below.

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
  guests the database averaged about a seventh of the half CPU here, so a booking
  during the pass should only be slower; the pass is still kept away from the
  hours people book. Photo uploads run Vercel functions on the Hobby plan: if
  photo review is on in Production (`PROFILE_PHOTO_REVIEW_ENABLED`), each photo
  is also a paid vision request, about 25 in total.

## Follow-ups proposed (not done here)

1. **Stop serializing a night's interactions on one row.** In
   `private.lock_stats_night`, lock the night row `FOR SHARE` instead of
   `FOR UPDATE` for likes, matches and messages (the night's terminal transition
   keeps its exclusive lock, so an interaction still cannot land after the end).
   Expected: no more interaction deadlocks and no message queue behind likes.
   Not measured: it needs a migration and a pass of this runner, in its own
   pull request.
2. **Make the 5 s night poll and the room reread cheaper or rarer** (the
   visible-set cost, ex-Z3-I14 and Z2-M6; coalescing and targeting, #195).
   This is the CPU part of the bottleneck.
3. **Door copy on a refused sign-in**: say the bar network is busy and the
   page keeps trying, rather than "the connection failed". Product decision.
4. **Runner gaps**: token refresh, background and foreground, network loss,
   departures, a sustained hour, and a pass against a real Nano, all listed in
   #262.

## Reproduce

Actions > "Venue-night load test" > Run workflow (once merged). It also runs on
every push to a pull request whose diff touches one of the three files (GitHub
evaluates the path filter on the whole pull request), about 40 minutes each. Locally, with a running
`supabase start` stack and `next start -p 3100`:

```bash
node scripts/venue-night-load.mjs --participants 25 --arrival-seconds 600 --steady-seconds 180 --label p25 --out p25.json
node scripts/venue-night-429-capture.mjs --out-dir captures
```
