# A rate-limited token refresh keeps the guest, and a wrong phone clock no longer decides her session

Decided 2026-12-18 (#675), after the runtime audit of 2026-12-16. Proposed by the
implementing agent and revised after a first independent review; the founder
approves it by merging the pull request that carries this file. It extends the
decisions of 2026-11-25 (a failed refresh never replaces a guest's identity) and
2026-11-26 (Auth requests time out).

**Context.** Access tokens last one hour and a locked phone refreshes nothing.
When many phones behind one venue address wake together, the refreshes beyond
Auth's per-address limit get HTTP 429. The installed client (`@supabase/auth-js`
2.108.2) keeps an expired session only when the refresh failed on the network or
on a 5xx. On a 429 it deletes the session, in the page's own read and in its two
background refreshes (waking up, the 30-second ticker), although Auth refused
nothing. The guest then saw "Your session has ended" and lost her profile,
matches, chats and blocks.

The same client compares the `expires_at` written by Auth's clock with the
phone's clock. A phone two hours ahead saw every token as expired: each read,
and each database request, sent a refresh and spent the same per-address budget.
A phone two hours behind kept using a token Auth had already expired.

**Decision.** The Supabase client gets its Auth `fetch` and its session storage
from one module, `lib/auth-fetch.ts`. Both leave everything as it was except for
an anonymous guest's session (`user.is_anonymous`):

1. **Rate limit.** A 429 answer to a guest's
   `POST /auth/v1/token?grant_type=refresh_token` is reported to the client as a
   network failure. The session stays in storage and the same refresh token is
   used again once Auth answers. The client retries a failed refresh up to eight
   times in 25 seconds, then again after a minute. After a 429 those retries are
   refused in the browser, without a request, until a delay has passed: 10
   seconds, doubling up to 2 minutes, each drawn at random between half and all
   of that value.
2. **Wrong clock.** When a guest session arrives, the phone's clock is compared
   with Auth's (`expires_at - expires_in`). Within one minute, nothing changes:
   the session is stored as Auth sent it. Beyond, its expiry is stored on the
   phone's clock, with the offset that was measured (`clock_ahead_s`).
3. **Changed clock.** A session stored with an offset is used only while the page
   can tell the clock is still off by that much: it measured the clock itself
   since it loaded and since it last came back to the front, and its monotonic
   clock and the phone's clock have advanced together since. Otherwise the
   client is shown an expired session, refreshes it, and the clock is measured
   again. A wake-up ends that trust because some phones stop the page's
   monotonic clock while they sleep: a clock corrected by as long as the sleep
   then leaves both clocks in step, and the page cannot tell that wake-up from
   any other. A session stored as Auth sent it is shown as expired when the page
   saw the phone's clock step back by more than a minute.
4. **Clock set back during a failure.** The client holds a failed refresh for a
   minute of the phone's clock. When a read finds the clock more than a minute
   earlier than the last failed refresh, the page reloads once; the new page
   starts without that hold. The client offers no other way to clear it. The
   reload waits while the browser reports the phone offline or while the focused
   field holds text; the next read tries again.
5. **Storage that refuses a guest's refreshed session.** The storage is the
   client's own: the browser's `localStorage` when it takes a write as the page
   loads, memory for that page otherwise, and a write, read or removal the
   browser refuses later throws to the client, as on main. One write is treated
   differently: a guest's refreshed session that the browser refuses to store
   (quota) over her own older one. The page holds it and reads it back, never
   the older one still in the browser. Each read tries to save it again, and a
   value another tab stored meanwhile replaces it. A held session is not saved,
   and nothing says it is: a reload starts from what the browser holds. A
   founder's session, a change of identity (sign-in, sign-out, another guest)
   and the client's other keys are never held.

**Why a founder's session is left alone.** A founder signs out on purpose. The
client's sign-out first refreshes an expired token and, when that fails as a
network failure, reports the error and keeps the session. Treating a founder's
429 as a network failure would therefore leave a second-factor session in
storage behind a sign-in form, to come back when the page is reopened. Guests
never sign out, and losing a session costs a founder one sign-in, not an
identity. So a founder's 429 follows the client's own rule, as before.

**Why in the transport and the storage.** The client decides to delete the
session, and whether a token has expired, inside its own code, before the
application sees anything. Its `fetch` and its storage are the two public
options that sit before those decisions and also cover the background
refreshes. No dependency changes, the client is not patched and the global
clock is not touched. The browser decides nothing about access: it only decides
when to ask Auth for a new token, and the server checks every token.

**What a guest sees.**

- A page that asks for the guest session (entering a room, opening a chat, the
  profile form) shows the existing "Reconnecting…" notice while the refresh is
  limited, about 25 seconds after the first failure, as for an outage.
- A room that was already open asks for nothing when the phone wakes up: it
  reads the database again. While the refresh is limited those reads go out
  without her token, the server refuses them and the room's own retries run; no
  "Reconnecting…" notice is shown. Her reads work again at the first refresh
  that succeeds. This is how an outage already behaved on that path.

**Measured with the installed client** (`scripts/test-guest-session-refresh.mts`,
simulated network). The 2-minute value is the ceiling of the delay held in the
browser, not the time between two requests: the requests fall on the client's
own retry instants.

- After a first 429: one or two more requests in the first 25 seconds, never
  less than 5 seconds apart, then one request every 85.4 seconds, sometimes
  170.8 seconds. Seven to ten requests in ten rate-limited minutes, against
  eight every 85 seconds without the delay.
- Service back 40 seconds after the first 429: recovered 85 seconds after it.
  In an open room reading every 5 seconds, service back at 240 seconds:
  recovered at 270 seconds. The worst case after the service returns is the
  time to the next request, up to 171 seconds.
- A clock two hours ahead or behind that stays so: no refresh on a read, one per
  real hour. One more at each page load and at each wake-up. A phone on time
  wakes up without a refresh.
- A clock two hours ahead corrected during a sleep of 61, 119, 120, 121 or 125
  minutes, monotonic clock paused: one refresh at the wake-up, and a token the
  server accepts.
- A browser that refuses to store: one refresh per hour on the page, not one
  per read; a second tab adds one.

**Not chosen.**

- Patching or replacing the client's refresh code, or upgrading it: the same
  result with a dependency risk a few days from a night.
- Always storing the expiry on the phone's clock (the first version of this
  change): a clock corrected while the phone was locked left a dead token in
  use for as long as the correction.
