import type { ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";

// The single, context-aware menu: the visible person's safety actions
// on top, then the room/self actions. Closes on ANY outside tap (the
// old bug was a backdrop stuck behind the sticky bar). Each part of the
// room brings its own entries as children.
export function RoomMenu({ isOpen, label, onToggle, onClose, children }: {
  isOpen: boolean;
  label: string;
  onToggle: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="pointer-events-auto relative">
      <button
        type="button"
        aria-label={label}
        aria-controls="room-overflow-menu"
        aria-expanded={isOpen}
        onClick={onToggle}
        className={`relative z-50 flex h-10 w-10 items-center justify-center rounded-full border text-cream backdrop-blur transition-[background-color,border-color,transform] duration-200 ease-out active:scale-[0.96] motion-reduce:transition-none ${
          isOpen
            ? "border-champagne/45 bg-velvet/90"
            : "border-champagne/25 bg-velvet/60"
        }`}
      >
        <MoreHorizontal
          aria-hidden
          strokeWidth={1.75}
          className={`h-5 w-5 transition-transform duration-200 ease-out motion-reduce:transition-none ${
            isOpen ? "rotate-90" : "rotate-0"
          }`}
        />
      </button>
      <div
        aria-hidden={!isOpen}
        className={`fixed inset-0 z-40 ${
          isOpen ? "pointer-events-auto" : "pointer-events-none"
        }`}
        onClick={onClose}
      />
      <div
        id="room-overflow-menu"
        inert={!isOpen}
        aria-hidden={!isOpen}
        className={`night-panel absolute right-0 z-50 mt-2 grid max-h-[calc(100dvh-7rem)] w-56 max-w-[calc(100vw-2rem)] origin-top-right overflow-y-auto overscroll-contain gap-2 p-2 transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none ${
          isOpen
            ? "visible translate-y-0 scale-100 opacity-100"
            : "invisible pointer-events-none -translate-y-1 scale-[0.96] opacity-0"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

export function MenuButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="night-button night-button-secondary px-4 py-3 text-xs"
    >
      {children}
    </button>
  );
}
