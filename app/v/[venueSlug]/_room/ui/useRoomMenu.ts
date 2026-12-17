import { useCallback, useState } from "react";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";

export function useRoomMenu(session: RoomSession) {
  const [isOpen, setOpen] = useState(false);
  // The person the open ⋯ menu acts on: the card on screen when the menu was
  // opened, read from the real scroll position and frozen until it closes (#473).
  const [targetId, setTargetId] = useState<string | null>(null);

  function openOn(profileId: string | null) {
    setTargetId(profileId);
    setOpen(true);
  }

  const clear = useCallback(() => {
    setOpen(false);
    setTargetId(null);
  }, []);
  useRoomCleared(session, clear);

  return { isOpen, targetId, openOn, close: () => setOpen(false) };
}
