import Link from "next/link";
import type { Locale } from "@/lib/strings";
import { publishedName } from "@/lib/text-moderation";
import type { RoomStrings } from "../types";
import { ProfilePhoto } from "../ui/ProfilePhoto";
import type { ActiveMatch } from "./match-reads";

// The conversations of tonight, spelled out while the guest is hidden.
export function MatchList({ matches, unreadByMatchId, locale, s }: {
  matches: ActiveMatch[];
  unreadByMatchId: Record<string, number>;
  locale: Locale;
  s: RoomStrings;
}) {
  return (
    <section className="w-full max-w-md text-left">
      <h2 className="night-kicker">{s.activeMatches}</h2>
      <p className="night-muted mt-2 text-sm">{s.conversationHint}</p>
      <div className="mt-4 grid gap-3">
        {matches.map((match) => (
          <div
            key={match.id}
            className="night-card-hot relative rounded-2xl p-3"
          >
            {(unreadByMatchId[match.id] ?? 0) > 0 && (
              <span className="absolute right-3 top-3 flex h-6 min-w-6 items-center justify-center rounded-full bg-blush px-2 text-xs font-semibold text-ink">
                {unreadByMatchId[match.id]}
              </span>
            )}
            <Link
              href={`/chat/${match.id}`}
              className="flex items-center gap-3"
              aria-label={s.openConversation(publishedName(match.other.first_name, locale))}
            >
              <ProfilePhoto profileId={match.other.id} src={match.other.photo_url}
                name={publishedName(match.other.first_name, locale)}
                className="night-photo-ring h-12 w-12 rounded-full object-cover"
              />
              <span>
                <span className="wordmark block text-lg font-semibold text-cream">
                  {publishedName(match.other.first_name, locale)}
                </span>
                <span className="block text-sm text-taupe">
                  {s.chat}
                </span>
              </span>
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}
