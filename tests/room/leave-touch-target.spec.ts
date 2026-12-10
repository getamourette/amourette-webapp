import type { Locator } from "@playwright/test";
import { test, expect } from "../helpers/fixtures";
import { t } from "../../lib/strings";

// "Leave the night" is written small on purpose, so it never competes with the
// main action. Its tap area must still be a thumb wide: 44 px high on the empty
// room, the waiting room, the hidden profile screen and in the room menu.
const s = t.fr.room;

async function expectThumbSized(link: Locator) {
  await expect(link).toBeVisible();
  // Layout height, not the painted box: these screens slide and scale in.
  expect(await link.evaluate((el: HTMLElement) => el.offsetHeight)).toBeGreaterThanOrEqual(44);
}

test("the small leave link is 44 px high wherever a guest meets it", async ({ data, contextFor }) => {
  const venue = await data.venue();
  const alice = await data.identity("Alice", "woman");
  const bob = await data.identity("Bob", "man");
  await data.checkIn(venue, [alice]);
  const context = await contextFor(alice);
  await context.addInitScript(() => {
    localStorage.setItem("amourette-room-hint-dismissed", "1");
    localStorage.setItem("amourette-locale", "fr");
  });
  const page = await context.newPage();
  const leave = page.getByRole("button", { name: s.leave, exact: true });

  // Alone in a live room.
  await page.goto(`/v/${venue.slug}`);
  await expect(page.getByTestId("empty-live-room")).toBeVisible();
  await expectThumbSized(leave);

  // Before the night starts.
  const waiting = await data.service.from("venue_nights").update({
    status: "waiting", launched_at: null, launch_reason: null,
    guaranteed_launch_at: new Date(Date.now() + 1_800_000).toISOString(), launch_threshold: 1000,
  }).eq("id", venue.nightId);
  expect(waiting.error).toBeNull();
  await page.reload();
  await expect(page.getByRole("heading", { name: s.preLaunch.title })).toBeVisible();
  await expectThumbSized(leave);

  // In the room menu, with someone to see.
  const live = await data.service.from("venue_nights").update({
    status: "live", launched_at: new Date(Date.now() - 1_800_000).toISOString(), launch_reason: "threshold",
  }).eq("id", venue.nightId);
  expect(live.error).toBeNull();
  await data.checkIn(venue, [bob]);
  await page.reload();
  await page.getByRole("button", { name: s.roomActions, exact: true }).click();
  const menu = page.locator("#room-overflow-menu");
  await expectThumbSized(menu.getByRole("button", { name: s.leave, exact: true }));

  // On the hidden profile screen, next to the report link.
  await menu.getByRole("button", { name: s.goInvisible, exact: true }).click();
  await expect(page.getByRole("heading", { name: s.invisibleTitle })).toBeVisible();
  await expectThumbSized(leave);
  await expectThumbSized(page.getByRole("button", { name: s.reportSomeone, exact: true }));
  // Two stacked areas, not one over the other.
  const [leaveArea, reportArea] = await page.evaluate((labels) => labels.map((label) => {
    const button = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === label)!;
    return { top: button.offsetTop, bottom: button.offsetTop + button.offsetHeight };
  }), [s.leave, s.reportSomeone]);
  expect(reportArea.top).toBeGreaterThanOrEqual(leaveArea.bottom);
});
