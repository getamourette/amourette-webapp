import { PreLaunchWaitingRoom } from "../../PreLaunchWaitingRoom";
import type { Locale } from "@/lib/strings";
import type { RoomStrings, Venue, VenueNightState } from "../types";

export function WaitingScreen({ venue, night, hasBio, polishPath, errorMessage, onLeave, locale, s }: {
  venue: Venue;
  night: VenueNightState;
  hasBio: boolean;
  polishPath: string;
  errorMessage: string;
  onLeave: () => void;
  locale: Locale;
  s: RoomStrings;
}) {
  const guaranteedLaunchTime = new Intl.DateTimeFormat(locale, {
    timeZone: venue.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(night.guaranteed_launch_at));
  return (
    <PreLaunchWaitingRoom
      venueName={venue.name}
      participantCount={night.participant_count}
      guaranteedLaunchAt={night.guaranteed_launch_at}
      guaranteedLaunchTime={guaranteedLaunchTime}
      hasBio={hasBio}
      polishPath={polishPath}
      errorMessage={errorMessage}
      onLeave={onLeave}
      s={s}
    />
  );
}
