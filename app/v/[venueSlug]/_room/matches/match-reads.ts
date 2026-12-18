import { supabase } from "@/lib/supabase";
import type { Database } from "@/lib/database.types";
import {
  chatReadMarkerKey,
  countUnreadByMatch,
  legacyChatReadMarkerKey,
} from "@/lib/chat-read-state";
import { storageGet } from "@/lib/safe-storage";
import { loadProfileById } from "../live/profile-read";
import type { PublicProfile } from "../types";

type MatchRow = Pick<
  Database["public"]["Tables"]["matches"]["Row"],
  "id" | "profile_a" | "profile_b" | "expires_at" | "created_at"
>;

export type RoomMessage = Pick<
  Database["public"]["Tables"]["messages"]["Row"],
  "id" | "match_id" | "sender_id" | "created_at"
>;

export type ActiveMatch = {
  id: string;
  other: PublicProfile;
  createdAt: string;
  latestMessageAt: string | null;
};

export type MatchMessages = {
  latestMessageByMatchId: Record<string, string>;
  unread: Record<string, number>;
  messageIds: string[];
};

export type MatchRead = { matches: ActiveMatch[]; unread: Record<string, number>; messageIds: string[] };

export function getReadMarker(matchId: string) {
  if (typeof window === "undefined") return "1970-01-01T00:00:00.000Z";
  return (
    storageGet("localStorage", chatReadMarkerKey(matchId)) ??
    storageGet("localStorage", legacyChatReadMarkerKey(matchId)) ??
    "1970-01-01T00:00:00.000Z"
  );
}

function countUnreadMessages(messages: RoomMessage[], myId: string) {
  const markers = Object.fromEntries(
    [...new Set(messages.map((message) => message.match_id))].map((matchId) => [
      matchId,
      getReadMarker(matchId),
    ]),
  );
  return countUnreadByMatch(messages, myId, markers);
}

// Messages of the given matches: the latest message time and my unread counts.
export async function loadMatchMessages(matchIds: string[], myId: string, signal: AbortSignal): Promise<MatchMessages> {
  const { data: messageRows, error: messageError } =
    matchIds.length > 0
      ? await supabase
          .from("messages")
          .select("id, match_id, sender_id, created_at")
          .in("match_id", matchIds).abortSignal(signal)
      : { data: [], error: null };
  if (messageError && !signal.aborted) throw messageError;
  const messages = (messageRows ?? []) as RoomMessage[];
  const latestMessageByMatchId = messages.reduce<Record<string, string>>(
    (latest, message) => {
      if (
        !latest[message.match_id] ||
        Date.parse(message.created_at) > Date.parse(latest[message.match_id])
      ) {
        latest[message.match_id] = message.created_at;
      }
      return latest;
    },
    {},
  );
  return {
    latestMessageByMatchId,
    unread: countUnreadMessages(messages, myId),
    messageIds: messages.map((message) => message.id),
  };
}

// Active matches for this venue night plus their unread counts. Shared by
// the bootstrap and every resync (foreground return, realtime re-subscribe).
export async function loadMatches(venueId: string, myId: string, signal: AbortSignal): Promise<MatchRead> {
  const { data: matchRows, error: matchError } = await supabase
    .from("matches")
    .select("id, profile_a, profile_b, expires_at, created_at")
    .eq("venue_id", venueId)
    .gt("expires_at", new Date().toISOString())
    .abortSignal(signal);
  if (signal.aborted) return { matches: [], unread: {}, messageIds: [] };
  if (matchError) throw matchError;
  const activeMatches = (
    await Promise.all(
      ((matchRows ?? []) as MatchRow[]).map(async (m): Promise<ActiveMatch | null> => {
        const otherId = m.profile_a === myId ? m.profile_b : m.profile_a;
        const other = await loadProfileById(otherId, signal);
        return other
          ? { id: m.id, other, createdAt: m.created_at, latestMessageAt: null }
          : null;
      })
    )
  ).filter((m): m is ActiveMatch => m !== null);
  if (signal.aborted) return { matches: [], unread: {}, messageIds: [] };
  const { latestMessageByMatchId, unread, messageIds } = await loadMatchMessages(
    activeMatches.map((match) => match.id), myId, signal);
  return {
    matches: activeMatches.map((match) => ({
      ...match,
      latestMessageAt: latestMessageByMatchId[match.id] ?? null,
    })),
    unread,
    messageIds,
  };
}
