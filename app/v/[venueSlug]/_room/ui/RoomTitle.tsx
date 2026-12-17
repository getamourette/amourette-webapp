import { BrandLogo } from "@/app/BrandLogo";
import { endsAtVenueMidnight, nightEndTime } from "@/lib/night-end-time";
import type { Locale } from "@/lib/strings";
import type { RoomStrings, Venue, VenueNightState } from "../types";

// Brand, venue, the hour the night ends and the live count.
export function RoomTitle({ venue, night, roomCount, locale, s }: {
  venue: Venue | null;
  night: VenueNightState | null;
  roomCount: number | null;
  locale: Locale;
  s: RoomStrings;
}) {
  const nightEnd = nightEndTime(night?.closes_at, venue?.timezone, locale);
  return (
    <div className="min-w-0">
      <BrandLogo align="start" />
      {/* Venue on its own line so a long name truncates without ever eating
          the live count on the line below. */}
      {venue?.name && (
        <p
          className="mt-1 flex min-w-0 gap-1.5 font-label text-[10px] uppercase tracking-[0.24em] text-cream"
          style={{ textShadow: "0 1px 18px rgba(18,10,15,.95)" }}
        >
          <span data-testid="room-venue-name" className="truncate">{venue.name}</span>
          {nightEnd && <span data-testid="room-night-end" className="shrink-0 text-taupe">· {endsAtVenueMidnight(night?.closes_at, venue?.timezone) ? s.nightEndMidnight : s.nightEnd(nightEnd)}</span>}
        </p>
      )}
      {roomCount !== null && roomCount > 0 && (
        <div
          data-testid="room-live-count"
          className="mt-1 flex items-center gap-2"
          style={{ textShadow: "0 1px 18px rgba(18,10,15,.95)" }}
        >
          <span className="h-[5px] w-[5px] rounded-full bg-red shadow-[0_0_10px_rgba(204,20,54,.85)]" />
          <span className="font-label text-[10px] uppercase tracking-[0.24em] text-taupe">
            {s.liveStatus(roomCount)}
          </span>
        </div>
      )}
    </div>
  );
}
