# The first night ends at midnight, changed by a one-off migration

Decided 2026-12-10, the day of the first night, by the founder. He approves the
change by merging the pull request that carries this file.

**Context.** The first night was scheduled from 20:00 to 23:00, Paris time, and its
bookings have been open since 2026-11-30. The founder wants it to end at midnight.
Once bookings are open, `private.launch_night_guard` refuses any change to the three
times of a night, so the admin cannot move the end. Letting a founder change a
schedule after bookings opened, and telling the booked guests, is #604; it is not
built.

**Decision.** The end of this one night moves from `2026-12-10T22:00:00Z` to
`2026-12-10T23:00:00Z` through
`supabase/migrations/20261210000001_first_night_closes_at_midnight.sql`. Opening
time, guaranteed launch time, threshold and everything else stay as they are.

**Why a one-off migration and not #604.** #604 is a founder command, a guest
notification and their tests: too much to write, review and release safely in the
few hours before the doors open. A migration is the only path by which anything
reaches the production database (`docs/production-cutover.md`), and one that
changes a single column of a single row, replacing no function and no application
code, is the smallest thing that can go wrong on the day.

**Why before the opening.** A like copies the night's end into its `expires_at`
when it is written, a match does the same, and two likes only become a match when
their `expires_at` are equal. Moving the end while guests are in the room would
leave earlier likes on the previous end. The migration therefore acts only on a
night that has not opened; applied later, it does nothing.

**How it is kept safe.**

- It acts only when the row is exactly as expected: that id, not ended, not opened,
  still ending at the previous time. On an empty database and on development the
  night does not exist and the file does nothing.
- It never fails the release. Any refusal (a missing right, a lock not granted
  within the ledger's ten seconds, a constraint) is caught, the block is rolled back
  as a whole, and the night keeps its previous end. The accepted failure is "the
  night still ends at 23:00"; a night that cannot open, launch or end is not.
- The guard is switched off for the one statement and back on inside the same
  transaction. Switching a trigger off takes a lock that keeps every other writer
  of `venue_nights` out until the commit, so no other change passes without the
  guard, and a rolled-back block restores it.
- `scripts/test-first-night-end-migration.mjs` runs the file's own statements on a
  database built from every migration, against a test night in the same state:
  the change, each no-op case, two refusals provoked for real, and a whole night
  lived on the real clock next to an untouched night that ends at the previous time.
- `scripts/test-first-night-end-concurrency.mjs` runs it on a PostgreSQL 17 server
  against a second session, as the minute job is in production: a write or a night
  transition in flight, a lock not granted in time, and a real deadlock. It waits
  and applies, or gives up and leaves the night as it was; it never raises.

**What guests see.** No mail carries the end of the night, so none is sent or
corrected. The booking page, the landing and the room read the end on every load
and show midnight once the migration is applied. Access to a reservation, computed
when it was issued as the end of the night plus 24 hours, keeps that value: one
hour less margin than a reservation made after the change, a full day after the
night either way.

**Still to do.** #604 stays open. When it ships, this migration and its test remain
as history; the test can be deleted with a pull request that says so, since the
night it rehearses will be long over.
