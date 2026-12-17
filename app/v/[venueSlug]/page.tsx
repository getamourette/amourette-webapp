"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PhotoStatus } from "@/components/PhotoStatus";
import { ReportSomeone } from "@/components/ReportSomeone";
import { TextCorrectionStatus } from "@/components/TextCorrectionStatus";
import { LanguageSelector } from "@/app/LanguageSelector";
import { emptyRoomVariant } from "@/lib/empty-room";
import { matchingConsentStrings } from "@/lib/matching-consent-strings";
import { localeForCity, t } from "@/lib/strings";
import { publishedName } from "@/lib/text-moderation";
import { useBrowserLocale, useDocumentLanguage, usePreferredLocale } from "@/lib/useLocale";
import { venueResources } from "@/lib/venue-session";
import { EmptyLiveRoom } from "./EmptyLiveRoom";
import { DepartedScreen } from "./_room/departure/DepartedScreen";
import { FeedbackDialog } from "./_room/departure/FeedbackDialog";
import { LeaveDialog } from "./_room/departure/LeaveDialog";
import { useDeparture } from "./_room/departure/useDeparture";
import { ClosedNightScreen } from "./_room/entry/ClosedNightScreen";
import { EntryScreen } from "./_room/entry/EntryScreen";
import { HiddenScreen } from "./_room/entry/HiddenScreen";
import { OwnerHold } from "./_room/entry/OwnerHold";
import { useArrivalRecord } from "./_room/entry/useArrivalRecord";
import { useHeartbeat } from "./_room/entry/useHeartbeat";
import { useNightWatch } from "./_room/entry/useNightWatch";
import { useOwnerChecks } from "./_room/entry/useOwnerChecks";
import { useRoomEntry } from "./_room/entry/useRoomEntry";
import { useVisibility } from "./_room/entry/useVisibility";
import { useVisit } from "./_room/entry/useVisit";
import { WaitingScreen } from "./_room/entry/WaitingScreen";
import { FirstEntryPrimer } from "./_room/feed/FirstEntryPrimer";
import { ProfileFeed } from "./_room/feed/ProfileFeed";
import { useFeed } from "./_room/feed/useFeed";
import { useFeedScroll } from "./_room/feed/useFeedScroll";
import { useFirstEntryPrimer } from "./_room/feed/useFirstEntryPrimer";
import { usePresenceChanges } from "./_room/feed/usePresenceChanges";
import { useLikes } from "./_room/likes/useLikes";
import { createRoomRefresh } from "./_room/live/room-refresh";
import { useRoomReads } from "./_room/live/useRoomReads";
import { useRoomCleared, useRoomSession } from "./_room/live/useRoomSession";
import { MatchList } from "./_room/matches/MatchList";
import { MatchRevealScreen } from "./_room/matches/MatchRevealScreen";
import { MatchStack } from "./_room/matches/MatchStack";
import { useMatchInserts } from "./_room/matches/useMatchInserts";
import { useMatchReveal } from "./_room/matches/useMatchReveal";
import { useMatchStack } from "./_room/matches/useMatchStack";
import { useMatches } from "./_room/matches/useMatches";
import { useUnreadMessages } from "./_room/matches/useUnreadMessages";
import { BlockDialog } from "./_room/safety/BlockDialog";
import { PersonActions } from "./_room/safety/PersonActions";
import { ReportDialog } from "./_room/safety/ReportDialog";
import { useBlock } from "./_room/safety/useBlock";
import { useReport } from "./_room/safety/useReport";
import { MenuButton, RoomMenu } from "./_room/ui/RoomMenu";
import { RoomNotice } from "./_room/ui/RoomNotice";
import { RoomTitle } from "./_room/ui/RoomTitle";
import { useRoomMenu } from "./_room/ui/useRoomMenu";

export default function VenueRoom() {
  const params = useParams<{ venueSlug: string }>();
  const [identityGeneration, setIdentityGeneration] = useState(0);
  const resetIdentity = useCallback(() => setIdentityGeneration(generation => generation + 1), []);
  return <VenueRoomSession key={`${params.venueSlug}:${identityGeneration}`} venueSlug={params.venueSlug} onIdentityChange={resetIdentity} />;
}

