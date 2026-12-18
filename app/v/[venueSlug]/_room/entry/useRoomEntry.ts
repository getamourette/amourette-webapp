import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ensureAnonSession } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { resolveEntryCycle } from "@/lib/entry-cycle";
import { isUuid, isVenueSlug } from "@/lib/input-validation";
import { clearPhotoCache } from "@/lib/photo-cache";
import { backoffDelay } from "@/lib/retry-delay";
import { browserLocale, t } from "@/lib/strings";
import { supabase } from "@/lib/supabase";
import { preferredLocale } from "@/lib/useLocale";
import { createVenueIdentityGuard } from "@/lib/venue-session";
import { loadProfileById } from "../live/profile-read";
import type { RoomRefresh } from "../live/room-refresh";
import type { RoomSession } from "../live/room-session";
import type { OpenRoom } from "../live/useRoomReads";
import type { VenueNightState } from "../types";
import { hasEnteredThisSession, rememberedNight, rememberEntered, rememberNight } from "./entered-session";
import { closedNightScreen, NIGHT_COLUMNS } from "./night";
import type { Visit } from "./useVisit";

type EntryPresence = Pick<
  Database["public"]["Tables"]["presence"]["Row"],
  "id" | "left_at" | "is_visible"
>;

// The entry threshold is an arrival ceremony, not a loading spinner (#103):
// held for a readable minimum the FIRST time you enter a venue this session,
// and skipped entirely on re-entry (bouncing back from the profile editor, a
// re-boot) so it never flashes as an unreadable "stamp".
const ARRIVAL_MIN_MS = 2200;
// Room entry retries after a failure.
const entryRetryDelay = (failures: number) => backoffDelay(failures, 2_000, 30_000);

