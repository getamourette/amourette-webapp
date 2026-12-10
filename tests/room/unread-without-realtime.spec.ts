import { createClient } from "@supabase/supabase-js";
import type { Page } from "@playwright/test";
import type { Database } from "../../lib/database.types";
import { test, expect, type TestIdentity } from "../helpers/fixtures";
import { likeCommand } from "../helpers/like-command";

// A guest who stays in the room must get the match reveal and the unread badge
// even when the Realtime WebSocket never works: on weak mobile data it can
// connect and then stay silent (half-open). The room rereads the unread counts
// of its matches on a timer while visible, without touching matches or the feed.
const ROOM_UNREAD_POLL_MS = 20_000;
const PARTICIPANT_POLL_MS = 30_000;
const MUTUAL = "The feeling’s mutual.";

async function enterRoom(page: Page, slug: string) {
  await page.goto(`/v/${slug}`);
  const primer = page.locator('[aria-labelledby="room-hint-title"]');
  await expect(primer.or(page.getByTestId("profile-feed")).first()).toBeVisible();
  if (await primer.isVisible()) await primer.getByRole("button").click();
}

function cardOf(page: Page, name: string) {
  return page.getByTestId("profile-feed").locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });
}

const frames = (page: Page) => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test("a guest in the room gets the reveal and the unread badge while Realtime is silent", async ({ data, contextFor }) => {
  test.setTimeout(180_000);
  const venue = await data.venue();
  const alice = await data.identity("Alice", "woman");
  const bob = await data.identity("Bob", "man");
  await data.checkIn(venue, [alice, bob]);
  const client = (identity: TestIdentity) => createClient<Database>(data.env.url, data.env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${identity.session.access_token}` } },
  });

  const aliceContext = await contextFor(alice);
  // Half-open socket: the page sees an open connection that never answers a
  // join, a heartbeat or a change. Nothing reaches the Realtime server.
  await aliceContext.routeWebSocket("**/realtime/v1/**", () => {});
  const alicePage = await aliceContext.newPage();
  await enterRoom(alicePage, venue.slug);
  const card = cardOf(alicePage, "Bob");
  await card.getByRole("button", { name: "Like", exact: true }).click();
  await expect(card.getByRole("button", { name: "Unlike Bob" })).toHaveAttribute("aria-busy", "false");
  let navigations = 0;
  alicePage.on("framenavigated", frame => { if (frame === alicePage.mainFrame()) navigations += 1; });

  const receipt = await client(bob).rpc("write_like", await likeCommand(client(bob), venue.id, alice.id)).single();
  expect(receipt.error).toBeNull();
  const matchId = receipt.data?.match_id;
  expect(matchId).toBeTruthy();
  const heading = alicePage.getByRole("heading", { name: MUTUAL, exact: true });

  await test.step("the match is revealed without leaving the room, once", async () => {
    // Already true on main: the participant revision check (30 s) rereads the
    // room when a match lands. Kept here so the badge reread never breaks it.
    await expect(heading).toBeVisible({ timeout: PARTICIPANT_POLL_MS + 15_000 });
    await expect(alicePage.getByRole("link", { name: "Write a message", exact: true })).toHaveAttribute("href", `/chat/${matchId}`);
    await alicePage.getByRole("button", { name: "Back to tonight", exact: true }).click();
    await expect(heading).toHaveCount(0);
    await expect(alicePage.getByTestId("match-stack")).toBeVisible();
  });

  // The next timed reread fails (weak network): it must stay silent, never
  // show the room's refresh error, and the following tick must bring the badge.
  let failedReads = 0;
  await alicePage.route("**/rest/v1/messages?**", route => {
    if (failedReads > 0 || route.request().method() !== "GET") return route.fallback();
    failedReads += 1;
    return route.fulfill({ status: 503, json: { message: "Synthetic network failure" } });
  });
  const { error } = await data.service.from("messages").insert({ match_id: matchId!, sender_id: bob.id, body: "Hi from the bar" });
  expect(error).toBeNull();
  const wroteAt = Date.now();
  const badge = alicePage.getByTestId("match-stack").getByText("1", { exact: true });

  await test.step("a failed reread stays silent", async () => {
    await expect.poll(() => failedReads, { timeout: ROOM_UNREAD_POLL_MS + 10_000 }).toBe(1);
    await frames(alicePage);
    await expect(badge).toHaveCount(0);
    await expect(alicePage.getByText("We couldn’t refresh the page right now. Try again in a moment.")).toHaveCount(0);
    await expect(alicePage.getByRole("button", { name: "Check again", exact: true })).toHaveCount(0);
    await expect(alicePage.getByTestId("match-stack")).toBeVisible();
  });

  await test.step("the next reread shows the badge, and the reveal never replays", async () => {
    await expect(badge).toBeVisible({ timeout: ROOM_UNREAD_POLL_MS + 10_000 });
    expect(Date.now() - wroteAt).toBeLessThan(2 * ROOM_UNREAD_POLL_MS + 10_000);
    await expect(heading).toHaveCount(0);
    expect(navigations, "Alice never left or reloaded the room").toBe(0);
  });
});
