// The minute a night's matches and messages are deleted, in the venue's time
// zone on a 24-hour clock ("02:00"), shown in the room header and the chat
// opener (#483). Returns null for a missing or unparseable instant or zone so
// the caller shows nothing rather than a wrong time.
export function nightEndTime(closesAt: string | null | undefined, timeZone: string | null | undefined, locale: string): string | null {
  if (!closesAt || !timeZone) return null;
  const at = new Date(closesAt);
  if (Number.isNaN(at.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  } catch {
    return null;
  }
}

// True when that minute is exactly 00:00 on the venue's wall clock, whatever
// zone the phone is in. Guests then read "midnight" instead of "00:00"
// (docs/decisions/2026-12-10-midnight-is-written-in-words.md). Any other minute,
// 00:30 included, keeps its digits.
export function endsAtVenueMidnight(closesAt: string | null | undefined, timeZone: string | null | undefined): boolean {
  return nightEndTime(closesAt, timeZone, "en-GB") === "00:00";
}
