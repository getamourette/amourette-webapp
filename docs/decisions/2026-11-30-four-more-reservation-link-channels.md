# Four more reservation-link channels for the December 10 night

**Date:** 2026-11-30 · **Issue:** #627 · Extends
`docs/decisions/2026-11-25-reservation-link-channel.md` (#561), which stays in force.

## Decision

1. The closed `via` vocabulary grows from four to eight values: `street`,
   `instagram`, `venue_flyer`, `venue_story`, plus `friends` (friends of
   friends, second degree), `luma` (the Luma listing), `creator` (Paris
   micro-creators) and `groups` (local groups and communities in Paris).
2. Everything else in #561 is unchanged: exact match only, anything else
   (unknown, other casing, repeated) is recorded as no channel and never refuses
   a booking; written once beside the reservation; founders see confirmed totals
   only.
3. The values are generic channel kinds, not one value per creator, group or
   friend. Telling two creators apart is out of scope.
4. The three places that list the set change together: `BOOKING_CHANNELS` in
   `lib/launch-contract.ts`, and in SQL the column check and
   `record_launch_reservation_channel`
   (`supabase/migrations/20261202001700_launch_reservation_channel_more_links.sql`).
   `admin_launch_channel_counts` returns the four new keys beside the old ones.

## Why

- The night of December 10 is filled through these four channels on top of the
  street and Instagram links; without a value of their own, bookings coming from
  them would all land in "No link recorded" and the founders could not tell
  which channel works.
- One value per channel kind keeps the set closed and the totals comparable from
  one night to the next, the reason #561 refused free-form tags. A value per
  creator or group would be a new, open vocabulary and a separate decision.
- Widening the check and replacing both functions under the same arguments is a
  behaviour migration: no existing row can fail a wider check, and the admin
  page already in production ignores keys it does not read, so the live code
  keeps working on the new schema during the release.
