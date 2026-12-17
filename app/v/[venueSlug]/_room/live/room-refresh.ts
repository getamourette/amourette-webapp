// @ts-expect-error -- Node type-stripping tests resolve explicit extensions.
import { createParticipantRefresh, type RefreshOutcome } from "../../../../../lib/participant-refresh.ts";

export type RoomRead = (signal: AbortSignal, current: () => boolean) => Promise<RefreshOutcome>;

// The handle every part of the room uses to ask for a full reread, and the
// revision that tells a reread it was overtaken. A command that changes what
// the room shows (a like, a block, hiding) advances the revision, so a reread
// already in flight is dropped instead of putting the old state back.
export function createRoomRefresh() {
  let coordinator: ReturnType<typeof createParticipantRefresh> | null = null;
  let revision = 0;
  return {
    resync: (immediate = false): Promise<RefreshOutcome> =>
      coordinator?.request(immediate) ?? Promise.resolve(false),
    invalidateReads: () => ++revision,
    revision: () => revision,
    // Replaces the reader; the returned cleanup only removes its own.
    connect(read: RoomRead) {
      const next = createParticipantRefresh(read);
      coordinator = next;
      return () => {
        next.dispose();
        if (coordinator === next) coordinator = null;
      };
    },
    dispose: () => coordinator?.dispose(),
  };
}
export type RoomRefresh = ReturnType<typeof createRoomRefresh>;
