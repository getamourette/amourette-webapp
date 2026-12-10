// Each guest's own feed order for the night (lib/empty-room.ts, feedOrder).
// Run by `npm run test:logic`.
import assert from "node:assert/strict";

// @ts-expect-error Node's direct TypeScript runner requires the file extension.
import { FEED_ORDER_MAX_IDS, feedOrder, feedOrderKey, feedSeed, parseFeedOrder, shuffledFeed } from "../lib/empty-room.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const viewerA = id(1);
const viewerB = id(2);
const night = id(900);
const otherNight = id(901);
// Server order: check-in time, oldest first.
const arrivals = [10, 11, 12, 13, 14, 15, 16, 17].map((n) => ({ id: id(n) }));
const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);

const seedA = feedSeed(viewerA, night);
const orderA = ids(feedOrder([], arrivals, seedA, []));

// Same guest, same night: the same order, whatever order the server sent.
assert.deepEqual(ids(feedOrder([], [...arrivals].reverse(), seedA, [])), orderA, "same guest and night give the same order");
assert.deepEqual([...orderA].sort(), ids(arrivals).sort(), "the order is a permutation of the feed");
assert.notDeepEqual(orderA, ids(arrivals), "the first read is not the check-in order");

// Two guests, or two nights, get different orders.
assert.notDeepEqual(ids(feedOrder([], arrivals, feedSeed(viewerB, night), [])), orderA, "two guests get different orders");
assert.notDeepEqual(ids(feedOrder([], arrivals, feedSeed(viewerA, otherNight), [])), orderA, "another night gives another order");

// Nobody is favoured by their check-in time: over many guests, the earliest
// arrival is first about as often as anyone else.
const room = arrivals.slice(0, 5);
const firsts = new Map<string, number>();
const guests = 5000;
for (let n = 0; n < guests; n += 1) {
  const first = feedOrder([], room, feedSeed(id(100000 + n), night), [])[0].id;
  firsts.set(first, (firsts.get(first) ?? 0) + 1);
}
for (const row of room) {
  const share = (firsts.get(row.id) ?? 0) / guests;
  assert.ok(share > 0.15 && share < 0.25, `each profile is first for about a fifth of guests (${row.id}: ${share})`);
}

// Arrivals in later reads are appended after the cards already shown.
const shown = feedOrder([], arrivals.slice(0, 5), seedA, []);
const fay = { id: id(30) };
const gus = { id: id(31) };
const later = ids(feedOrder(shown, [fay, ...arrivals.slice(0, 5), gus], seedA, []));
assert.deepEqual(later.slice(0, 5), ids(shown), "a later read keeps every card already shown in place");
assert.deepEqual([...later.slice(5)].sort(), [fay.id, gus.id].sort(), "new arrivals are appended at the bottom");
assert.deepEqual(later.slice(5), ids(shuffledFeed([fay, gus], seedA)), "several arrivals follow this guest's order");
const departed = ids(feedOrder(shown, arrivals.slice(1, 5), seedA, []));
assert.deepEqual(departed, ids(shown).filter((value) => value !== arrivals[0].id), "a departure keeps the others in place");

// A new page (reload, back from a chat, reopened phone) finds the remembered
// order, with whoever arrived meanwhile at the bottom; the in-page order wins
// over the memory once cards are shown.
const remembered = later;
const hal = { id: id(32) };
const reopened = ids(feedOrder([], [hal, ...arrivals.slice(0, 5), fay, gus], seedA, remembered));
assert.deepEqual(reopened, [...remembered, hal.id], "a new page keeps the remembered order and appends who arrived meanwhile");
assert.deepEqual(ids(feedOrder(shown, [...arrivals.slice(0, 5)], seedA, remembered.slice().reverse())), ids(shown), "cards already on the page win over the memory");
assert.deepEqual(ids(feedOrder([], arrivals, seedA, [id(99)])), orderA, "a remembered profile no longer in the room is skipped");

// The order reads profile ids only: a row whose any other field is touched throws.
const guarded = arrivals.map((row) => new Proxy({ id: row.id, liked: true, matched: false, blocked: false }, {
  get(target, key) {
    if (key !== "id") throw new Error(`feed order read ${String(key)}`);
    return target.id;
  },
}));
assert.deepEqual(ids(feedOrder([], guarded, seedA, [])), orderA, "the order depends on ids only");

// Remembered order in storage: profile ids only, anything else reads as none.
assert.equal(feedOrderKey(viewerA, night), `amourette-feed-order:${viewerA}:${night}`);
assert.deepEqual(parseFeedOrder(JSON.stringify(orderA)), orderA, "a stored order reads back");
assert.deepEqual(parseFeedOrder(null), [], "no stored order");
assert.deepEqual(parseFeedOrder("{"), [], "malformed JSON");
assert.deepEqual(parseFeedOrder(JSON.stringify({ ids: orderA })), [], "not an array");
assert.deepEqual(parseFeedOrder(JSON.stringify([...orderA, "bob"])), [], "a value that is not a profile id");
assert.deepEqual(parseFeedOrder(JSON.stringify([...orderA, 7])), [], "a value that is not a string");
assert.deepEqual(parseFeedOrder(JSON.stringify([...orderA, orderA[0]])), [], "a duplicated id, which would show a card twice");
assert.deepEqual(parseFeedOrder(JSON.stringify(Array.from({ length: FEED_ORDER_MAX_IDS + 1 }, (_, n) => id(n)))), [], "more ids than the bound");
assert.equal(parseFeedOrder(JSON.stringify(Array.from({ length: FEED_ORDER_MAX_IDS }, (_, n) => id(n)))).length, FEED_ORDER_MAX_IDS, "the bound itself is accepted");

process.stdout.write("Feed order regression passed.\n");
