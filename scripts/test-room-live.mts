import assert from "node:assert/strict";
// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
import { createRoomRefresh } from "../app/v/[venueSlug]/_room/live/room-refresh.ts";
// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
import { createRoomSession } from "../app/v/[venueSlug]/_room/live/room-session.ts";

// The two handles every part of the room shares: when the room empties, and
// which reread may still publish.

// Emptying the room reaches every registered part, each exactly once, and a
// part that went away no longer hears it.
{
  const session = createRoomSession();
  const heard: string[] = [];
  const dropFeed = session.onClear(() => heard.push("feed"));
  session.onClear(() => heard.push("likes"));
  session.clear();
  assert.deepEqual(heard, ["feed", "likes"]);
  dropFeed();
  session.clear();
  assert.deepEqual(heard, ["feed", "likes", "likes"]);
  // A part that unregisters while the room empties does not skip another one.
  const other = createRoomSession();
  const order: string[] = [];
  const dropFirst = other.onClear(() => { order.push("first"); dropFirst(); });
  other.onClear(() => order.push("second"));
  other.clear();
  assert.deepEqual(order, ["first", "second"]);
}

// The signal is the one of the current entry: read it when the work starts.
{
  const session = createRoomSession();
  const first = session.restart();
  assert.equal(session.signal, first);
  const second = session.restart();
  assert.equal(first.aborted, true, "a new entry aborts the work of the last one");
  assert.equal(session.signal, second);
  assert.equal(second.aborted, false);
  session.stop();
  assert.equal(session.signal.aborted, true);
}

// Rereads go to the current reader only, and replacing it stops the old one.
{
  const refresh = createRoomRefresh();
  assert.equal(await refresh.resync(true), false, "no reader yet: nothing was reread");
  const reads: string[] = [];
  const disconnectOld = refresh.connect(async () => { reads.push("old"); return true; });
  assert.equal(await refresh.resync(true), true);
  const disconnectNew = refresh.connect(async () => { reads.push("new"); return true; });
  // React runs the old cleanup before or after the new effect: neither order
  // may leave the room without its reader.
  disconnectOld();
  assert.equal(await refresh.resync(true), true);
  assert.deepEqual(reads, ["old", "new"]);
  disconnectNew();
  assert.equal(await refresh.resync(true), false);
  assert.deepEqual(reads, ["old", "new"]);
}

// A command overtakes a reread already in flight: the revision it started with
// is no longer the current one.
{
  const refresh = createRoomRefresh();
  const started = refresh.invalidateReads();
  assert.equal(refresh.revision(), started);
  refresh.invalidateReads();
  assert.notEqual(refresh.revision(), started);
}

console.log("Room session and reread handles passed.");
