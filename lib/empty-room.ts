// Empty live-room decisions (#118), kept out of the room component so they can
// be exercised without a browser (see scripts/test-empty-room-states.mts).
//
// Why a feed can be empty while the night is live: nobody has arrived yet,
// everyone present is outside your preferences, they are all already matches of
// yours, you blocked them (or they blocked you), or they are checked in
// invisible. The last three are indistinguishable from here on purpose — RLS
// strips those rows before the client ever sees them — and none of them may
// ever be named on screen, because naming one would tell someone they were
// passed over. What the participant can act on is identical in every case, so
// the only thing that varies is how honestly we frame the room itself.

export type EmptyRoomVariant = "alone" | "emptied" | "live";

// Note what this can and cannot know: `roomCount` is an instantaneous count and
// `roomHadCrowd` only remembers what happened since this page loaded. So `alone`
// means "nobody but you is here right now", never "you are the first one
// tonight" — people may have come and gone before the scan, and the copy must
// not claim a history we cannot see.
export function emptyRoomVariant({
  roomCount,
  roomHadCrowd,
}: {
  // People checked in right now (invisible ones included, us included), or null
  // when the aggregate could not be read.
  roomCount: number | null;
  // The room held more than just us at some point tonight.
  roomHadCrowd: boolean;
}): EmptyRoomVariant {
  // An unreadable count must not turn into a claim about the room: fall back to
  // the variant whose copy asserts nothing about who is here.
  if (roomCount === null) return "live";
  if (roomCount > 1) return "live";
  return roomHadCrowd ? "emptied" : "alone";
}

export type FeedTransition = "arrival" | "drained" | "none";

// How the feed changed between two renders. "arrival" cues the new profile
// without moving the feed under the thumb; "drained" lets the empty room
// acknowledge that what was on screen just went away, instead of appearing out
// of nowhere. The very first fill (no previous feed) is neither: that is the
// room loading, not something changing under the participant.
export function feedTransition(
  previousIds: readonly string[],
  nextIds: readonly string[]
): FeedTransition {
  if (previousIds.length === 0) return "none";
  if (nextIds.length === 0) return "drained";
  return nextIds.some((id) => !previousIds.includes(id)) ? "arrival" : "none";
}

// The order the feed shows after a re-read (Z3-I13, #493). Profiles already on
// screen keep their place; anyone new, including a guest who comes back
// visible with an early check-in time, is appended after them in the server's
// order. The card under the thumb therefore never changes because of a read.
// The fresh rows are kept, so updated photos and tags still land.
export function keepFeedOrder<T extends { id: string }>(
  previous: readonly { id: string }[],
  next: readonly T[]
): T[] {
  const fresh = new Map(next.map((row) => [row.id, row]));
  const known = previous.flatMap((row) => fresh.get(row.id) ?? []);
  const knownIds = new Set(known.map((row) => row.id));
  return [...known, ...next.filter((row) => !knownIds.has(row.id))];
}

// The profile the arrival cue leads to: the first one the previous feed did
// not show. Since arrivals are appended, it is the first new card below.
export function firstArrival(
  previousIds: readonly string[],
  nextIds: readonly string[]
): string | null {
  return nextIds.find((id) => !previousIds.includes(id)) ?? null;
}

// Each guest's own order for the night (#493 follow-up): nobody sits at the
// top of everyone's feed because they checked in early. The rank of a profile
// is a hash of the viewer, the night and that profile's id only, never of
// likes, matches, blocks or any other private state, so it reveals nothing.
// The same guest gets the same order all night; two guests get different ones.
function feedRank(seed: string, id: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${id}`) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // Final mix (murmur3 fmix32): ids differ only in a few characters, and
  // FNV-1a alone would keep similar ids in similar places.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export function feedSeed(viewerId: string, nightId: string): string {
  return `${viewerId}:${nightId}`;
}

export function shuffledFeed<T extends { id: string }>(rows: readonly T[], seed: string): T[] {
  return rows
    .map((row) => ({ row, rank: feedRank(seed, row.id) }))
    .sort((a, b) => a.rank - b.rank || (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0))
    .map(({ row }) => row);
}

// The feed after a read. Profiles already shown keep their place
// (keepFeedOrder) and anyone new is appended in this guest's order. On the
// first read of a page, `remembered` (the ids this guest's feed showed last,
// for this night) stands in for the cards already shown, so a reload, a return
// from a chat or a reopened phone finds the same cards in the same places, and
// someone who arrived meanwhile is appended at the bottom.
export function feedOrder<T extends { id: string }>(
  previous: readonly { id: string }[],
  next: readonly T[],
  seed: string,
  remembered: readonly string[]
): T[] {
  const shown = previous.length > 0 ? previous : remembered.map((id) => ({ id }));
  return keepFeedOrder(shown, shuffledFeed(next, seed));
}

// Browser storage for the remembered order: one key per guest and night,
// holding profile ids only. Anything malformed (not a list of distinct
// profile ids, or more than the bound) reads as no memory.
export const FEED_ORDER_KEY_PREFIX = "amourette-feed-order:";
export const FEED_ORDER_MAX_IDS = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function feedOrderKey(viewerId: string, nightId: string): string {
  return `${FEED_ORDER_KEY_PREFIX}${viewerId}:${nightId}`;
}

export function parseFeedOrder(raw: string | null): string[] {
  if (!raw || raw.length > FEED_ORDER_MAX_IDS * 40) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length > FEED_ORDER_MAX_IDS) return [];
    const valid = value.every((id) => typeof id === "string" && UUID.test(id)) && new Set(value).size === value.length;
    return valid ? (value as string[]) : [];
  } catch {
    return [];
  }
}
