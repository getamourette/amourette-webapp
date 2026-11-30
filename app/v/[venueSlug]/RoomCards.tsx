"use client";

// The two action cards shared by the pre-launch waiting room (#125/#147) and
// the empty live room (#118/#152). Both screens are "you are here, nothing to
// swipe yet", so they offer the same two things and must not drift apart:
//
//   BioCard      — the only real "improve your odds" lever (there is no second
//                  photo), with copy that adapts to an empty bio.
//   Instagram    — where the next dates are announced (#617). The next-nights
//                  email is asked once, on the booking form, never tonight.
//
// They speak the v2 system (docs/design.md): velvet ground, cream on taupe,
// blush as the soft state, red reserved for events.

import Link from "next/link";
import { INSTAGRAM_URL, t } from "@/lib/strings";

type RoomStrings = (typeof t)["en"]["room"];

export function BioCard({
  hasBio,
  polishPath,
  s,
}: {
  hasBio: boolean;
  polishPath: string;
  s: RoomStrings;
}) {
  const copy = s.bio;
  return (
    <Link
      href={polishPath}
      className="night-card-hot flex items-start justify-between gap-4 p-5 text-left transition-transform active:scale-[0.99] motion-reduce:active:scale-100"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-body text-[15px] text-cream">
            {hasBio ? copy.fullTitle : copy.emptyTitle}
          </p>
          {/* Blush, never red: an incomplete profile is a soft state, not an
              error the participant did something wrong to deserve. */}
          {!hasBio && (
            <span className="rounded-full border border-blush/30 px-2 py-0.5 font-label text-[10px] uppercase tracking-[0.14em] text-blush">
              {copy.emptyBadge}
            </span>
          )}
        </div>
        <p className="mt-1 text-sm leading-snug text-taupe">
          {hasBio ? copy.fullBody : copy.emptyBody}
        </p>
      </div>
      <span aria-hidden className="mt-0.5 shrink-0 text-taupe">
        →
      </span>
    </Link>
  );
}

// #617: where the next dates are announced. It replaced the next-nights email
// card: the guest already gave an address when booking, so the night itself
// asks for nothing. A plain link, no form, opened outside the room.
export function InstagramCard({ s }: { s: RoomStrings }) {
  return (
    <a
      href={INSTAGRAM_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="night-card-hot flex items-start justify-between gap-4 p-5 text-left transition-transform active:scale-[0.99] motion-reduce:active:scale-100"
    >
      <div className="min-w-0">
        <p className="font-body text-[15px] text-cream">{s.instagramTitle}</p>
        <p className="mt-1 text-sm leading-snug text-taupe">{s.instagramBody}</p>
      </div>
      <span aria-hidden className="mt-0.5 shrink-0 text-taupe">
        ↗
      </span>
    </a>
  );
}
