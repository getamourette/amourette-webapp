// The room rereads its unread badges on a timer when Realtime is silent. The
// reread returns absolute counts while Realtime adds one per message, so a
// reread that started before a newer change (a Realtime message, a full room
// reread, a like, a participant change, a different set of matches) is older
// than what is on screen and must be dropped, never applied.
export type PollStamp = readonly number[];

export function pollIsCurrent(
  started: { stamp: PollStamp; matchIds: readonly string[] },
  now: { stamp: PollStamp; matchIds: ReadonlySet<string> },
) {
  return started.stamp.length === now.stamp.length &&
    started.stamp.every((value, index) => value === now.stamp[index]) &&
    started.matchIds.length === now.matchIds.size &&
    started.matchIds.every(id => now.matchIds.has(id));
}

export function nextUnread(current: Record<string, number>, polled: Record<string, number>) {
  const ids = new Set([...Object.keys(current), ...Object.keys(polled)]);
  return [...ids].every(id => (current[id] ?? 0) === (polled[id] ?? 0)) ? current : polled;
}

// A Realtime message raises the badge only if no read has counted it yet: a
// reread can include a message whose Realtime event arrives afterwards.
export function acceptLiveMessage(counted: Set<string>, id: string) {
  if (counted.has(id)) return false;
  counted.add(id);
  return true;
}