- Trusting a rewritten expiry across a wake-up when both clocks agree (the
  second version): a correction as long as the sleep is invisible that way.
- Reading the browser's value before the one it refused to store (the second
  version): a refreshed session was refreshed again on every read, and a
  sign-in could be followed by the previous guest.
- Letting a guest's refused refresh fail as the client's own storage does: the
  client then asks for a refresh on every read and reports an error each time,
  while Auth has already replaced her refresh token.
- Holding every refused write or removal, for any session (the third version):
  a founder's refused sign-in replaced the guest in memory and removed her from
  the browser, and a refused sign-out was reported as done while the session
  stayed stored. None of it is needed to keep a guest, so founders keep main's
  behaviour, errors included.
- Holding the refresh request open until the delay ends, for a finer spread of
  retries: every read would hang.
- Asking for the guest session on every wake-up so the notice shows in an open
  room: the notice covers the whole page on every route, the reservation and its
  arrival QR code included. Left as a product choice.
- Reading `Retry-After`: Auth is called from another origin and the header is not
  known to be exposed to the page (not verified against the hosted service).

**Known limits.**

- A phone whose clock was right when its token arrived, and is set back while
  the page is closed or while it sleeps with a paused monotonic clock, keeps the
  token for as long as the clock was set back, as before this change. The
  server refuses it; nothing is wrongly accepted.
- A session stored before this change keeps Auth's value until its next refresh.
- A wrong clock costs one refresh per page load and per wake-up. While that
  refresh is rate limited, the guest waits even if her token was still good.
- A wake-up is known from the `visibilitychange` event. A read that runs before
  it, or a sleep that never hides the page, still trusts the earlier
  measurement.
- A browser that never stores the session again keeps the guest on that page
  only. A page loaded while it still refuses gets the client's memory storage
  and sees no session; loaded later, it finds a refresh token Auth refuses once
  it is more than one rotation old. Either way she is told her session ended,
  and no guest is created in her place.
- On main and here alike, a sign-in the browser refuses to store fails with the
  browser's error, and a sign-out it refuses to apply fails and leaves the
  session stored, also after a reload. Not touched by this change.
- A founder's sign-out during a network failure reports an error and keeps the
  session. This is the client's behaviour before this change and is not touched.
- The reload after a clock set back takes a refresh that failed and a clock set
  back by more than a minute meanwhile. It waits for a network and for the
  focused field to be empty; text left in a field that is not focused is lost,
  and `navigator.onLine` can say online on a network that leads nowhere.
- The delay is held per tab and lost on a reload.
- The limit itself is raised in the Supabase dashboard by the founder before a
  larger night. This change makes a limited phone wait instead of losing its
  identity; it does not add capacity.
