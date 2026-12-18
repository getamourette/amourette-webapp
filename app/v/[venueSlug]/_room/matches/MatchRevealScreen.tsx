import Link from "next/link";
import { BrandLogo } from "@/app/BrandLogo";
import type { Locale } from "@/lib/strings";
import { publishedName } from "@/lib/text-moderation";
import type { PublicProfile, RoomStrings } from "../types";
import { ProfilePhoto } from "../ui/ProfilePhoto";
import type { ActiveMatch } from "./match-reads";

// Hero #2 — the match reveal. One of the only two full-red screens
// (docs/design.md): full red-deep radial ground, two overlapping
// portraits (the match in front behind a fine champagne ring, you
// receding behind), a low champagne spark where the faces meet. It
// rises like a curtain, never a jackpot.
export function MatchRevealScreen({ match, me, onOpen, onDismiss, locale, s }: {
  match: ActiveMatch;
  me: PublicProfile | null;
  onOpen: () => void;
  onDismiss: () => void;
  locale: Locale;
  s: RoomStrings;
}) {
  return (
    <div className="animate-curtain fixed inset-0 z-50 flex flex-col overflow-hidden bg-red-deep text-cream">
      <div className="reveal-ground pointer-events-none absolute inset-0" />
      <div className="room-grain pointer-events-none absolute inset-0" />

      {/* Scrolls when the text is very large, so both exits stay reachable. */}
      <div data-testid="match-reveal-content" className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 pt-10 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <BrandLogo className="mx-auto" />

        <div className="flex flex-1 flex-col items-center justify-center text-center">
          {/* Two overlapping portraits: back = you, front = the match. */}
          <div className="relative mb-9 h-32 w-[13.5rem]">
            <div
              aria-hidden
              className="reveal-spark reveal-spark-bloom pointer-events-none absolute -bottom-1.5 left-1/2 h-[9.5rem] w-[13.75rem] -translate-x-1/2 rounded-full"
            />
            {/* Back — you: recedes behind. */}
            <div className="reveal-face-back reveal-portrait-enter absolute left-0 top-0 h-32 w-32 overflow-hidden rounded-full bg-bordeaux">
              {me?.photo_url && (
                <ProfilePhoto profileId={me.id} src={me.photo_url}
                  name={publishedName(me.first_name, locale)}
                  className="h-full w-full rounded-full object-cover"
                  initialClassName="text-4xl"
                />
              )}
              <div
                aria-hidden
                className="reveal-face-key pointer-events-none absolute inset-0 rounded-full"
              />
              <div
                aria-hidden
                className="reveal-face-recede pointer-events-none absolute inset-0 rounded-full"
              />
            </div>
            {/* Front — the match: fine champagne ring, lifted forward. */}
            <div className="reveal-face-front reveal-portrait-enter absolute right-0 top-0 z-10 h-32 w-32 overflow-hidden rounded-full bg-bordeaux [animation-delay:80ms]">
              <ProfilePhoto profileId={match.other.id} src={match.other.photo_url}
                name={publishedName(match.other.first_name, locale)}
                className="h-full w-full rounded-full object-cover"
                initialClassName="text-4xl"
              />
              <div
                aria-hidden
                className="reveal-face-key pointer-events-none absolute inset-0 rounded-full"
              />
            </div>
          </div>

          <p className="night-kicker text-blush">{s.matchKicker}</p>
          <h2 className="wordmark mt-4 text-[min(2.75rem,12vw)] font-medium italic leading-none text-cream">
            {s.matchTitle}
          </h2>
          <hr className="hairline my-6 w-[60px]" />
          <p className="max-w-xs text-sm leading-relaxed text-blush">
            {s.matchBody}
          </p>
        </div>

        <div className="grid w-full max-w-xs shrink-0 gap-3 self-center">
          <Link
            href={`/chat/${match.id}`}
            onClick={onOpen}
            className="night-button w-full bg-cream px-5 py-4 text-center text-red-deep transition-transform active:scale-[0.97]"
          >
            {s.openChat}
          </Link>
          <button
            onClick={onDismiss}
            className="night-button w-full border border-cream/40 px-5 py-4 text-cream transition-transform active:scale-[0.97]"
          >
            {s.matchDismiss}
          </button>
        </div>
      </div>
    </div>
  );
}
