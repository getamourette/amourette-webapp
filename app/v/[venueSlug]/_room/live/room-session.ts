// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
import { createVenueSession } from "../../../../../lib/venue-session.ts";

export type RoomSession = {
  readonly signal: AbortSignal;
  stop: () => void;
  restart: () => AbortSignal;
  onClear: (listener: () => void) => () => void;
  clear: () => void;
};

// One guest's time in one room: the abort signal every read and command of the
// current entry carries, and the moment the room is emptied. Each part of the
// room (feed, likes, matches, safety, departure) registers how it empties
// itself, so leaving, a pause or a new entry never has to know their state.
export function createRoomSession(): RoomSession {
  const entry = createVenueSession();
  const listeners = new Set<() => void>();
  return {
    get signal() { return entry.signal; },
    stop: () => entry.stop(),
    restart: () => entry.restart(),
    onClear(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    clear() { for (const listener of [...listeners]) listener(); },
  };
}
