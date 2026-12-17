import { useEffect } from "react";
import { participantGeneration } from "@/lib/participant-refresh";
import { pollIsCurrent } from "@/lib/room-unread-poll";
import { supabase } from "@/lib/supabase";
import { venueEffect } from "@/lib/venue-session";
import type { Visit } from "../entry/useVisit";
import { removeVenueChannel } from "../live/channel";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";
import { loadMatchMessages, type RoomMessage } from "./match-reads";
import type { Matches } from "./useMatches";

// Fallback reread of the unread badges, for when Realtime is silent.
const ROOM_UNREAD_POLL_MS = 20_000;

export function useUnreadMessages(
  session: RoomSession,
  refresh: RoomRefresh,
  { me, statusRef }: Pick<Visit, "me" | "statusRef">,
  { matches, matchIdsRef, liveMessageEvents, receiveMessage, showMessages }: Matches,
  active: boolean,
) {
  // Realtime: show a small unread badge when a new message lands in one of my
  // active conversations. This reduces uncertainty without adding read receipts.
  useEffect(() => {
    if (!me || matches.length === 0 || !active || session.signal.aborted) {
      return;
    }

    const scope = venueEffect(session.signal);
    const signal = scope.signal;
    let wasSubscribed = false;
    const channel = supabase
      .channel(`room-messages-${me.id}-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        (payload) => {
          if (signal.aborted) return;
          receiveMessage(payload.new as RoomMessage, me.id);
        }
      )
      .subscribe((subscribeState) => {
        if (signal.aborted || subscribeState !== "SUBSCRIBED") return;
        if (wasSubscribed) void refresh.resync(true);
        wasSubscribed = true;
      });

    signal.addEventListener("abort", () => removeVenueChannel(channel), { once: true });
    return scope.stop;
  }, [matches.length, me, active, session, refresh, receiveMessage]);

  // Realtime alone is not enough for the badges: on weak mobile data the socket
  // can fail to connect or stay half-open, and a guest in the room would never
  // learn their match wrote. Reread the unread counts of the matches already on
  // screen while visible, one request at a time. Matches themselves are not
  // touched here (the participant revision check and full rereads own them),
  // nor is the feed. A failed read stays silent; the next tick tries again.
  useEffect(() => {
    if (!me || matches.length === 0 || !active || session.signal.aborted) return;
    const scope = venueEffect(session.signal);
    const signal = scope.signal;
    let polling = false;
    const stamp = () => [refresh.revision(), liveMessageEvents.current, participantGeneration()];
    const poll = window.setInterval(() => {
      if (polling || signal.aborted || document.visibilityState !== "visible") return;
      if (statusRef.current !== "ready" && statusRef.current !== "invisible") return;
      const matchIds = [...matchIdsRef.current];
      if (matchIds.length === 0) return;
      polling = true;
      const started = stamp();
      loadMatchMessages(matchIds, me.id, signal).then((messages) => {
        if (signal.aborted || !pollIsCurrent({ stamp: started, matchIds }, { stamp: stamp(), matchIds: matchIdsRef.current })) return;
        showMessages(messages);
      }, () => {}).finally(() => { polling = false; });
    }, ROOM_UNREAD_POLL_MS);
    signal.addEventListener("abort", () => window.clearInterval(poll), { once: true });
    return scope.stop;
  }, [matches.length, me, active, session, refresh, statusRef, matchIdsRef, liveMessageEvents, showMessages]);
}
