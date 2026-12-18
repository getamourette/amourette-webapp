import { Modal } from "@/components/ui/modal";
import type { RoomStrings } from "../types";

// First-entry primer: a one-time modal (localStorage-gated) that lands
// right after the arrival ceremony to spell out the discreet double
// opt-in before anyone taps. Shown only once there is a room to explain.
export function FirstEntryPrimer({ onDismiss, s }: { onDismiss: () => void; s: RoomStrings }) {
  return (
    <Modal
      onClose={onDismiss}
      showClose={false}
      labelledById="room-hint-title"
      overlayClassName="room-hint-overlay"
      panelClassName="room-hint-panel mt-0"
    >
      <h2
        id="room-hint-title"
        className="font-display text-2xl font-medium text-cream"
      >
        {s.firstTimeHintTitle}
      </h2>
      <p className="mt-2.5 text-sm leading-relaxed text-taupe">
        {s.firstTimeHintBody}
      </p>
      <button
        type="button"
        onClick={onDismiss}
        className="night-button mt-4 w-full bg-cream px-5 py-2.5 text-ink"
      >
        {s.firstTimeHintDismiss}
      </button>
    </Modal>
  );
}
