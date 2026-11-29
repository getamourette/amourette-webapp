# When no night can be booked, the landing ticket waits for its date and collects the email

**Decision (2026-11-29, #609, chosen by Marwane over three rounds of mocks):** when
`/api/launch/next` returns no night (none scheduled, the next one hidden from the
landing, or the read fails), the hero ticket stays where it is, with the same
shape, and becomes a ticket waiting for its date:

- `Prochaine soirée`, a handwritten `Date à venir` and `Un bar à Paris`, then the
  perforation;
- in the stub, where the booking button would be: the email field, the ruby
  `Recevoir la date` button, the consent sentence and a secondary
  `Suivre @amouretteapp` link;
- once the email is saved, the form gives way to a confirmation line and a
  `Sur la liste` rubber stamp lands on the ticket (no animation under reduced
  motion).

Choices inside it, each with its reason:

- **Email first, Instagram second.** Marwane asked whether to point visitors to
  Instagram instead. Most of them arrive from Instagram already; a post reaches
  only who the algorithm shows it to, while an email reaches everyone the day
  bookings open; and the list is ours, a measure of demand before booking the
  next bar. Instagram stays as a link under the form and in the header.
- **Same ticket, not a different object.** Rejected: a guest-list sheet and a
  plain form on the background. The visitor sees the same object whether a night
  is open or not, and the email form sits exactly where the booking button sits.
- **Short copy, no explanatory line.** The handwritten date and `Un bar à Paris`
  already say what is missing; the button says what you get. It keeps the field
  and the button on the first screen of a small phone.
- **The consent sentence is unchanged, verbatim.** It is the copy recorded as
  `landing-night-announcements-v2`; editing it would need a new consent version
  and a migration of the subscription guard. Source `landing`, the server-chosen
  version and the input contract are unchanged.
- **The old shared `WaitlistForm` is removed.** The landing was its only user;
  its unused strings go with it.

**Not decided here:** what a returning participant sees on the landing (#608).
Copy written by a Neon subagent and checked against `docs/voice.md`; English and
Spanish are agent translations, to be reviewed.
