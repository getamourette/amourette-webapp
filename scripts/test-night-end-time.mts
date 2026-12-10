// Night end time shown in the room header and the chat opener (#483, Z6-I2).
import assert from "node:assert/strict";
// @ts-expect-error Node's direct TypeScript runner requires the file extension.
import { endsAtVenueMidnight, nightEndTime } from "../lib/night-end-time.ts";
// @ts-expect-error Node's direct TypeScript runner requires the file extension.
import { t } from "../lib/strings.ts";

// 01:00 UTC on a winter night is 02:00 in Paris and 20:00 in New York.
assert.equal(nightEndTime("2026-12-05T01:00:00Z", "Europe/Paris", "fr"), "02:00");
assert.equal(nightEndTime("2026-12-05T01:00:00Z", "Europe/Paris", "en"), "02:00");
assert.equal(nightEndTime("2026-12-05T01:00:00Z", "America/New_York", "en"), "20:00");
// Midnight is 00:00, never 24:00 or 12:00 AM.
assert.equal(nightEndTime("2026-12-04T23:00:00Z", "Europe/Paris", "es"), "00:00");
// Missing or broken input shows nothing instead of a wrong time.
assert.equal(nightEndTime(null, "Europe/Paris", "fr"), null);
assert.equal(nightEndTime("2026-12-05T01:00:00Z", null, "fr"), null);
assert.equal(nightEndTime("not a date", "Europe/Paris", "fr"), null);
assert.equal(nightEndTime("2026-12-05T01:00:00Z", "Mars/Olympus", "fr"), null);

// A night that ends at 00:00 on the venue's wall clock is "midnight" in words;
// any other minute keeps its digits (decision of 2026-12-10).
const parisMidnight = "2026-12-10T23:00:00Z";
assert.equal(endsAtVenueMidnight(parisMidnight, "Europe/Paris"), true);
assert.equal(endsAtVenueMidnight("2026-07-10T22:00:00Z", "Europe/Paris"), true, "summer time");
assert.equal(endsAtVenueMidnight("2026-12-10T23:30:00Z", "Europe/Paris"), false, "00:30 stays 00:30");
assert.equal(endsAtVenueMidnight("2026-12-10T22:00:00Z", "Europe/Paris"), false, "23:00 stays 23:00");
assert.equal(endsAtVenueMidnight("2026-12-10T23:00:30Z", "Europe/Paris"), true, "the header shows minutes: 00:00:30 reads 00:00");
assert.equal(endsAtVenueMidnight("2026-12-10T11:00:00Z", "Europe/Paris"), false, "noon is not midnight");
// The venue decides, not the phone: the same instant is not midnight in New York,
// and midnight in New York is not midnight in Paris.
assert.equal(endsAtVenueMidnight(parisMidnight, "America/New_York"), false);
assert.equal(endsAtVenueMidnight("2026-12-11T05:00:00Z", "America/New_York"), true);
assert.equal(endsAtVenueMidnight("2026-12-11T05:00:00Z", "Europe/Paris"), false);
// The phone's own zone changes nothing.
const phoneZone = process.env.TZ;
for (const zone of ["America/Los_Angeles", "Asia/Tokyo", "UTC"]) {
  process.env.TZ = zone;
  assert.equal(endsAtVenueMidnight(parisMidnight, "Europe/Paris"), true, `phone in ${zone}`);
  assert.equal(endsAtVenueMidnight("2026-12-10T22:00:00Z", "Europe/Paris"), false, `phone in ${zone}`);
  assert.equal(nightEndTime(parisMidnight, "Europe/Paris", "fr"), "00:00", `phone in ${zone}`);
}
if (phoneZone === undefined) delete process.env.TZ; else process.env.TZ = phoneZone;
// Missing or broken input is not midnight.
assert.equal(endsAtVenueMidnight(null, "Europe/Paris"), false);
assert.equal(endsAtVenueMidnight(parisMidnight, null), false);
assert.equal(endsAtVenueMidnight("not a date", "Europe/Paris"), false);
assert.equal(endsAtVenueMidnight(parisMidnight, "Mars/Olympus"), false);
// What guests read, as the room header and the chat opener choose it.
const header = (locale: "fr" | "en" | "es", at: string) =>
  endsAtVenueMidnight(at, "Europe/Paris") ? t[locale].room.nightEndMidnight : t[locale].room.nightEnd(nightEndTime(at, "Europe/Paris", locale)!);
const opener = (locale: "fr" | "en" | "es", at: string) =>
  endsAtVenueMidnight(at, "Europe/Paris") ? t[locale].chat.openerNoteMidnight : t[locale].chat.openerNoteUntil(nightEndTime(at, "Europe/Paris", locale)!);
assert.deepEqual([header("fr", parisMidnight), header("en", parisMidnight), header("es", parisMidnight)], ["jusqu’à minuit", "until midnight", "hasta medianoche"]);
assert.equal(opener("fr", parisMidnight), "Cette conversation reste ouverte jusqu’à minuit.");
assert.equal(opener("en", parisMidnight), "This conversation stays open until midnight.");
assert.equal(opener("es", parisMidnight), "Esta conversación sigue abierta hasta medianoche.");
assert.deepEqual([header("fr", "2026-12-10T23:30:00Z"), header("fr", "2026-12-10T22:00:00Z"), header("es", "2026-12-10T22:00:00Z")], ["jusqu’à 00:30", "jusqu’à 23:00", "hasta las 23:00"]);
console.log("Night end time: venue zone, 24-hour clock, midnight in words, nothing on bad input.");
