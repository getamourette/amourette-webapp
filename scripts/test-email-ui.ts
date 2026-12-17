import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
// Node's type-stripping runner requires the source extension; the application
// tsconfig deliberately does not enable TS-extension imports.
// @ts-expect-error -- executed by node --experimental-strip-types, not bundled.
import { emailPreferenceStrings } from "../lib/email-preference-strings.ts";

for (const locale of ["en", "fr", "es"] as const) {
  const strings = emailPreferenceStrings[locale];
  for (const key of [
    "publicConfirm", "publicUnsubscribed", "publicAlready", "publicInvalid",
    "publicError", "noSubscription", "subscribed", "unsubscribed", "privacy",
    "rights", "unsubscribePrivacy", "contact",
  ] as const) {
    assert.ok(strings[key].trim(), `${locale}.${key} is present`);
  }
}

const route = readFileSync("app/api/unsubscribe/route.ts", "utf8");
for (const status of ["unsubscribed", "already_unsubscribed", "invalid_token", "failure"]) {
  assert.match(route, new RegExp(`\\b${status}\\b`), `route supports ${status}`);
}
assert.doesNotMatch(route, /console\.|analytics/i, "route does not log or track sensitive requests");

const publicUi = readFileSync("app/unsubscribe/UnsubscribeClient.tsx", "utf8");
assert.match(publicUi, /validation === "valid" \? "confirm"/, "GET validation leads to an explicit confirmation state");
assert.match(publicUi, /validation === "invalid" \? "invalid_token" : "failure"/, "GET failures stay distinct from invalid tokens");
assert.match(publicUi, /method: "POST"/, "only confirmation sends the mutation POST");
assert.doesNotMatch(publicUi, /api\/unsubscribe\?token/, "raw token is not copied into the API URL");

const publicPage = readFileSync("app/unsubscribe/page.tsx", "utf8");
assert.doesNotMatch(publicPage, /<UnsubscribeClient[^>]*token=/, "raw token is not serialized into the client payload");

// #617: the night asks for no email. The next-nights opt-in lives on the
// booking form; the room cards point to Instagram instead.
const roomDirectory = "app/v/[venueSlug]";
const roomSource = (file: string) => readFileSync(`${roomDirectory}/${file}`, "utf8");
const roomFiles = readdirSync(roomDirectory, { recursive: true }).map(String).filter(file => /\.tsx?$/.test(file));
assert.ok(roomFiles.includes("page.tsx") && roomFiles.length > 4, "every room file is read");
for (const file of roomFiles) {
  assert.doesNotMatch(roomSource(file), /subscribeEmail|getEmailSubscription|type="email"/, `${file} asks for no email during the night`);
}
assert.match(roomSource("RoomCards.tsx"), /href=\{INSTAGRAM_URL\}/, "the room card links to the Instagram account");
for (const file of ["PreLaunchWaitingRoom.tsx", "EmptyLiveRoom.tsx", "_room/entry/ClosedNightScreen.tsx", "_room/departure/DepartedScreen.tsx"]) {
  assert.match(roomSource(file), /<InstagramCard s=\{s\} \/>/, `${file} shows the Instagram card`);
}

console.log("Email management UI contracts passed; the night asks for no email.");
