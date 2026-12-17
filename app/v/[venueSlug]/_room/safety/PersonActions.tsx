import type { Locale } from "@/lib/strings";
import { publishedName } from "@/lib/text-moderation";
import type { PublicProfile, RoomStrings } from "../types";

// This person, safety (blush, never red): the menu entries about the card
// that was on screen when the menu opened.
export function PersonActions({ person, onReport, onBlock, locale, s }: {
  person: PublicProfile;
  onReport: (person: PublicProfile) => void;
  onBlock: (person: PublicProfile) => void;
  locale: Locale;
  s: RoomStrings;
}) {
  return (
    <>
      <p
        data-testid="room-menu-profile-name"
        className="min-w-0 whitespace-normal px-2 pt-1 font-label [overflow-wrap:anywhere] text-[10px] leading-snug uppercase tracking-[0.2em] text-taupe"
      >
        {publishedName(person.first_name, locale)}
      </p>
      <button
        type="button"
        onClick={() => onReport(person)}
        className="night-button night-button-danger px-4 py-3 text-xs"
      >
        {s.report}
      </button>
      <button
        type="button"
        onClick={() => onBlock(person)}
        className="night-button night-button-danger px-4 py-3 text-xs"
      >
        {s.block}
      </button>
      <hr className="hairline my-1" />
    </>
  );
}
