import type { RefObject } from "react";
import Link from "next/link";
import { orderMatchesByAttention } from "@/lib/match-order";
import type { Locale } from "@/lib/strings";
import { publishedName } from "@/lib/text-moderation";
import type { RoomStrings } from "../types";
import { ProfilePhoto } from "../ui/ProfilePhoto";
import type { ActiveMatch } from "./match-reads";

// Matches: a single match shows the person directly (photo + name),
// tap opens the conversation — no expand step for one person (#173).
// Two or more collapse into a pill (overlapping avatars + count +
// unread) that expands to the full strip on tap; both float over the
// photo and never push it. Tap outside the strip to collapse.
export function MatchStack({ matches, unreadByMatchId, expanded, onExpand, stackRef, locale, s }: {
  matches: ActiveMatch[];
  unreadByMatchId: Record<string, number>;
  expanded: boolean;
  onExpand: () => void;
  stackRef: RefObject<HTMLDivElement | null>;
  locale: Locale;
  s: RoomStrings;
}) {
  const orderedMatches = orderMatchesByAttention(matches, unreadByMatchId);
  const totalUnread = matches.reduce(
    (sum, m) => sum + (unreadByMatchId[m.id] ?? 0),
    0
  );
  return (
    <div
      ref={stackRef}
      data-testid="match-stack"
      className="pointer-events-auto -mt-3 px-5"
    >
      {orderedMatches.length === 1 ? (
        <Link
          href={`/chat/${orderedMatches[0].id}`}
          aria-label={s.openConversation(publishedName(orderedMatches[0].other.first_name, locale))}
          className="night-card-hot inline-flex max-w-full items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 backdrop-blur"
        >
          <span className="relative shrink-0">
            <ProfilePhoto profileId={orderedMatches[0].other.id} src={orderedMatches[0].other.photo_url}
              name={publishedName(orderedMatches[0].other.first_name, locale)}
              className="night-photo-ring h-8 w-8 rounded-full object-cover"
            />
            {(unreadByMatchId[orderedMatches[0].id] ?? 0) > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blush px-1 text-[10px] font-semibold text-ink">
                {unreadByMatchId[orderedMatches[0].id]}
              </span>
            )}
          </span>
          <span className="max-w-[9rem] truncate text-sm font-medium text-cream">
            {publishedName(orderedMatches[0].other.first_name, locale)}
          </span>
        </Link>
      ) : expanded ? (
        <>
          <div data-testid="match-strip" className="flex items-center gap-2 overflow-x-auto pb-1">
            {orderedMatches.map((match) => (
              <div
                key={match.id}
                className="night-card-hot flex max-w-full shrink-0 items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 backdrop-blur"
              >
                <Link
                  href={`/chat/${match.id}`}
                  className="flex min-w-0 items-center gap-2 transition hover:opacity-80"
                  aria-label={s.openConversation(publishedName(match.other.first_name, locale))}
                >
                  <span className="relative shrink-0">
                    <ProfilePhoto profileId={match.other.id} src={match.other.photo_url}
                      name={publishedName(match.other.first_name, locale)}
                      className="night-photo-ring h-9 w-9 rounded-full object-cover"
                    />
                    {(unreadByMatchId[match.id] ?? 0) > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blush px-1 text-[10px] font-semibold text-ink">
                        {unreadByMatchId[match.id]}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 truncate text-sm font-medium text-cream">
                    {publishedName(match.other.first_name, locale)}
                  </span>
                </Link>
              </div>
            ))}
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={onExpand}
          aria-label={s.matchesCount(matches.length)}
          className="night-card-hot inline-flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 backdrop-blur"
        >
          <span className="flex items-center">
            {orderedMatches.slice(0, 3).map((match, i) => (
              <ProfilePhoto
                key={match.id}
                profileId={match.other.id}
                src={match.other.photo_url}
                name={publishedName(match.other.first_name, locale)}
                className={`night-photo-ring h-8 w-8 rounded-full object-cover ${i > 0 ? "-ml-3" : ""}`}
              />
            ))}
          </span>
          <span className="text-sm font-medium text-cream">
            {s.matchesCount(matches.length)}
          </span>
          {totalUnread > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-blush px-1.5 text-[11px] font-semibold text-ink">
              {totalUnread}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
