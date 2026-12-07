# The reservation opens in place from the email link, and its recovery entry sits under the evening

Decided 2026-12-03, #631.

**Context.** On the production rehearsal of 2026-12-02 a founder recovering their own
reservation found the entry only at the bottom of the event page, behind a toggle, and
then waited on "Ma réservation" after opening the emailed link. Measured on the local
production build with a throttled mobile profile (150 ms round trip, 1.6 Mbps, CPU x4,
each API answer delayed by its round trip plus 100 ms of server time), the email link
took 4.27 s to show the full reservation (median of 5). About 3.0 s went to downloading
and running the shared page code before the link could even be exchanged; the remaining
1.3 s were four requests in sequence: exchange, a server render of `/reservations/<id>`
with its page code, the reservation status, then the evening and the arrival QR.

**Decision.**

- After a successful exchange, `/reservations/access` replaces its address with
  `/reservations/<id>` (`window.history.replaceState`) and renders the reservation
  itself, instead of navigating to that route. The route's server render and its code
  are no longer on the path; the email proof, its exchange and rate limits are unchanged.
  The address, not component state, decides what the page shows, so a back navigation
  that restores this page at the reservation address shows the reservation again.
- Both pages paint French on the server, as the event page does since #603, so a French
  guest no longer sees "My reservation" before the switch. The in-place reservation
  starts in the language the link page already read.
- The event page shows one line under the evening card, "Tu as déjà réservé ?
  Retrouver ma réservation", which opens the existing recovery form at the end of the
  page and focuses its email field. The booking button stays the page's main action; the
  line is not shown next to a saved attempt, which already offers to continue. The
  alternative, the same line under the headline above the card, was shown to the
  founder as a capture.

**Result.** 3.97 s instead of 4.27 s on the throttled profile (median of 5), and
1.69 s instead of about 1.97 s on a normal 4G profile (60 ms, 9 Mbps, CPU x4). The
sequence after the exchange went from 1.31 s to 0.96 s.

**Not done, and why.** The largest share is the shared page code: every guest page
also loads the Supabase client (about 60 kB compressed of about 240 kB), because the
root layout mounts the participant photo sync and session notice. Moving them off guest
pages touches every page and the participants' live refresh, so it is a separate
change, not part of this fix. Serverless cold starts on Vercel are not reproduced by the
local measurement.
