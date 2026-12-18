import { useLayoutEffect, useState } from "react";
import { createRoomSession, type RoomSession } from "./room-session";

export function useRoomSession(): RoomSession {
  const [session] = useState(createRoomSession);
  useLayoutEffect(() => () => session.stop(), [session]);
  return session;
}

// `clear` must be stable. Registered in a layout effect: the first entry clears
// the room from an ordinary effect, when every part is already registered.
export function useRoomCleared(session: RoomSession, clear: () => void) {
  useLayoutEffect(() => session.onClear(clear), [session, clear]);
}
