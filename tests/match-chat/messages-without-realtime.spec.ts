import { randomUUID } from "node:crypto";
import { test, expect } from "../helpers/fixtures";

// A guest who keeps an open conversation on screen must receive the reply even
// when the Realtime WebSocket never works: on weak mobile data it can connect and
// then stay silent (half-open), so no INSERT event and no SUBSCRIBED resync ever
// arrive. The chat rereads its messages on a timer while it is visible.
const MESSAGE_POLL_MS = 15_000;

test("an open chat receives a reply while Realtime is silent", async ({ data, contextFor }) => {
  test.setTimeout(150_000);
  const venue = await data.venue();
  const alice = await data.identity("Alice", "woman");
  const bob = await data.identity("Bob", "man");
  await data.checkIn(venue, [alice, bob]);
  const matchId = await data.match(venue, alice, bob);

  const aliceContext = await contextFor(alice);
  // Half-open socket: the page sees an open connection that never answers a
  // join, a heartbeat or a change. Nothing reaches the Realtime server.
  await aliceContext.routeWebSocket("**/realtime/v1/**", () => {});
  // A message that failed earlier must keep its Retry control across rereads.
  const failedBody = "Sent from the stairs, did it arrive?";
  await aliceContext.addInitScript(({ key, body, matchId, senderId, id }) => {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, JSON.stringify([{
      id, match_id: matchId, sender_id: senderId, body,
      created_at: new Date(Date.now() - 60_000).toISOString(), deliveryState: "failed",
    }]));
  }, { key: `amourette-chat-delivery:${alice.id}:${matchId}`, body: failedBody, matchId, senderId: alice.id, id: randomUUID() });

  const alicePage = await aliceContext.newPage();
  await alicePage.goto(`/chat/${matchId}`);
  await expect(alicePage.getByTestId("chat-input")).toBeVisible();
  const failed = alicePage.getByTestId("chat-message").filter({ hasText: failedBody });
  await expect(failed).toHaveAttribute("data-delivery-state", "failed");
  let navigations = 0;
  alicePage.on("framenavigated", frame => { if (frame === alicePage.mainFrame()) navigations += 1; });

  const bobPage = await (await contextFor(bob)).newPage();
  await bobPage.goto(`/chat/${matchId}`);
  await expect(bobPage.getByTestId("chat-input")).toBeVisible();
  const reply = "I am at the bar, come say hi";
  await bobPage.getByTestId("chat-input").fill(reply);
  await bobPage.getByTestId("chat-send").click();
  await expect(bobPage.getByTestId("chat-message").filter({ hasText: reply }))
    .toHaveAttribute("data-delivery-state", "confirmed");
  const sentAt = Date.now();

  // The next timed reread fails (weak network): it must stay silent and the
  // following tick must still bring the reply in.
  const isMessagesRead = (url: string, method: string) => method === "GET" && url.includes("/rest/v1/messages?");
  let failedReads = 0;
  await alicePage.route("**/rest/v1/messages?**", route => {
    if (failedReads > 0 || !isMessagesRead(route.request().url(), route.request().method())) return route.fallback();
    failedReads += 1;
    return route.fulfill({ status: 503, json: { message: "Synthetic network failure" } });
  });
  const received = alicePage.getByTestId("chat-message").filter({ hasText: reply });
  await expect.poll(() => failedReads, { timeout: MESSAGE_POLL_MS + 10_000 }).toBe(1);
  await alicePage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(received).toHaveCount(0);
  await expect(alicePage.getByTestId("chat-input")).toBeVisible();

  // Without Realtime, only the next timed reread can bring the reply in.
  await expect(received).toBeVisible({ timeout: MESSAGE_POLL_MS + 10_000 });
  expect(Date.now() - sentAt).toBeLessThan(2 * MESSAGE_POLL_MS + 10_000);
  await expect(received).toBeInViewport();
  expect(navigations, "Alice never left or reloaded the conversation").toBe(0);

  // One more reread changes nothing: no duplicate, same order, the failed
  // message still offers Retry.
  await alicePage.waitForResponse(response =>
    response.request().method() === "GET" && response.url().includes("/rest/v1/messages?"),
  { timeout: MESSAGE_POLL_MS + 10_000 });
  await alicePage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(received).toHaveCount(1);
  await expect(alicePage.getByTestId("chat-message")).toHaveText([/did it arrive/, /come say hi/]);
  await expect(failed).toHaveAttribute("data-delivery-state", "failed");
  await expect(failed.getByRole("button")).toBeVisible();
});
