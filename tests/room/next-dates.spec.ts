import type { Page } from "@playwright/test";
import { test, expect } from "../helpers/fixtures";
import { INSTAGRAM_URL, t } from "../../lib/strings";

// #617: the night asks for no email. The next-nights opt-in lives on the booking
// form; in the room, the waiting room, the empty room and the screen after
// leaving point to the Instagram account where the next dates are announced.
const s = t.en.room;
const follow = (page: Page) => page.getByRole("link", { name: `${s.instagramTitle} ${s.instagramBody}` });

async function expectInstagramCard(page: Page) {
  await expect(follow(page)).toHaveAttribute("href", INSTAGRAM_URL);
  await expect(follow(page)).toHaveAttribute("target", "_blank");
  await expect(page.locator('input[type="email"]')).toHaveCount(0);
}

test("the waiting room and the empty room point to Instagram and ask for no email", async ({ data, contextFor }) => {
  const venue = await data.venue();
  const alice = await data.identity("Alice", "woman");
  await data.checkIn(venue, [alice]);
  const context = await contextFor(alice);
  await context.addInitScript(() => localStorage.setItem("amourette-room-hint-dismissed", "1"));
  const page = await context.newPage();

  await page.goto(`/v/${venue.slug}`);
  await expect(page.getByTestId("empty-live-room")).toBeVisible();
  await expectInstagramCard(page);

  const { error } = await data.service.from("venue_nights").update({
    status: "waiting", launched_at: null, launch_reason: null,
    guaranteed_launch_at: new Date(Date.now() + 1_800_000).toISOString(), launch_threshold: 1000,
  }).eq("id", venue.nightId);
  expect(error).toBeNull();
  await page.reload();
  await expect(page.getByRole("heading", { name: s.preLaunch.title })).toBeVisible();
  await expectInstagramCard(page);
});

test("a live room never interrupts the night with an email prompt", async ({ data, contextFor }) => {
  const venue = await data.venue();
  const alice = await data.identity("Alice", "woman");
  const bob = await data.identity("Bob", "man");
  await data.checkIn(venue, [alice, bob]);
  const context = await contextFor(alice);
  await context.addInitScript(() => localStorage.setItem("amourette-room-hint-dismissed", "1"));
  const page = await context.newPage();
  await page.clock.install();
  await page.goto(`/v/${venue.slug}`);
  await expect(page.getByRole("button", { name: s.like, exact: true }).first()).toBeVisible();
  // Well past the two minutes of active use that used to open the email popup.
  await page.clock.runFor(180_000);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator('input[type="email"]')).toHaveCount(0);
  // The room is still alive, not frozen by the fast-forward.
  await expect(page.getByRole("button", { name: s.like, exact: true }).first()).toBeVisible();
});

test("the screen after leaving points to Instagram", async ({ data, contextFor }) => {
  const venue = await data.venue();
  const alice = await data.identity("Alice", "woman");
  const bob = await data.identity("Bob", "man");
  await data.checkIn(venue, [alice, bob]);
  const context = await contextFor(alice);
  await context.addInitScript(() => localStorage.setItem("amourette-room-hint-dismissed", "1"));
  const page = await context.newPage();
  await page.goto(`/v/${venue.slug}`);
  await page.getByRole("button", { name: s.roomActions }).click();
  await page.locator("#room-overflow-menu").getByRole("button", { name: s.leave, exact: true }).click();
  await page.getByRole("dialog", { name: s.leaveConfirmTitle }).getByRole("button", { name: s.leave, exact: true }).click();
  await expect(page.getByRole("heading", { name: s.departedTitle })).toBeVisible();
  await expectInstagramCard(page);
});
