import type { Database } from "@/lib/database.types";
import type { t } from "@/lib/strings";

// The few shapes every part of the room shares. A type used by one part only
// lives with that part.

// Public-facing profile: only the columns other users are ever allowed to see.
export type PublicProfile = Pick<
  Database["public"]["Tables"]["profiles"]["Row"],
  "id" | "first_name" | "photo_url" | "bio"
>;

export type Venue = Pick<
  Database["public"]["Tables"]["venues"]["Row"],
  "id" | "name" | "city" | "timezone"
>;

export type VenueNightState = Pick<
  Database["public"]["Tables"]["venue_night_public_state"]["Row"],
  | "venue_night_id"
  | "status"
  | "participant_count"
  | "launch_threshold"
  | "guaranteed_launch_at"
  | "closes_at"
  | "terminal_reason"
  | "updated_at"
>;

export type RoomStatus =
  | "loading"
  | "ready"
  | "error"
  | "notfound"
  | "left"
  | "invisible"
  | "offHours"
  | "removed"
  | "waiting"
  | "paused"
  | "cancelled"
  | "ended";

export type RoomStrings = (typeof t)["en"]["room"];
