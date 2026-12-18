import { supabase } from "@/lib/supabase";
import type { PublicProfile } from "../types";

const PUBLIC_COLUMNS = "id, first_name, photo_url, bio";

export async function loadProfileById(id: string, signal: AbortSignal) {
  const { data, error } = await supabase
    .from("profiles")
    .select(PUBLIC_COLUMNS)
    .eq("id", id)
    .abortSignal(signal)
    .maybeSingle();
  if (error && !signal.aborted) throw error;
  return data as PublicProfile | null;
}
