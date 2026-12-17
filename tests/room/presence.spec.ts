import { test, expect, type Page } from '@playwright/test';
import { card, newRoom, night, openRoom, type Room } from '../helpers/room-mock';
import { nameIds } from '../helpers/name-ui-fixture';
import { t } from '../../lib/strings';

// A guest's own presence: the heartbeat, hiding and showing the profile, the
// recorded arrival, and how many reads one entry and one return cost.
const s = t.en.room;

// The guest's presence row, as the server would keep it.
async function ownPresence(page: Page, { refuse = false } = {}) {
  const presence = { id: nameIds.admin, left_at: null as string | null, is_visible: true, venue_night_id: nameIds.night };
  const state = { presence, refuse, writes: [] as Array<Record<string, unknown>> };
  await page.context().route('**/rest/v1/presence?*', route => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      const patch = request.postDataJSON();
      state.writes.push(patch);
      if (state.refuse) return route.fulfill({ status: 503, json: { message: 'Synthetic refusal' } });
      Object.assign(presence, patch);
    }
    return route.fulfill({ json: request.headers().accept?.includes('object+json') ? presence : [presence] });
  });
  return state;
}

const menu = (page: Page) => page.getByRole('button', { name: s.roomActions, exact: true });

test('the heartbeat writes every two minutes while the guest is here, and never after she leaves', async ({ page }) => {
  await page.clock.install();
  await openRoom(page, newRoom());
  const own = await ownPresence(page);
  const beats = () => own.writes.filter(write => 'last_seen_at' in write).length;
  await page.clock.runFor(121_000);
  await expect.poll(beats).toBe(1);
  await page.clock.runFor(120_000);
  await expect.poll(beats).toBe(2);
  // A return to the foreground beats at once.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(beats).toBe(3);
  await menu(page).click();
  await page.locator('#room-overflow-menu').getByRole('button', { name: s.leave, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: s.leave, exact: true }).click();
  await expect(page.getByRole('heading', { name: s.departedTitle, exact: true })).toBeVisible();
  await page.clock.runFor(360_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.clock.runFor(1_000);
  expect(beats()).toBe(3);
});

test('a refused hide says so and keeps the room; an accepted one hides, and showing again brings the feed back', async ({ page }) => {
  const feed = await openRoom(page, newRoom());
  const own = await ownPresence(page, { refuse: true });
  const hide = async () => {
    await menu(page).click();
    await page.getByRole('button', { name: s.goInvisible, exact: true }).click();
  };
  await hide();
  await expect(page.getByText(s.visibilityError, { exact: true })).toBeVisible();
  await expect(feed.locator('section')).toHaveCount(4);
  own.refuse = false;
  await hide();
  await expect(page.getByRole('heading', { name: s.invisibleTitle, exact: true })).toBeVisible();
  await expect(page.getByText(s.visibilityError, { exact: true })).toHaveCount(0);
  await expect(feed).toHaveCount(0);

  own.refuse = true;
  await page.getByRole('button', { name: s.becomeVisible, exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: s.visibilityError })).toBeVisible();
  await expect(page.getByRole('heading', { name: s.invisibleTitle, exact: true })).toBeVisible();
  own.refuse = false;
  await page.getByRole('button', { name: s.becomeVisible, exact: true }).click();
  await expect(feed.locator('section')).toHaveCount(4);
  await expect(page.getByText(s.visibilityError, { exact: true })).toHaveCount(0);
  // The menu that hid her does not come back open.
  await expect(menu(page)).toHaveAttribute('aria-expanded', 'false');
});

test('an arrival the server did not record is retried on the next night check, then never again', async ({ page }) => {
  await page.clock.install();
  let attempts = 0;
  page.on('request', request => { if (request.url().includes('/rpc/record_room_arrival')) attempts++; });
  await openRoom(page, { ...newRoom(), failures: { record_room_arrival: 1 } });
  await page.clock.runFor(1_500);
  await expect.poll(() => attempts).toBeGreaterThanOrEqual(1);
  await page.clock.runFor(6_000);
  await expect.poll(() => attempts).toBe(2);
  await page.clock.runFor(20_000);
  await page.waitForTimeout(300);
  expect(attempts).toBe(2);
});

test('one entry and one return to the room read each source once', async ({ page }) => {
  const reads: string[] = [];
  const watched = /^(room_candidates|likes|matches|venue_by_slug|record_venue_scan|venue_night_state|profile_private|record_room_arrival|has_submitted_venue_feedback|check_in)$/;
  page.on('request', request => {
    const name = new URL(request.url()).pathname.split('/').at(-1)!;
    if (request.url().includes('/rest/v1/') && watched.test(name)) reads.push(name);
  });
  await page.clock.install();
  await openRoom(page, newRoom());
  await page.clock.runFor(1_500);
  const count = () => Object.fromEntries([...new Set(reads)].sort().map(name => [name, reads.filter(read => read === name).length]));
  // The entry's own load, then the single reread that closes the gap between
  // that load and the live subscriptions.
  await expect.poll(count).toEqual({ has_submitted_venue_feedback: 1, likes: 2, matches: 2, profile_private: 1,
    record_room_arrival: 1, record_venue_scan: 1, room_candidates: 2, venue_by_slug: 1, venue_night_state: 1 });
  reads.length = 0;
  // Foreground, focus and network recovery together are one reread.
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
  });
  await page.clock.runFor(1_500);
  await expect.poll(count).toEqual({ likes: 1, matches: 1, room_candidates: 1 });
});

test('a night paused under an open menu, an unfolded bio and a notice reopens on a clean room', async ({ page }) => {
  await page.clock.install();
  const room: Room = newRoom();
  const feed = await openRoom(page, room);
  await page.context().route('**/rest/v1/rpc/room_candidates', route => route.fulfill({ json: room.feed.map(name => ({ ...card(name), bio: `Bio of ${name}` })) }));
  await page.context().route('**/rest/v1/venue_night_public_state?*', route => route.fulfill({
    json: route.request().headers().accept?.includes('object+json') ? { ...night, status: room.nightStatus ?? 'live' } : [{ ...night, status: room.nightStatus ?? 'live' }],
  }));
  const own = await ownPresence(page, { refuse: true });
  await page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));
  await page.clock.runFor(500);
  await feed.locator('section').first().click({ position: { x: 60, y: 260 } });
  await page.clock.runFor(400);
  await expect(feed.getByText('Bio of Bob', { exact: true })).not.toHaveClass(/line-clamp-2/);
  await menu(page).click();
  await page.getByRole('button', { name: s.goInvisible, exact: true }).click();
  await expect(page.getByText(s.visibilityError, { exact: true })).toBeVisible();
  await menu(page).click();
  await expect(menu(page)).toHaveAttribute('aria-expanded', 'true');

  room.nightStatus = 'closed';
  await page.clock.runFor(5_500);
  await expect(page.getByRole('heading', { name: s.pausedTitle, exact: true })).toBeVisible();
  own.refuse = false;
  room.nightStatus = 'live';
  await page.clock.runFor(8_000);
  await expect(feed.locator('section')).toHaveCount(4);
  await expect(menu(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText(s.visibilityError, { exact: true })).toHaveCount(0);
  await expect(feed.getByText('Bio of Bob', { exact: true })).toHaveClass(/line-clamp-2/);
});
