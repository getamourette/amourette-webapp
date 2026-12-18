import { test, expect, type Locator, type Page } from '@playwright/test';
import { ids, newRoom, openRoom } from '../helpers/room-mock';
import { t } from '../../lib/strings';

// What a finger does on a card: one tap reads the bio, two taps like, the heart
// toggles, and a finger that slides over the heart was scrolling.
const s = t.en.room;

async function withBios(page: Page) {
  const commands: Array<{ p_target_id: string; p_action: string }> = [];
  const room = newRoom();
  await page.context().route('**/rest/v1/rpc/write_like', route => {
    const command = route.request().postDataJSON();
    commands.push(command);
    return route.fulfill({ json: { accepted: true, liked: command.p_action === 'like', match_id: null } });
  });
  // The reread that follows a like confirms it.
  await page.context().route('**/rest/v1/likes?*', route => {
    const liked = new Set<string>();
    for (const command of commands) if (command.p_action === 'like') liked.add(command.p_target_id); else liked.delete(command.p_target_id);
    return route.fulfill({ json: [...liked].map(liked_id => ({ liked_id })) });
  });
  await page.context().route('**/rest/v1/rpc/room_candidates', async route => {
    const now = new Date().toISOString();
    return route.fulfill({ json: room.feed.map(first_name => ({ id: ids[first_name], first_name, bio: `Bio of ${first_name}`,
      photo_url: null, checked_in_at: now, venue_night_id: '00000000-0000-4000-8000-000000000021', like_token: '00000000-0000-4000-8000-000000000010' })) });
  });
  return { commands, room };
}

// Two quick clicks at one point, away from the name, the bio and the heart.
const tap = (card: Locator, clickCount = 1) => card.click({ position: { x: 60, y: 260 }, clickCount });

// page.route handlers registered later win, so the mock room goes first.
async function open(page: Page) {
  const room = newRoom();
  const feed = await openRoom(page, room);
  const overrides = await withBios(page);
  await page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));
  await expect(feed.getByText('Bio of Bob', { exact: true })).toBeVisible();
  await expect(feed).toHaveAttribute('aria-busy', 'false');
  return { feed, ...overrides };
}

test('one tap unfolds the bio of that card only, and a second tap folds it back', async ({ page }) => {
  const { feed, commands } = await open(page);
  const bob = feed.locator('section').first(), charlie = feed.locator('section').nth(1);
  const bio = (name: string) => feed.getByText(`Bio of ${name}`, { exact: true });
  await expect(bio('Bob')).toHaveClass(/line-clamp-2/);
  await tap(bob);
  await expect(bio('Bob')).not.toHaveClass(/line-clamp-2/);
  await page.waitForTimeout(350);
  await tap(bob);
  await expect(bio('Bob')).toHaveClass(/line-clamp-2/);
  await page.waitForTimeout(350);
  await tap(bob);
  await expect(bio('Bob')).not.toHaveClass(/line-clamp-2/);
  await charlie.scrollIntoViewIfNeeded();
  await tap(charlie);
  await expect(bio('Charlie')).not.toHaveClass(/line-clamp-2/);
  await expect(bio('Bob')).toHaveClass(/line-clamp-2/);
  expect(commands).toEqual([]);
});

test('two quick taps like once, leave the bio folded, and never take a like back', async ({ page }) => {
  const { feed, commands } = await open(page);
  const bob = feed.locator('section').first();
  await tap(bob, 2);
  await expect(bob.locator('.gesture-heart')).toBeVisible();
  await expect(bob.getByRole('button', { name: s.removeLike('Bob'), exact: true })).toBeVisible();
  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0]).toMatchObject({ p_target_id: ids.Bob, p_action: 'like' });
  await expect(bob.locator('.gesture-heart')).toHaveCount(0);
  await expect(feed.getByText('Bio of Bob', { exact: true })).toHaveClass(/line-clamp-2/);
  // On a card already liked, the same gesture is quiet: no command, no heart.
  await expect(bob.getByRole('button', { name: s.removeLike('Bob'), exact: true })).toHaveAttribute('aria-busy', 'false');
  await tap(bob, 2);
  // Read once, while the heart would still be up: a retrying assertion would
  // wait for it to leave and see nothing wrong.
  await page.waitForTimeout(200);
  expect(await bob.locator('.gesture-heart').count()).toBe(0);
  await page.waitForTimeout(400);
  await expect(bob.getByRole('button', { name: s.removeLike('Bob'), exact: true })).toBeVisible();
  expect(commands).toHaveLength(1);
  // The heart is the one control that takes it back.
  await bob.getByRole('button', { name: s.removeLike('Bob'), exact: true }).click();
  await expect(bob.getByRole('button', { name: s.like, exact: true })).toBeVisible();
  await expect.poll(() => commands.map(command => command.p_action)).toEqual(['like', 'unlike']);
});

test('a finger released on the heart likes once; a finger that slid over it does not', async ({ page }) => {
  const { feed, commands } = await open(page);
  const bob = feed.locator('section').first();
  // Raw pointer events: a touch that lands while the feed settles gives a
  // release and no click, and a handled release is followed by a click echo.
  const touch = (dy: number, echo: boolean) => bob.locator('.heart-button').evaluate((heart, { dy, echo }) => {
    const box = heart.getBoundingClientRect();
    const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerId: 7, pointerType: 'touch', bubbles: true };
    heart.dispatchEvent(new PointerEvent('pointerdown', at));
    heart.dispatchEvent(new PointerEvent('pointerup', { ...at, clientY: at.clientY + dy }));
    if (echo) heart.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: at.clientX, clientY: at.clientY }));
  }, { dy, echo });
  await touch(40, false);
  await page.waitForTimeout(400);
  expect(commands).toEqual([]);
  await touch(2, true);
  await expect(bob.getByRole('button', { name: s.removeLike('Bob'), exact: true })).toBeVisible();
  await page.waitForTimeout(400);
  expect(commands.map(command => command.p_action)).toEqual(['like']);
  await expect(feed.getByText('Bio of Bob', { exact: true })).toHaveClass(/line-clamp-2/);
});
