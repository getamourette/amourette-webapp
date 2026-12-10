# Each guest sees the room feed in their own order for the night

Decided 2026-12-10, the day of the first night, at the founder's request. The
founder approves it by merging the pull request that carries this file.

**Supersedes** the first-read half of "New arrivals append at the bottom of the
feed (arrival-ascending order)" in the frozen archive `docs/decisions.md`. The
rest of that decision stays: arrivals are appended at the bottom and announced by
the "someone just arrived" cue, never by movement, and the card under the thumb
never changes because of a read (#650).

**Context.** The first read of the room feed was ordered by check-in time, oldest
first. The first people through the door were therefore at the top of everyone's
feed all night, and the last ones at the bottom of everyone's: the order rewarded
arriving early, which has nothing to do with who a guest wants to meet.

**Decision.**
- The first read is in the guest's own order: each profile's rank is a hash of the
  viewer's profile id, the night id and that profile's id (`feedOrder` in
  `lib/empty-room.ts`). It is the same for a guest all night and different between
  guests, so nobody is first for everyone.
- The order reads identifiers only, never likes, matches, blocks or any other
  private state, so a card's place reveals nothing about anyone's choices. A logic
  test fails if the ordering touches any other field.
- The order a guest's feed showed is remembered in browser storage, for that guest
  and night, as profile ids only. A reload, a return from a chat or a reopened
  phone therefore finds the same cards in the same places, and someone who arrived
  meanwhile is appended at the bottom. A pure hash could not do this: after a
  reload, arrivals seen at the bottom would move to their hash place.
- Later reads are unchanged: cards already shown keep their place, new arrivals
  are appended (several in one read follow the guest's order), the cue leads to the
  first new card. A guest who hides and comes back, or leaves and returns, is
  appended at the bottom of the others' feeds, as before: the place reflects only
  that they were away, which the feed already showed by removing their card.
- No server change: the same `room_candidates` read, sorted on the device.

**Why this shape.** A random shuffle at every page mount would move cards under the
thumb at every reload, breaking the stability promise of #650. A server-side order
would need a migration on the day of the night. The hash plus memory is the
smallest change that keeps every existing guarantee. When storage is refused
(Safari "Block All Cookies"), the feed falls back to the hash order, which stays
the same until someone arrives.
