import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import type { PublicProfile, RoomStatus, Venue, VenueNightState } from "../types";

// Who is visiting, which venue, which night, under which presence, and on which
// screen. Written by the entry, the night watch and the room reread; everything
// else only reads it.
export function useVisit(session: RoomSession) {
  const [me, setMe] = useState<PublicProfile | null>(null);
  const [venue, setVenue] = useState<Venue | null>(null);
  const [night, setNight] = useState<VenueNightState | null>(null);
  const [presenceId, setPresenceId] = useState<string | null>(null);
  const [status, setStatusState] = useState<RoomStatus>("loading");
  const [roomCount, setRoomCountState] = useState<number | null>(null);
  // Empty-room framing. Once the room has held more than just us tonight,
  // "it's filling up" is no longer the honest line to show when it drains back
  // to nobody, so every count that lands is remembered.
  const [roomHadCrowd, setRoomHadCrowd] = useState(false);
  const setRoomCount = useCallback((count: number | null) => {
    setRoomCountState(count);
    if ((count ?? 0) > 1) setRoomHadCrowd(true);
  }, []);

  // Keep the latest "me"/status available to realtime callbacks without
  // resubscribing.
  const meRef = useRef<PublicProfile | null>(null);
  const statusRef = useRef<RoomStatus>("loading");
  const nightRef = useRef<VenueNightState | null>(null);
  const setStatus = useCallback((next: RoomStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);
  // A night just read: callbacks see it before the next render does.
  const showNight = useCallback((next: VenueNightState) => {
    nightRef.current = next;
    setNight(next);
    setRoomCount(next.participant_count);
  }, [setRoomCount]);
  // A new entry resolves the venue, the night and the guest from scratch.
  const forget = useCallback(() => {
    setVenue(null);
    setNight(null);
    setMe(null);
  }, []);
  useEffect(() => {
    meRef.current = me;
  }, [me]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    nightRef.current = night;
  }, [night]);

  const clear = useCallback(() => {
    setRoomCount(null);
    setPresenceId(null);
  }, [setRoomCount]);
  useRoomCleared(session, clear);

  return {
    me, setMe, meRef,
    venue, setVenue,
    night, showNight, nightRef,
    presenceId, setPresenceId,
    status, setStatus, statusRef,
    roomCount, setRoomCount, roomHadCrowd,
    forget,
  };
}
export type Visit = ReturnType<typeof useVisit>;
