import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";

// Matches float as a collapsed pill; tapping expands to the full strip.
export function useMatchStack(session: RoomSession) {
  const [expanded, setExpanded] = useState(false);
  const stackRef = useRef<HTMLDivElement | null>(null);

  // Collapse on a press outside the match stack without placing a backdrop
  // over the room. The document listener observes the gesture but never
  // cancels it, so the same touch can continue into a vertical feed swipe.
  useEffect(() => {
    if (!expanded) return;
    function onPointerDown(event: PointerEvent) {
      if (
        stackRef.current &&
        event.target instanceof Node &&
        !stackRef.current.contains(event.target)
      ) {
        setExpanded(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [expanded]);

  const clear = useCallback(() => setExpanded(false), []);
  useRoomCleared(session, clear);

  return { expanded, expand: () => setExpanded(true), stackRef };
}
