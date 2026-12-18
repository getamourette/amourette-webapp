# The room page composes parts that own their state and their own clearing

Proposed 2026-12-17. The founder approves it by merging the pull request that
carries this file.

**Context.** `app/v/[venueSlug]/page.tsx` had grown to 3,535 lines: 59 states, 27 effects,
four Realtime channels, every timer and every dialog of the room in one
component. Any change to cards, likes, matches, entry, safety or departure edited
that file, so two unrelated tasks could not run in parallel without a conflict.
Emptying the room was one function that listed the state of everybody.

**Decision.**
- The page composes. Each part lives in `app/v/[venueSlug]/_room/<part>/` with its
  state, its effects, its reads and its views: `entry` (walking in, night, heartbeat,
  hiding, the guest's own account checks), `feed`, `likes`, `matches`, `safety`,
  `departure`. `ui` holds views with no behavior. `_room` is a Next.js private
  folder: nothing in it is a route.
- Parts share two small handles, in `_room/live/`, and nothing else global:
  - the **session** carries the abort signal of the current entry, and lets each part
    register how it empties itself (`useRoomCleared`). Leaving, a pause or a new entry
    clears the room without knowing what is in it;
  - the **refresh** asks for a full reread and holds the revision that drops a reread
    overtaken by a command.
- A part receives what it needs as arguments and returns what others may use. There is
  no context and no store: the page shows every dependency between parts in one place.
- **Kept together on purpose:**
  - `live/useRoomReads.ts` reads feed, likes, matches and presence at once and
    publishes them at once. A card, its heart and its match must never come from two
    different moments, so this file knows every part;
  - the entry sequence is one effect: each step gates the next one, and one abort
    signal covers all of them;
  - aborting the session, emptying the room and changing the screen stay one
    function (`stopRoom`, `restartEntry`).
- State that must survive a change of screen (the report form between the live and the
  hidden room, the unfolded match row) stays in the part's hook, called by the page, and
  not in the view that shows it.

**Why not** a React context or a store: it would hide the dependencies the split is
meant to show, and every part would depend on its shape. **Why not** one reread per
part: more requests on bar Wi-Fi, and the mixed states above. **Why no new library:**
hooks and one abort signal already do it.

**What it costs.** A change that crosses parts, such as a new field read with the room,
still touches `useRoomReads.ts` and its parts. New state in a part must be registered
with `useRoomCleared`, or it survives a departure; `tests/room/presence.spec.ts` checks
it for the menu, the bio and the notice, not for every state.

**CI selection.** Every file under `app/v/` keeps the same broad selection. The parts
load in one page, clear together and share browser storage with the chat, so nothing
proves that a defect in one of them stays away from the other journeys. The spec that
removes a guest from the console also opens the guest room, so it joined that selection.
