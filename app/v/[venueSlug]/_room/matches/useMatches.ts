import { useCallback, useEffect, useRef, useState } from "react";
import { acceptLiveMessage, nextUnread } from "@/lib/room-unread-poll";
import type { RoomSession } from "../live/room-session";
import { useRoomCleared } from "../live/useRoomSession";
import { getReadMarker, type ActiveMatch, type MatchMessages, type MatchRead, type RoomMessage } from "./match-reads";

// The guest's matches of the night and their unread counts. The room reread and
// the like receipt publish here; useUnreadMessages brings the messages in.
export function useMatches(session: RoomSession) {
  const [matches, setMatches] = useState<ActiveMatch[]>([]);
  const [matchedIds, setMatchedIds] = useState<Set<string>>(new Set());
  const [unreadByMatchId, setUnreadByMatchId] = useState<Record<string, number>>({});
  const matchIdsRef = useRef<Set<string>>(new Set());
  // Counts message events applied by Realtime; a timed reread that started
  // before one of them is older than the badge and is dropped.
  const liveMessageEvents = useRef(0);
  // Messages already included in the unread counts, so a Realtime event for a
  // message a reread already counted does not count it a second time.
  const countedMessageIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    matchIdsRef.current = new Set(matches.map((match) => match.id));
  }, [matches]);

  const showRead = useCallback((read: MatchRead) => {
    setMatches(read.matches);
    setMatchedIds(new Set(read.matches.map((m) => m.other.id)));
    setUnreadByMatchId(read.unread);
    countedMessageIds.current = new Set(read.messageIds);
  }, []);

  const add = useCallback((match: ActiveMatch) => {
    setMatches((prev) => prev.some((item) => item.id === match.id) ? prev : [...prev, match]);
    setMatchedIds((prev) => new Set(prev).add(match.other.id));
  }, []);

  const remove = useCallback((profileId: string) => {
    setMatchedIds((prev) => {
      const next = new Set(prev);
      next.delete(profileId);
      return next;
    });
    setMatches((prev) => prev.filter((match) => match.other.id !== profileId));
  }, []);

  // One message Realtime delivered, for a conversation that may not be mine.
  const receiveMessage = useCallback((message: RoomMessage, myId: string) => {
    if (!matchIdsRef.current.has(message.match_id)) return;
    liveMessageEvents.current++;
    setMatches((current) =>
      current.map((match) =>
        match.id === message.match_id &&
        (!match.latestMessageAt ||
          Date.parse(message.created_at) > Date.parse(match.latestMessageAt))
          ? { ...match, latestMessageAt: message.created_at }
          : match,
      ),
    );
    if (message.sender_id === myId) return;
    if (
      Date.parse(message.created_at) <=
      Date.parse(getReadMarker(message.match_id))
    ) {
      return;
    }
    if (!acceptLiveMessage(countedMessageIds.current, message.id)) return;

    setUnreadByMatchId((prev) => ({
      ...prev,
      [message.match_id]: (prev[message.match_id] ?? 0) + 1,
    }));
  }, []);

  // The timed reread of the messages alone; the matches themselves stay.
  const showMessages = useCallback(({ latestMessageByMatchId, unread, messageIds }: MatchMessages) => {
    countedMessageIds.current = new Set(messageIds);
    setUnreadByMatchId(current => nextUnread(current, unread));
    setMatches(current => {
      const next = current.map(match => {
        const latest = latestMessageByMatchId[match.id] ?? null;
        return latest && latest !== match.latestMessageAt ? { ...match, latestMessageAt: latest } : match;
      });
      return next.some((match, index) => match !== current[index]) ? next : current;
    });
  }, []);

  const clear = useCallback(() => {
    setMatchedIds(new Set());
    setMatches([]);
    matchIdsRef.current = new Set();
    countedMessageIds.current = new Set();
    setUnreadByMatchId({});
  }, []);
  useRoomCleared(session, clear);

  return {
    matches, matchedIds, unreadByMatchId,
    showRead, add, remove, receiveMessage, showMessages,
    matchIdsRef, liveMessageEvents,
  };
}
export type Matches = ReturnType<typeof useMatches>;