// Walking in: session, venue, night, profile, check-in, then the first read of
// the room. Also the two ways an entry ends, `stopRoom` and `restartEntry`:
// aborting the session, emptying the room and changing screen go together.
export function useRoomEntry(
  session: RoomSession,
  refresh: RoomRefresh,
  visit: Visit,
  { venueSlug, openRoom, onIdentityChange, onError }: {
    venueSlug: string;
    openRoom: OpenRoom;
    onIdentityChange: () => void;
    onError: (message: string) => void;
  },
) {
  const router = useRouter();
  const { status, setStatus, setVenue, showNight, setMe, setPresenceId, forget } = visit;
  const identityCurrent = useRef(true);
  const reentryRequested = useRef(false);
  // Bumped to re-run the bootstrap (the closed screen reopening the room).
  const [bootNonce, setBootNonce] = useState(0);
  // Whether the loading screen shows the full arrival doorway (first entry) or
  // stays a quiet ambient beat (re-entry). Seeded from the session marker so the
  // first paint is already right, then re-decided each bootstrap.
  const [showDoorway, setShowDoorway] = useState(
    () => !hasEnteredThisSession(venueSlug)
  );
  // The doorway is the ceremony of someone actually walking in, so it stays
  // shut until every prerequisite for entering is resolved and satisfied:
  // venue, open night, completed profile, adult confirmation, and an entry
  // cycle that is not checked out. Without this gate a first-ever scanner sees
  // "you're entering <venue>" flash before onboarding even opens (#135).
  const [entryEligible, setEntryEligible] = useState(false);

  const stopRoom = useCallback((next: "left" | "paused" | "ended" | "cancelled") => {
    session.stop();
    // Photos kept for tonight leave memory with the night (#640).
    if (next !== "paused") clearPhotoCache();
    // A pause still watches the night, but none of the old live work survives.
    if (next === "paused") session.restart();
    session.clear();
    onError("");
    setStatus(next);
  }, [session, onError, setStatus]);

  const restartEntry = useCallback(() => {
    if (!identityCurrent.current) return;
    session.stop();
    session.clear();
    setStatus("loading");
    setBootNonce((nonce) => nonce + 1);
  }, [session, setStatus]);

  // The next entry may check in again after a departure: the guest asked for
  // it, or the night they were in just reopened.
  const requestReentry = useCallback(() => { reentryRequested.current = true; }, []);

  // The bootstrap resolves whether this night is waiting or live and performs
  // the idempotent check-in. Reusing it prevents a waiting participant from
  // touching any live-room query during re-entry.
  const rejoin = () => {
    if (!visit.venue || !visit.me) return;
    requestReentry();
    setShowDoorway(false);
    restartEntry();
  };

  // A failed entry never ends on a dead screen (#486): it retries on its own
  // with a growing, jittered delay, at once when the network or the screen
  // comes back, and on the Retry button.
  const entryFailures = useRef(0);
  useEffect(() => {
    if (status !== "error") {
      if (status !== "loading") entryFailures.current = 0;
      return;
    }
    const delay = entryRetryDelay(entryFailures.current++);
    const timer = window.setTimeout(restartEntry, delay);
    const onVisible = () => { if (document.visibilityState === "visible") restartEntry(); };
    window.addEventListener("online", restartEntry);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", restartEntry);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [status, restartEntry]);

  // Bootstrap: session, profile, venue, check-in, then the live room state.
  useEffect(() => {
    if (!identityCurrent.current) return;
    const signal = session.restart();
    let observingIdentity = true;
    const observeIdentity = createVenueIdentityGuard(() => {
      // Stop commands, timers, subscriptions and pending reads synchronously,
      // before React replaces every piece of owner-specific room state.
      identityCurrent.current = false;
      session.stop();
      refresh.dispose();
      onIdentityChange();
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, authSession) => {
      if (observingIdentity) observeIdentity(authSession?.user.id ?? null);
    });
    (async () => {
      // Arrival vs re-entry: the doorway plays in full (and is held for a
      // readable minimum) only the first time this session; a re-entry stays a
      // quiet ambient beat.
      const isArrival = !hasEnteredThisSession(venueSlug);
      setShowDoorway(isArrival);
      // The readable minimum runs from the instant the threshold actually
      // paints, not from mount: it now waits on the entry prerequisites, so a
      // slow bootstrap would otherwise burn the whole floor before showing
      // anything and turn the ceremony back into a flash.
      let doorwayShownAt: number | null = null;
      const openDoorway = () => {
        doorwayShownAt = Date.now();
        setEntryEligible(true);
      };
      setStatus("loading");
      session.clear();
      try {
        const returnNight = new URLSearchParams(window.location.search).get("reviewNight");
        if (returnNight !== null && !isUuid(returnNight)) { setStatus("offHours"); return; }
        if (!isVenueSlug(venueSlug)) {
          setStatus("notfound");
          return;
        }
        const user = await ensureAnonSession();
        if (signal.aborted || !observeIdentity(user.id)) return;

        // Re-entry resolves the current venue, profile and access from scratch.
        // Slug changes additionally remount this keyed session.
        setStatus("loading");
        onError("");
        forget();
        setEntryEligible(false);

        // The participant's own profile reads need only the session: start
        // them beside the venue lookup instead of after it (#640). Awaited
        // below; an early exit must not leave an unhandled rejection.
        const ownReads = Promise.all([
          loadProfileById(user.id, signal),
          supabase.from("profile_private").select("adult_confirmed_at")
            .eq("id", user.id).abortSignal(signal).maybeSingle(),
        ]);
        ownReads.catch(() => undefined);

        // Participants cannot list venues: the slug in the URL is the only
        // way to resolve one (SEC-001).
        const { data: venueRow, error: venueError } = await supabase
          .rpc("venue_by_slug", { p_slug: venueSlug })
          .abortSignal(signal).maybeSingle();
        if (venueError) throw venueError;
        if (signal.aborted) return;
        if (!venueRow) {
          setStatus("notfound");
          return;
        }
        // The scan is recorded while the night is read, one round trip
        // instead of two. Both are awaited together below: as before, the scan
        // is settled before this entry goes anywhere (onboarding, a closed
        // night, check-in), so no scan is lost to a redirect and the night
        // report keeps scan before arrival (#640).
        const scan = supabase.rpc("record_venue_scan", {
          p_venue_id: venueRow.id,
        }).abortSignal(signal).then(({ error: scanError }) => {
          if (scanError) console.warn("Could not record venue scan", scanError);
        });

        setVenue(venueRow);

        // Resolve the participant lifecycle before asking anyone to create a
        // profile. A closed venue is a dead end; waiting/live are the only
        // states that should continue into onboarding and check-in.
        const [{ data: nightRows, error: nightStateError }] = await Promise.all([
          supabase.rpc("venue_night_state", { p_venue_id: venueRow.id }).abortSignal(signal),
          scan,
        ]);
        if (nightStateError) throw nightStateError;
        if (signal.aborted) return;
        const openNight = nightRows?.find(
          (night) => (night.status === "waiting" || night.status === "live") && (!returnNight || night.venue_night_id === returnNight)
        );

        // sessionStorage binds a refreshed tab to the exact night it entered.
        // That lets the safe projection restore a manual pause, cancellation,
        // or scheduled end after presence has been closed and the entry RPC no
        // longer returns a terminal night. Ordinary entry prefers a newly open
        // night; a correction return stays bound to its original attendance.
        const rememberedNightId = returnNight ?? rememberedNight(venueSlug);
        let earlierNight: VenueNightState | null = null;
        if (!openNight && rememberedNightId) {
          const { data, error } = await supabase
            .from("venue_night_public_state")
            .select(NIGHT_COLUMNS)
            .eq("venue_id", venueRow.id)
            .eq("venue_night_id", rememberedNightId)
            .abortSignal(signal).maybeSingle();
          if (error) throw error;
          earlierNight = data;
        }
        if (signal.aborted) return;

        const initialNight: VenueNightState | null = openNight
          ? { ...openNight, terminal_reason: null, updated_at: "" }
          : earlierNight;
        if (!initialNight) {
          setStatus("offHours");
          return;
        }
        showNight(initialNight);
        const initialClosure = closedNightScreen(initialNight);
        if (initialClosure) {
          setStatus(initialClosure);
          return;
        }

        const profilePath = `/profile?venue=${encodeURIComponent(venueSlug)}`;
        const [myProfile, { data: privateProfile, error: privateError }] = await ownReads;
        if (signal.aborted) return;
        if (!myProfile) {
          router.replace(profilePath);
          return;
        }

        if (privateError) throw privateError;
        if (!privateProfile?.adult_confirmed_at) {
          router.replace(profilePath);
          return;
        }

        setMe(myProfile);

        // Resolve this exact venue-night from durable presence history before
        // check-in. Returning to an old URL after leaving must stay checked out
        // until the participant explicitly asks to join again.
        const { data: presenceRows, error: presenceHistoryError } = await supabase
          .from("presence")
          .select("id, left_at, is_visible")
          .eq("profile_id", user.id)
          .eq("venue_night_id", initialNight.venue_night_id)
          .order("checked_in_at", { ascending: false }).abortSignal(signal);
        if (presenceHistoryError) throw presenceHistoryError;
        if (signal.aborted) return;
        const reentry = reentryRequested.current;
        reentryRequested.current = false;
        const entry = resolveEntryCycle(
          (presenceRows ?? []) as EntryPresence[],
          reentry
        );
        if (entry.kind === "checked-out" || returnNight && entry.kind === "check-in" && !reentry) {
          setStatus("left");
          return;
        }

        // Every prerequisite is now resolved and this participant really is
        // walking in: open the threshold so it covers check-in and the room
        // load instead of the profile lookup that may still bounce to
        // onboarding.
        openDoorway();

        let presenceRow: EntryPresence & { venue_night_id: string };
        if (entry.kind === "resume") {
          presenceRow = {
            ...entry.presence,
            venue_night_id: initialNight.venue_night_id,
          };
        } else {
          const { data, error: checkInError } = await supabase.rpc("check_in", {
            p_venue_id: venueRow.id,
          }).abortSignal(signal);
          if (checkInError) {
            if (checkInError.message?.includes("venue not open")) {
              if (!signal.aborted) setStatus("offHours");
              return;
            }
            // A founder removed this participant for tonight (#517).
            if (checkInError.message?.includes("ejected from venue")) {
              if (!signal.aborted) setStatus("removed");
              return;
            }
            throw checkInError;
          }
          if (!data) throw new Error("Check-in returned no presence");
          presenceRow = data;
        }
        if (signal.aborted) return;
        setPresenceId(presenceRow.id);
        const isVisible = presenceRow.is_visible;
        const nightId = presenceRow.venue_night_id;
        rememberNight(venueSlug, nightId);

        // check_in may itself be the threshold-crossing transaction. Read the
        // projection after it commits so the fourth arrival never flashes the
        // waiting room after the night has already launched.
        const { data: projectedNight, error: projectedNightError } = await supabase
          .from("venue_night_public_state")
          .select(NIGHT_COLUMNS)
          .eq("venue_night_id", nightId)
          .abortSignal(signal).maybeSingle();
        if (projectedNightError) throw projectedNightError;
        if (signal.aborted) return;
        const currentNight: VenueNightState = projectedNight ?? {
          ...initialNight,
          terminal_reason: null,
        };
        showNight(currentNight);
        const currentClosure = closedNightScreen(currentNight);
        if (currentClosure) {
          setStatus(currentClosure);
          return;
        }
        if (currentNight.status === "waiting") {
          rememberEntered(venueSlug);
          setStatus("waiting");
          return;
        }

        await openRoom({ venueId: venueRow.id, myId: user.id, night: currentNight, nightId, isVisible }, signal);
        if (signal.aborted) return;

        // Hold the arrival doorway for its readable minimum even if the room
        // loaded faster, so it reads as a deliberate threshold, never a flash.
        // Re-entries fall through instantly.
        if (isArrival && doorwayShownAt !== null) {
          const remaining = ARRIVAL_MIN_MS - (Date.now() - doorwayShownAt);
          if (remaining > 0) {
            await new Promise<void>((resolve) => {
              const finish = () => {
                clearTimeout(timer);
                signal.removeEventListener("abort", finish);
                resolve();
              };
              const timer = setTimeout(finish, remaining);
              signal.addEventListener("abort", finish, { once: true });
            });
          }
          if (signal.aborted) return;
        }
        rememberEntered(venueSlug);
        setShowDoorway(false);
        setStatus(isVisible ? "ready" : "invisible");
      } catch (e) {
        if (signal.aborted) return;
        console.error(e);
        setStatus("error");
        onError(t[preferredLocale(browserLocale())].room.loadError);
      }
    })();
    return () => {
      observingIdentity = false;
      subscription.unsubscribe();
      // Abort only this bootstrap, never a newer entry.
      if (session.signal === signal) session.stop();
    };
  }, [session, refresh, venueSlug, router, bootNonce, openRoom, onIdentityChange, onError,
      forget, setVenue, showNight, setMe, setPresenceId, setStatus]);

  return { showDoorway, entryEligible, stopRoom, restartEntry, requestReentry, rejoin };
}
export type RoomEntry = ReturnType<typeof useRoomEntry>;
