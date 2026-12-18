import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/app/BrandLogo";
import { InstagramCard } from "../../RoomCards";
import type { RoomStrings, Venue } from "../types";
import { EntryThreshold } from "../ui/EntryThreshold";
import { LiveDot } from "../ui/LiveDot";

export function ClosedNightScreen({ status, venue, s }: {
  status: "paused" | "cancelled" | "ended";
  venue: Venue | null;
  s: RoomStrings;
}) {
  if (status === "paused") {
    return (
      <VenueNightNotice
        venue={venue}
        title={s.pausedTitle}
        body={s.pausedBody}
      />
    );
  }

  return (
    <VenueNightNotice
      venue={venue}
      title={status === "cancelled" ? s.cancelledTitle : s.endedTitle}
      body={status === "cancelled" ? s.cancelledBody : s.endedBody}
      backHome={s.backHome}
    >
      {/* Every phone in the bar lands here at closing time: say where the
          next dates are announced, as the screen after leaving does (#617). */}
      {status === "ended" && <InstagramCard s={s} />}
    </VenueNightNotice>
  );
}

function VenueNightNotice({
  venue,
  title,
  body,
  backHome,
  children,
}: {
  venue: Venue | null;
  title: string;
  body: string;
  backHome?: string;
  children?: ReactNode;
}) {
  return (
    <EntryThreshold ember>
      <BrandLogo />
      <p className="night-kicker mt-14 inline-flex items-center gap-2.5">
        <LiveDot dormant />
        {venue?.city ? `${venue.name} · ${venue.city}` : venue?.name ?? ""}
      </p>
      <h1 className="font-display mt-4 text-3xl font-medium leading-tight text-cream">
        {title}
      </h1>
      <hr className="hairline mt-6 w-28" />
      <p
        className="night-muted mt-6 max-w-[18rem] leading-relaxed"
        aria-live="polite"
      >
        {body}
      </p>
      {backHome && (
        <Link
          href="/"
          className="night-button night-button-secondary mt-8 w-full max-w-xs px-5 py-4 text-center"
        >
          {backHome}
        </Link>
      )}
      {children && <div className="mt-8 w-full max-w-xs">{children}</div>}
    </EntryThreshold>
  );
}