// Composes the room. Each part under `_room/` owns its state, its effects and
// how it empties itself; this component only wires them together, picks the
// screen and lays out the live one. Something new about one part goes in that part.
function VenueRoomSession({ venueSlug, onIdentityChange }: { venueSlug: string; onIdentityChange: () => void }) {
  const session = useRoomSession();
  const [refresh] = useState(createRoomRefresh);
  useRoomCleared(session, refresh.invalidateReads);

  const visit = useVisit(session);
  const { me, venue, night, presenceId, status, roomCount, roomHadCrowd } = visit;
  const resources = venueResources(status);
  const checks = useOwnerChecks(me?.id ?? null);
  // The one line every part uses to say a command failed, in place of the last.
  const [errorMsg, setErrorMsg] = useState("");

  // Locale follows the venue's city once it is known; before that (loading,
  // hard errors) we fall back to the browser language (resolved after mount to
  // avoid an SSR hydration mismatch on the loading screen).
  const browserLoc = useBrowserLocale();
  const locale = usePreferredLocale(
    venue ? localeForCity(venue.city) : browserLoc
  );
  const s = t[locale].room;
  useDocumentLanguage(locale);

  const feed = useFeed(session, me?.id ?? null, status === "ready");
  const matches = useMatches(session);
  const { matches: currentMatches, matchedIds, unreadByMatchId } = matches;
  const visible = feed.candidates.filter((candidate) => !matchedIds.has(candidate.id));
  const { feedRef, handleFeedScroll, holdCardOnScreen, jumpToNewestArrival, arrivalCue, feedDrained } = useFeedScroll(session, visible);
  const primer = useFirstEntryPrimer();
  const reveal = useMatchReveal(session, {
    myId: me?.id, matches: currentMatches, onScreen: status === "ready", primerOpen: primer.due && visible.length > 0,
  });
  const { newMatch } = reveal;
  const { expanded: matchesExpanded, expand: expandMatches, stackRef } = useMatchStack(session);

  const likeBlocked = checks.consentUnverified || feed.validation === "error";
  const likes = useLikes(session, refresh, {
    me, venue, candidates: feed.candidates, matchedIds, s,
    allowed: {
      consent: Boolean(checks.consent.state?.active),
      photo: Boolean(checks.photo.state) && !checks.photoRefused,
    },
    blocked: likeBlocked,
    onMatch: (id, { id: otherId, first_name, bio, photo_url }) => {
      if (reveal.wasSeen(id)) return;
      const match = { id, other: { id: otherId, first_name, bio, photo_url }, createdAt: new Date().toISOString(), latestMessageAt: null };
      matches.add(match);
      reveal.show(match);
    },
  });

  const onScreen = useMemo(
    () => [...feed.candidates, ...currentMatches.map((match) => match.other)],
    [feed.candidates, currentMatches],
  );
  const report = useReport(session, { me, night, nightRef: visit.nightRef, onScreen, s, onError: setErrorMsg });
  const block = useBlock(session, refresh, {
    me, venue, report, s, onError: setErrorMsg,
    onBlocked: (profileId) => {
      feed.remove(profileId);
      likes.remove(profileId);
      matches.remove(profileId);
      reveal.remove(profileId);
    },
  });

  const { openRoom } = useRoomReads(session, refresh, visit, {
    feed, likes, matches, reveal, refreshReportTarget: report.refreshTarget, refreshBlockTarget: block.refreshTarget,
  }, resources.social);
  const entry = useRoomEntry(session, refresh, visit, { venueSlug, openRoom, onIdentityChange, onError: setErrorMsg });
  useArrivalRecord(session, visit, feed, {
    matchedIds, showDoorway: entry.showDoorway,
    consentVerified: checks.consent.verified && Boolean(checks.consent.state?.active),
  });
  useHeartbeat(session, refresh, presenceId, resources.heartbeat);
  useNightWatch(session, refresh, visit, entry, resources.lifecycle);
  usePresenceChanges(session, refresh, visit, resources.feed);
  useMatchInserts(session, refresh, venue, resources.social);
  useUnreadMessages(session, refresh, visit, matches, resources.social);
  const { goInvisible, becomeVisible } = useVisibility(session, refresh, visit, { emptyFeed: feed.empty, s, onError: setErrorMsg });
  const departure = useDeparture(session, visit, { stopRoom: entry.stopRoom, s, onError: setErrorMsg });
  const menu = useRoomMenu(session);
  // A menu entry closes the menu, then acts.
  const fromMenu = (action: () => void) => () => { menu.close(); action(); };
  const requestLeave = fromMenu(departure.request);
  const reportSomeone = fromMenu(report.openSomeone);

  // The "polish your profile" / "edit my profile" doors are for an already-
  // onboarded user, so they must open the editor (edit=1); without it, /profile
  // sees a complete profile and bounces straight back to the room.
  const polishPath = `/profile?edit=1&venue=${encodeURIComponent(venueSlug)}`;

  const departureDialogs = (
    <>
      {departure.confirming && venue && (
        <LeaveDialog
          venue={venue}
          pending={departure.pending}
          offerFeedback={departure.feedback.offered}
          errorMessage={errorMsg}
          onStay={departure.stay}
          onFeedback={() => departure.openFeedback(true)}
          onLeave={departure.leave}
          s={s}
        />
      )}
      {departure.feedback.isOpen && <FeedbackDialog feedback={departure.feedback} onClose={departure.closeFeedback} s={s} />}
    </>
  );
  const reportDialogs = (
    <>
      {report.target && (
        <ReportDialog
          target={report.target}
          report={report}
          errorMessage={errorMsg}
          onBlock={() => report.target && block.block(report.target, report.reason, report.note)}
          locale={locale}
          s={s}
        />
      )}
      {report.someone && (
        <ReportSomeone
          people={report.someone}
          nameOf={(person) => publishedName(person.first_name, locale)}
          onPick={report.pickSomeone}
          onClose={report.closeSomeone}
          s={s}
        />
      )}
    </>
  );

  if (status === "waiting" && venue && night) {
    return (
      <>
        <WaitingScreen venue={venue} night={night} hasBio={Boolean(me?.bio)} polishPath={polishPath}
          errorMessage={errorMsg} onLeave={requestLeave} locale={locale} s={s} />
        {departureDialogs}
      </>
    );
  }

  if (status === "paused" || status === "cancelled" || status === "ended") {
    return <ClosedNightScreen status={status} venue={venue} s={s} />;
  }

  if (status === "left") {
    return (
      <DepartedScreen venue={venue} justLeft={departure.justLeft} feedback={departure.departedFeedback}
        onRejoin={entry.rejoin} s={s} />
    );
  }

  if (status === "invisible") {
    return (
      <>
        <HiddenScreen venue={venue} checks={checks} polishPath={polishPath} errorMessage={errorMsg}
          onShow={becomeVisible} onLeave={requestLeave} onReportSomeone={reportSomeone} locale={locale} s={s}>
          {currentMatches.length > 0 && (
            <MatchList matches={currentMatches} unreadByMatchId={unreadByMatchId} locale={locale} s={s} />
          )}
        </HiddenScreen>
        {departureDialogs}
        {reportDialogs}
      </>
    );
  }

  if (status !== "ready" && status !== "waiting") {
    return (
      <EntryScreen status={status} venue={venue}
        doorwayOpen={entry.showDoorway && entry.entryEligible && night?.status === "live"}
        onRetry={entry.restartEntry} s={s} />
    );
  }

  const showEmptyRoom = visible.length === 0;
  // The person the open ⋯ menu acts on, never a fallback: if they left the feed
  // while the menu was open, their safety actions disappear rather than move to
  // someone else.
  const menuPerson = checks.profileHeld ? null : visible.find((candidate) => candidate.id === menu.targetId) ?? null;
  const notice = errorMsg || likes.notice;

  return (
    <main className="night-shell flex h-dvh min-h-0 flex-col text-cream">
      {!checks.nameRestricted && !checks.review.error && <div className="night-content shrink-0 px-5"><TextCorrectionStatus rows={checks.corrections.rows} locale={locale} href={polishPath} /></div>}
      {/* Phone-width column, centered on desktop (the room is a phone in a bar,
          never a grid). The chrome (brand, venue, live count, the single context
          menu, matches) floats over the full-bleed feed as overlays, so the
          photo is always full-screen and the matches pill never shrinks it. */}
      <div className="night-content relative mx-auto min-h-0 w-full max-w-md flex-1 sm:border-x sm:border-champagne/10">
        {/* Floating header: brand + venue + live count (left), one context menu
            (right). pointer-events-none so a swipe over the text still scrolls
            the feed; only the menu re-enables pointer events. The header and
            the matches below it share one column, so the matches always start
            under the live count however tall the header grows. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
          <div className="relative z-10 flex items-start justify-between gap-3 p-5">
            <RoomTitle venue={venue} night={night} roomCount={roomCount} locale={locale} s={s} />
            <div className="flex shrink-0 flex-col items-end gap-2">
              <RoomMenu isOpen={menu.isOpen} label={s.roomActions} onClose={menu.close}
                onToggle={() => menu.isOpen ? menu.close() : menu.openOn(holdCardOnScreen())}>
                {menuPerson && (
                  <PersonActions person={menuPerson} locale={locale} s={s}
                    onReport={(person) => { menu.close(); report.open(person); }}
                    onBlock={(person) => { menu.close(); block.open(person); }} />
                )}
                {/* Never depends on the feed or a match (#482). */}
                <MenuButton onClick={reportSomeone}>{s.reportSomeone}</MenuButton>
                {/* You and the room. */}
                {me && (
                  <Link href={polishPath} onClick={menu.close}
                    className="night-button night-button-secondary px-4 py-3 text-center text-xs">
                    {s.editProfile}
                  </Link>
                )}
                <LanguageSelector className="justify-center" />
                {departure.feedback.offered && (
                  <MenuButton onClick={fromMenu(() => departure.openFeedback(false))}>{s.giveFeedback}</MenuButton>
                )}
                <MenuButton onClick={fromMenu(goInvisible)}>{s.goInvisible}</MenuButton>
                <button type="button" onClick={requestLeave}
                  className="mt-1 min-h-11 border-t border-champagne/20 px-4 py-3 text-left text-xs text-taupe transition-colors hover:text-cream">
                  {s.leave}
                </button>
              </RoomMenu>
            </div>
          </div>

          {currentMatches.length > 0 && (
            <MatchStack matches={currentMatches} unreadByMatchId={unreadByMatchId} expanded={matchesExpanded}
              onExpand={expandMatches} stackRef={stackRef} locale={locale} s={s} />
          )}
          {/* Someone new appended below: a cue, never a shift under the thumb.
              It sits in the header column, so it always starts under the live
              count and the match row however tall they grow. */}
          {arrivalCue && !primer.due && !showEmptyRoom && (
            <div className={`flex justify-center px-5 ${currentMatches.length > 0 ? "mt-2" : "-mt-2"}`}>
              <button type="button" onClick={jumpToNewestArrival}
                className="night-pill pointer-events-auto max-w-full rounded-full bg-velvet/70 px-3 py-1.5 backdrop-blur">
                {s.newArrivalCue}
              </button>
            </div>
          )}
        </div>

        {!checks.review.review && !checks.nameRestricted && !checks.photoRefused && checks.photo.state?.last_action !== "submitted" && <PhotoStatus sheet consolidated={checks.review.error} state={checks.photo.state} locale={locale} href={polishPath} />}

        {notice && !report.target && <RoomNotice message={notice} testId={errorMsg ? undefined : "like-notice"} />}

        {checks.consent.state?.active && likeBlocked && (
          <div className="absolute inset-x-0 top-40 z-20 mx-auto max-w-sm rounded-2xl bg-velvet p-4 text-center">
            <p role="status">{checks.consentUnverified ? matchingConsentStrings[locale].error : s.likeRefreshFailed}</p>
            <button className="night-button mt-3 px-4 py-3" onClick={() => { void checks.consent.refresh(); void refresh.resync(); }}>{matchingConsentStrings[locale].retry}</button>
          </div>
        )}

        {checks.held ? (
          <OwnerHold checks={checks} polishPath={polishPath} locale={locale} />
        ) : showEmptyRoom ? (
          /* An empty feed is a moment in the night, not a dead end (#118): an
             honest reframe of what is happening, the bio lever, and where
             the next dates are announced. The feed takes over on its own as soon as
             someone eligible shows up. */
          <EmptyLiveRoom
            variant={emptyRoomVariant({ roomCount, roomHadCrowd })}
            hasBio={Boolean(me?.bio)}
            polishPath={polishPath}
            /* A match reveal is acknowledgement enough on its own. */
            notice={feedDrained && !newMatch ? s.empty.feedDrained : null}
            onLeave={requestLeave}
            withMatches={currentMatches.length > 0}
            s={s}
          />
        ) : (
          <ProfileFeed candidates={visible} feedRef={feedRef} onScroll={handleFeedScroll}
            busy={!checks.consent.verified || feed.validation !== "verified"}
            likes={likes} likeDisabled={likeBlocked}
            expandedId={feed.expandedId} onToggleBio={feed.toggleBio} locale={locale} s={s} />
        )}
      </div>

      {primer.due && !showEmptyRoom && <FirstEntryPrimer onDismiss={primer.dismiss} s={s} />}
      {newMatch && (
        <MatchRevealScreen match={newMatch} me={me} onOpen={() => reveal.markSeen(newMatch)}
          onDismiss={() => reveal.dismiss(newMatch)} locale={locale} s={s} />
      )}
      {reportDialogs}
      {block.target && (
        <BlockDialog target={block.target} block={block} sending={report.sending} errorMessage={errorMsg} locale={locale} s={s} />
      )}
      {departureDialogs}
    </main>
  );
}
