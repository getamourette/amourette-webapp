import assert from "node:assert/strict";
// @ts-expect-error -- executed by node --experimental-strip-types, not bundled.
import { acceptLiveMessage, nextUnread, pollIsCurrent } from "../lib/room-unread-poll.ts";

// Sequence from review: the timed reread reads 0 unread, then a Realtime message
// raises the badge to 1, then the reread's answer lands. It must be dropped.
let liveMessageEvents = 0;
const roomRevision = 4, participant = 2;
const stamp = () => [roomRevision, liveMessageEvents, participant];
const ids = ["m1"];
const started = { stamp: stamp(), matchIds: ids };
let badge: Record<string, number> = {};
liveMessageEvents++; badge = { ...badge, m1: (badge.m1 ?? 0) + 1 };
const polledZero: Record<string, number> = {};
if (pollIsCurrent(started, { stamp: stamp(), matchIds: new Set(ids) })) badge = nextUnread(badge, polledZero);
assert.deepEqual(badge, { m1: 1 }, "a reread older than a Realtime message never lowers the badge");

// A full reread or a like in between (room revision) also wins over the reread.
assert.equal(pollIsCurrent({ stamp: [1, 0, 0], matchIds: ids }, { stamp: [2, 0, 0], matchIds: new Set(ids) }), false);
// A participant change (block, removal) in between wins too.
assert.equal(pollIsCurrent({ stamp: [1, 0, 0], matchIds: ids }, { stamp: [1, 0, 1], matchIds: new Set(ids) }), false);
// A match added or removed meanwhile: the reread covered another set of matches.
assert.equal(pollIsCurrent({ stamp: [1, 0, 0], matchIds: ids }, { stamp: [1, 0, 0], matchIds: new Set(["m1", "m2"]) }), false);
assert.equal(pollIsCurrent({ stamp: [1, 0, 0], matchIds: ["m1", "m2"] }, { stamp: [1, 0, 0], matchIds: new Set(["m1"]) }), false);

// Nothing changed meanwhile: the reread is authoritative, in both directions.
const quiet = { stamp: [1, 0, 0], matchIds: ids };
assert.equal(pollIsCurrent(quiet, { stamp: [1, 0, 0], matchIds: new Set(ids) }), true);
assert.deepEqual(nextUnread({}, { m1: 2 }), { m1: 2 }, "a missed message appears");
assert.deepEqual(nextUnread({ m1: 1 }, {}), {}, "a conversation read elsewhere clears its badge");
const same = { m1: 1 };
assert.equal(nextUnread(same, { m1: 1 }), same, "an unchanged reread keeps the same object (no re-render)");
// Reverse order, from review: the reread already counted message "a", then its
// Realtime event arrives. It must not count "a" a second time.
let counted = new Set(["a"]);
let shown: Record<string, number> = { m1: 1 };
if (acceptLiveMessage(counted, "a")) shown = { m1: shown.m1 + 1 };
assert.deepEqual(shown, { m1: 1 }, "a message counted by the reread is not counted again by Realtime");
// A new message still raises the badge, exactly once even if delivered twice.
if (acceptLiveMessage(counted, "b")) shown = { m1: shown.m1 + 1 };
if (acceptLiveMessage(counted, "b")) shown = { m1: shown.m1 + 1 };
assert.deepEqual(shown, { m1: 2 });
counted = new Set();
assert.equal(acceptLiveMessage(counted, "c"), true, "nothing counted yet: the event counts");
console.log("room unread poll: ok");
