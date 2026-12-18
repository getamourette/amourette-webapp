import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { releaseVenueChannel } from "@/lib/venue-channel";

export function removeVenueChannel(channel: RealtimeChannel) {
  void releaseVenueChannel(channel, () => supabase.removeChannel(channel));
}
