# Night journey shared style: keep the night look, make problems visible

Decided by Marwane on 2026-12-09, for issue #616 (night journey in the "billet doux" direction).

## Decision

The guest's night journey (arrival from the bar QR, door QR, profile creation, consent)
keeps the night look it already shares with the landing:

- Buttons stay `.night-button` / `.night-button-primary`: ruby pill, Jost uppercase,
  the same call to action as the landing.
- Fields stay `.night-input` and `.onb-input`, choices stay `.onb-choice`, cards stay
  `.night-card` / `.night-panel`, checkbox cards stay as they are.
- **One change:** a problem the guest must notice is a `.night-alert` block (blush
  border, warm bordeaux ground, cream text, a round blush "!" badge), instead of a grey
  sentence on a card that looks like any other text.

Three directions were compared on real phone captures: A (this one), B (the
reservation page's own style: sentence-case ruby button, square fields) and C (cream
"paper" cards and errors).

## Why

- The buttons already match the landing, so the journey from Instagram to the bar
  reads as one product. B would have made the night journey match the reservation page
  but break with the landing; C stood out from the rest of the night.
- The real defect was the error: in the onboarding, a refused save looked like a
  neutral note and was easy to miss.
- The smallest change ships safely before the first night (2026-12-10).

## Where it lives

- `app/globals.css`, `@layer components`: `.night-alert` (with its `::before` badge).
- First use: the onboarding message (`Message` in `app/profile/OnboardingWizard.tsx`).
  Other night screens adopt `.night-alert` for errors the guest must act on; inline
  field hints may stay small `text-blush` lines.
- The reservation page keeps its own styles in `components/booking/booking.module.css`
  (decision of 2026-11-28, reservation page as an invitation).
