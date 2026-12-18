import { useState } from "react";
import { storageGet, storageRemove, storageSet } from "@/lib/safe-storage";

const ROOM_HINT_DISMISS_KEY = "amourette-room-hint-dismissed";
const LEGACY_ROOM_HINT_DISMISS_KEY = "paramour-room-hint-dismissed";

// Whether this browser still owes the guest the one-time primer.
export function useFirstEntryPrimer() {
  const [due, setDue] = useState(
    () =>
      typeof window !== "undefined" &&
      storageGet("localStorage", ROOM_HINT_DISMISS_KEY) !== "1" &&
      storageGet("localStorage", LEGACY_ROOM_HINT_DISMISS_KEY) !== "1"
  );
  function dismiss() {
    storageSet("localStorage", ROOM_HINT_DISMISS_KEY, "1");
    storageRemove("localStorage", LEGACY_ROOM_HINT_DISMISS_KEY);
    setDue(false);
  }
  return { due, dismiss };
}
