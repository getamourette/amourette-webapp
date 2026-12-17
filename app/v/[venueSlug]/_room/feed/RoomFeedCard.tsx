import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Heart } from "lucide-react";
import { cardNameRem, nameFontSize } from "@/lib/name-size";
import type { Locale } from "@/lib/strings";
import { publishedName } from "@/lib/text-moderation";
import type { RoomStrings } from "../types";
import { ProfilePhoto } from "../ui/ProfilePhoto";
import type { Candidate } from "./candidates";

type GestureHeart = {
  x: number;
  y: number;
};

// A single card tap unfolds the bio, while two quick taps like the profile.
// Keep this short enough to feel responsive but long enough for a natural
// one-handed double tap in a busy room.
const DOUBLE_TAP_MS = 280;
// A finger that moved further than this was scrolling, not tapping the heart.
const HEART_TAP_SLOP_PX = 10;
// The click the browser synthesizes after a handled touch release is ignored.
const HEART_CLICK_ECHO_MS = 700;

// Room feed card — hero #1, "Sous les projecteurs" (docs/design.md). One
// full-viewport card per person: the photo IS the card, the person emerges
// from a warm key light on near-black, and a layered night treatment (grade →
// key → vignette → grain, in .room-* classes) keeps any photo legible and
// pulls every face into the same venue darkness. The room count lives once, in
// the on-photo header; the ♥ stays discreet until a button tap or double tap on
// the photo. Presentational: all data + state come through props.
export function RoomFeedCard({
  candidate,
  liked,
  likePending,
  likeDisabled,
  expanded,
  locale,
  s,
  onToggleBio,
  onLike,
  onToggleLike,
}: {
  candidate: Candidate;
  liked: boolean;
  likePending: boolean;
  likeDisabled: boolean;
  expanded: boolean;
  locale: Locale;
  s: RoomStrings;
  onToggleBio: () => void;
  onLike: () => void;
  onToggleLike: () => void;
}) {
  const c = candidate;
  const lastTapAtRef = useRef(0);
  const heartPressRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const heartReleasedAtRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gestureHeartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [gestureHeart, setGestureHeart] = useState<GestureHeart | null>(null);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (gestureHeartTimerRef.current) clearTimeout(gestureHeartTimerRef.current);
    };
  }, []);

  function handleCardTap(event: ReactMouseEvent<HTMLElement>) {
    const now = Date.now();
    const isDoubleTap = now - lastTapAtRef.current <= DOUBLE_TAP_MS;

    if (isDoubleTap) {
      lastTapAtRef.current = 0;
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      // Double-tap is additive only. A profile that is already liked stays
      // quiet: repeated feedback would imply that another action occurred.
      if (liked || likeDisabled) return;
      onLike();

      // Keep the acknowledgement discreet and consistent with the explicit
      // heart control: one small heart at the touch point for the state change.
      const bounds = event.currentTarget.getBoundingClientRect();
      setGestureHeart({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });
      if (gestureHeartTimerRef.current) clearTimeout(gestureHeartTimerRef.current);
      gestureHeartTimerRef.current = setTimeout(() => {
        setGestureHeart(null);
        gestureHeartTimerRef.current = null;
      }, 700);
      return;
    }

    lastTapAtRef.current = now;
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = setTimeout(() => {
      lastTapAtRef.current = 0;
      singleTapTimerRef.current = null;
      onToggleBio();
    }, DOUBLE_TAP_MS);
  }

  return (
    <section
      onClick={handleCardTap}
      className="relative h-full touch-manipulation snap-start snap-always overflow-hidden bg-bordeaux"
    >
      {/* Full-bleed cinematic photo: the photo IS the card. bg-bordeaux under
          it is the loading/empty ground — never a white flash. */}
      <ProfilePhoto profileId={c.id} src={c.photo_url}
        name={publishedName(c.first_name, locale)}
        className="absolute inset-0 h-full w-full object-cover"
        initialClassName="text-7xl"
      />
      {/* Layered night treatment: grade crushes highlights so even a bright
          selfie stays legible, key lifts the face out of shadow, then vignette
          + grain. All inert so taps fall through to the card. */}
      <div className="room-grade pointer-events-none absolute inset-0" />
      <div className="room-key pointer-events-none absolute inset-0" />
      <div className="room-vignette pointer-events-none absolute inset-0" />
      <div className="room-grain pointer-events-none absolute inset-0" />
      {/* Scrims guarantee text never sits on the raw photo. */}
      <div className="room-top-scrim pointer-events-none absolute inset-x-0 top-0 h-40" />
      <div className="room-identity-scrim pointer-events-none absolute inset-0" />
      {/* Reading the full bio deserves a calmer photo behind it. */}
      {expanded && (
        <div className="pointer-events-none absolute inset-0 bg-velvet/55 transition-opacity" />
      )}
      {gestureHeart && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-10"
          style={{
            left: gestureHeart.x,
            top: gestureHeart.y,
            transform: "translate(-50%, -50%)",
          }}
        >
          <Heart
            aria-hidden
            strokeWidth={0}
            className="gesture-heart h-[52px] w-[52px] fill-red text-red"
          />
        </div>
      )}
      {/* No on-photo header: brand, venue, live count and the single context
          menu (with this person's safety actions) all live in the persistent
          room chrome now, so the card is pure identity. */}
      {/* Centered identity block: arrival kicker, name, bio, one short champagne
          hairline, then the discreet heart pill. Rises softly on mount. */}
      <div className="room-card-enter @container absolute inset-x-6 bottom-11 text-center">
        {c.justArrived && (
          <p className="night-kicker mb-3 text-[10px]">{s.justArrived}</p>
        )}
        <h2
          data-testid="room-profile-name"
          className="wordmark mx-auto line-clamp-2 max-w-full overflow-hidden pb-[0.1em] [overflow-wrap:anywhere] leading-[1.02] text-cream"
          style={{
            fontSize: nameFontSize(publishedName(c.first_name, locale), cardNameRem(publishedName(c.first_name, locale))),
            textShadow: "0 1px 22px rgba(18,10,15,.7)",
          }}
        >
          {publishedName(c.first_name, locale)}
        </h2>
        {c.bio && (
          // Clamped to 2 lines by default so a long bio can never push the
          // heart off-screen; tap anywhere on the card to unfold.
          <p
            className={`mx-auto mt-3 max-w-[250px] wrap-anywhere font-body text-sm font-light leading-relaxed ${
              expanded
                ? "max-h-[45dvh] overflow-y-auto whitespace-pre-line text-cream"
                : "line-clamp-2 text-taupe"
            }`}
            style={{ textShadow: "0 1px 16px rgba(18,10,15,.6)" }}
          >
            {c.bio}
          </p>
        )}
        <hr className="hairline mx-auto my-5 w-16" />
        <button
          // A touch that lands while the feed is still settling stops the
          // scroll and never becomes a click. Act on the finger's release
          // instead, and let the click that may follow pass silently.
          onPointerDown={(event) => {
            heartPressRef.current = event.pointerType === "touch"
              ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
          }}
          onPointerCancel={() => { heartPressRef.current = null; }}
          onPointerUp={(event) => {
            const press = heartPressRef.current;
            heartPressRef.current = null;
            if (!press || press.id !== event.pointerId || likeDisabled) return;
            if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > HEART_TAP_SLOP_PX) return;
            heartReleasedAtRef.current = Date.now();
            onToggleLike();
          }}
          onClick={(event) => {
            event.stopPropagation();
            if (Date.now() - heartReleasedAtRef.current < HEART_CLICK_ECHO_MS) return;
            onToggleLike();
          }}
          disabled={likeDisabled}
          aria-busy={likePending}
          aria-label={liked ? s.removeLike(publishedName(c.first_name, locale)) : s.like}
          className={`heart-button px-8 py-[15px] text-xs ${
            liked ? "heart-liked" : "heart-idle"
          } ${
            likeDisabled ? "cursor-wait" : "cursor-pointer"
          }`}
        >
          <span aria-hidden className="text-base leading-none">
            {liked ? "♥" : "♡"}
          </span>
          {liked ? s.liked : s.like}
        </button>
      </div>
    </section>
  );
}
