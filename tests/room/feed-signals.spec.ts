import { test, expect } from '@playwright/test';
import { card, newRoom, openRoom } from '../helpers/room-mock';
import { t } from '../../lib/strings';

// What the feed says about itself when people arrive, and for how long.
for (const locale of ['en', 'fr'] as const) {
  const s = t[locale].room;

  test(`the just-arrived tag leaves on its own after ten minutes, in a quiet room (${locale})`, async ({ page }) => {
    await page.clock.install();
    const room = newRoom();
    const arrivedAt = Date.now() - 9 * 60_000;
    const feed = await openRoom(page, room, locale);
    // Bob arrived nine minutes ago, the others hours ago.
    await page.context().route('**/rest/v1/rpc/room_candidates', route => route.fulfill({
      json: room.feed.map(name => ({ ...card(name), checked_in_at: new Date(name === 'Bob' ? arrivedAt : arrivedAt - 7_200_000).toISOString() })),
    }));
    await page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));
    await page.clock.runFor(1_000);
    const tag = feed.getByText(s.justArrived, { exact: true });
    await expect(tag).toHaveCount(1);
    // No read answers any more: only the page's own clock can expire the tag.
    await page.context().route('**/rest/v1/rpc/room_candidates', () => {});
    await page.clock.runFor(125_000);
    await expect(tag).toHaveCount(0);
    await expect(feed.locator('section')).toHaveCount(4);
  });

  test(`the arrival cue leaves after five seconds without moving the feed (${locale})`, async ({ page }) => {
    await page.clock.install();
    const room = { ...newRoom(), feed: ['Bob', 'Charlie'] };
    const feed = await openRoom(page, room, locale);
    room.feed = ['Bob', 'Charlie', 'Dana'];
    await page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));
    await page.clock.runFor(1_000);
    const cue = page.getByRole('button', { name: s.newArrivalCue, exact: true });
    await expect(cue).toBeVisible();
    await expect(feed.locator('section')).toHaveCount(3);
    expect(await feed.evaluate(el => el.scrollTop)).toBe(0);
    await page.clock.runFor(5_000);
    await expect(cue).toHaveCount(0);
    expect(await feed.evaluate(el => el.scrollTop)).toBe(0);
  });
}
