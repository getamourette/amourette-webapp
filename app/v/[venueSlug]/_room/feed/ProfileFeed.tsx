import type { RefObject } from "react";
import type { Locale } from "@/lib/strings";
import type { Likes } from "../likes/useLikes";
import type { RoomStrings } from "../types";
import type { Candidate } from "./candidates";
import { RoomFeedCard } from "./RoomFeedCard";

// One profile per viewport: recognition, not evaluation. Scrolling
// past someone stores and shows nothing — you can always come back.
export function ProfileFeed({ candidates, feedRef, onScroll, busy, likes, likeDisabled, expandedId, onToggleBio, locale, s }: {
  candidates: Candidate[];
  feedRef: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  busy: boolean;
  likes: Pick<Likes, "heartOf" | "toggleLike">;
  likeDisabled: boolean;
  expandedId: string | null;
  onToggleBio: (profileId: string) => void;
  locale: Locale;
  s: RoomStrings;
}) {
  return (
    <div
      ref={feedRef}
      data-testid="profile-feed"
      aria-busy={busy}
      onScroll={onScroll}
      className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain"
    >
      {candidates.map((c) => {
        const { liked, pending } = likes.heartOf(c.id);
        return (
          <RoomFeedCard
            locale={locale}
            key={c.id}
            candidate={c}
            liked={liked}
            likePending={pending}
            likeDisabled={likeDisabled}
            expanded={expandedId === c.id}
            s={s}
            onToggleBio={() => c.bio && onToggleBio(c.id)}
            onLike={() => !liked && likes.toggleLike(c)}
            onToggleLike={() => likes.toggleLike(c)}
          />
        );
      })}
    </div>
  );
}
