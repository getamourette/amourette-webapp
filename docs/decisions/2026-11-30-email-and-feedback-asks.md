# How a guest is asked for an email and an opinion (#617)

Decided by Marwane on 2026-11-30, before the first night (2026-12-10), one point at a time.

## Decision

1. **The next-nights email is asked once, on the booking form.** An unticked,
   optional checkbox sits under the email field that the reservation already
   requires. No Instagram handle is asked anywhere.
2. **The night itself asks for no email.** The live-room popup (after two minutes
   of active use) and the inline email cards of the waiting room and the empty
   live room are removed.
3. **Instagram takes their place.** A plain link card, "Suis @amouretteapp sur
   Instagram / On y annonce les prochaines dates.", appears in the waiting room,
   the empty live room, the screen after leaving, and the survey thank-you page.
   Never in the live room with people in it, and never in the next-day survey
   email, which stays a service message.
4. **Evening feedback stays on demand.** "Donner mon avis" remains in the room
   menu and in the leave confirmation; no automatic popup during the night. The
   feedback form will also be offered on the screen after leaving.
5. **The next-day survey is rewritten in the tutoiement of `docs/voice.md`**
   (Neon variant A, "Un petit mot sur la soirée"), so it no longer repeats the
   evening question "Comment s'est passée ta soirée ?". It keeps its four closed
   questions; the evening feedback keeps the free text. Its sending stays off
   per night until its legal basis is settled.

## Why

- **In person first.** Two minutes after entering, a guest should be looking
  around the bar, not filling a form. Every guest of the first night has booked
  and typed an email already: asking again during the night was a duplicate ask
  at the worst moment.
- **Consent where the address is given.** The booking form is where the guest
  types the address, so the optional opt-in belongs next to it. A pre-ticked box
  would not be valid consent.
- **No Instagram handle.** A handle lets someone find a guest outside the bar,
  against "Women first" and the rule that nobody can write from home.
- **Instagram as the follow-up channel.** The founder wants more followers; a
  link costs the guest nothing and asks for no data. Keeping it out of the
  survey email keeps that email a service message.
- **Feedback on demand.** Most guests never tap "Leave": the survey remains the
  main source of opinions, and the free-text evening form catches what comes on
  the spot without interrupting anyone.

## Consequences

- The sources `room_popup`, `waiting_room` and `empty_room` stay valid in the API
  and the database for existing subscriptions (consent `global-live-night-email-v1`,
  whose sentence is kept in `lib/email-preference-strings.ts` and
  `docs/design.md`); no screen sends them any more.
- The booking opt-in and the survey rewording change consent sentences: they get
  new consent versions and a migration, in their own pull request.
- Feedback after leaving needs `submit_venue_feedback` to accept a presence that
  left tonight, also through a migration. Leaving itself stays one tap: the form
  comes after, never before, because leaving is a safety action.
