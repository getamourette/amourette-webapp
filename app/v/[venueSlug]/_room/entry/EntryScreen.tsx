import { BrandLogo } from "@/app/BrandLogo";
import type { RoomStatus, RoomStrings, Venue } from "../types";
import { EntryThreshold } from "../ui/EntryThreshold";
import { LiveDot } from "../ui/LiveDot";

export type EntryScreenStatus = Extract<RoomStatus, "loading" | "error" | "notfound" | "offHours" | "removed">;

// Everything before the room, and every way of not getting in. One component
// on purpose: its threshold stays mounted from one state to the next, so the
// curtain rises once and only the words change.
export function EntryScreen({ status, venue, doorwayOpen, onRetry, s }: {
  status: EntryScreenStatus;
  venue: Venue | null;
  // The arrival ceremony: first entry of this tab, every prerequisite met, and
  // a night the authoritative state confirmed `live`.
  doorwayOpen: boolean;
  onRetry: () => void;
  s: RoomStrings;
}) {
  if (status === "loading") {
    // Anything short of a confirmed entry stays the ambient night, never
    // room-entry copy: a re-entry (bouncing back from the profile editor, a
    // re-boot), a bootstrap whose prerequisites are still unresolved — a
    // first-ever scanner about to be sent to onboarding lives here (#135) —
    // and a night the authoritative state has not confirmed `live`.
    if (!doorwayOpen || !venue) {
      return (
        <main
          className="night-shell flex min-h-[100dvh] flex-col items-center justify-center px-8 py-12 text-cream"
          aria-busy="true"
        >
          <BrandLogo variant="vertical" tone="cream" className="entry-standby w-full max-w-[340px]" />
        </main>
      );
    }
    // Entering = a designed doorway (#103), not a spinner: the check-in RPC and
    // the room load run while this shows, so the threshold names the place
    // before it hands off to the feed. The live-dot beats red because the room
    // really is live. Held for a readable minimum (ARRIVAL_MIN_MS) from the
    // moment it paints, so a fast load still reads as a threshold.
    return (
      <EntryThreshold ember>
        <BrandLogo />
        <p className="night-kicker mt-14">{s.enterKicker}</p>
        <h1 className="font-display mt-3 text-[2.5rem] font-medium leading-[1.03] text-cream">
          {venue.name}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-kicker mt-5 inline-flex items-center gap-2.5">
          <LiveDot />
          {venue.city ? `${venue.city} · ${s.enterLiveTag}` : s.enterLiveTag}
        </p>
        <p className="night-muted mt-7 max-w-[17rem] leading-relaxed">
          {s.enterReassure}
        </p>
      </EntryThreshold>
    );
  }

  if (status === "error") {
    // A real technical failure (anonymous sign-in off, etc.) — neutral tone,
    // no live-dot, no ember: nothing here is live.
    return (
      <EntryThreshold>
        <BrandLogo />
        <hr className="hairline mt-16 w-28" />
        <h1 className="font-display mt-6 text-3xl font-medium leading-tight text-cream">
          {s.errorTitle}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[17rem] leading-relaxed">
          {s.loadError}
        </p>
        <button type="button" onClick={onRetry} className="night-button night-button-primary mt-8 px-6 py-3">
          {s.retry}
        </button>
      </EntryThreshold>
    );
  }

  if (status === "notfound") {
    // The slug matches no venue. Same threshold language, neutral tone, and a
    // nudge back to the real entry point (the QR at the door).
    return (
      <EntryThreshold>
        <BrandLogo />
        <hr className="hairline mt-16 w-28" />
        <h1 className="font-display mt-6 text-3xl font-medium leading-tight text-cream">
          {s.notFoundTitle}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[17rem] leading-relaxed">
          {s.venueNotFound}
        </p>
      </EntryThreshold>
    );
  }

  if (status === "offHours") {
    return (
      <EntryThreshold ember>
        <BrandLogo />
        <p className="night-kicker mt-14 inline-flex items-center gap-2.5">
          <LiveDot dormant />
          {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
        </p>
        <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
          {s.closedTitle}
        </h1>
        <hr className="hairline mt-6 w-28" />
        <p className="night-muted mt-6 max-w-[18rem] leading-relaxed">
          {s.closedBody}
        </p>
      </EntryThreshold>
    );
  }

  // Neutral on purpose: no reason, no way back in tonight (#517).
  return (
    <EntryThreshold>
      <BrandLogo />
      <p className="night-kicker mt-14">
        {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
      </p>
      <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
        {s.removedTitle}
      </h1>
      <hr className="hairline mt-6 w-28" />
      <p className="night-muted mt-6 max-w-[18rem] leading-relaxed">
        {s.removedBody}
      </p>
    </EntryThreshold>
  );
}
