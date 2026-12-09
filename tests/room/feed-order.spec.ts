import { test, expect, type Page } from '@playwright/test';
import { card, ids, names, newRoom, openRoom } from '../helpers/room-mock';

// Z3-I13 (#493): the card under the thumb never changes on its own. A guest who
// comes back into the feed (visible again, back in the bar) is appended after
// the profiles already shown, not put back at their check-in place above the
// card on screen, and the "someone just arrived" pill leads to the first new
// profile, not to the bottom of the feed.

const refreshRoom = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));

// The name shown on the card that fills the feed viewport right now.
async function cardOnScreen(page: Page) {
  return page.getByTestId('profile-feed').evaluate(el => {
    const index = Math.round(el.scrollTop / el.clientHeight);
    return el.querySelectorAll('section')[index]?.querySelector('[data-testid=room-profile-name]')?.textContent?.trim() ?? null;
  });
}

const feedNames = (page: Page) => page.getByTestId('profile-feed').getByTestId('room-profile-name').allTextContents();

test('a guest who comes back does not take the place of the card under the thumb, and a reflex tap likes the card that was on screen', async ({ page }) => {
  const room = newRoom();
  room.feed = names.filter(first => first !== 'Bob');
  const feed = await openRoom(page, room);
  // No scroll at all: the participant reads the first card, thumb resting on its heart.
  expect(await cardOnScreen(page)).toBe('Charlie');
  const heart = await feed.locator('section').first().getByRole('button', { name: 'Like', exact: true }).boundingBox();
  if (!heart) throw new Error('The first card has no visible Like button');

  // Bob, who checked in first, turns visible again; the server lists him first.
  room.feed = [...names];
  await refreshRoom(page);
  await expect(feed.locator('section')).toHaveCount(4);
  expect(await cardOnScreen(page)).toBe('Charlie');
  expect(await feedNames(page)).toEqual(['Charlie', 'Dana', 'Eve', 'Bob']);

  // The reflex tap at the same spot likes Charlie, never Bob.
  const like = page.waitForRequest(request => request.url().endsWith('/rpc/write_like'));
  await page.touchscreen.tap(heart.x + heart.width / 2, heart.y + heart.height / 2);
  expect((await like).postDataJSON()).toMatchObject({ p_target_id: ids.Charlie, p_action: 'like' });
});

test('the arrival pill leads to the first new profile, and later reads keep the feed order', async ({ page }) => {
  const room = newRoom();
  const feed = await openRoom(page, room);
  const fay = { ...card('Eve'), id: '00000000-0000-4000-8000-000000000209', first_name: 'Fay' };
  const gus = { ...card('Eve'), id: '00000000-0000-4000-8000-000000000210', first_name: 'Gus' };
  // Two people arrive in the same read; the server now lists everyone in a new order.
  let rows = [fay, gus, ...[...room.feed].reverse().map(card)];
  await page.context().route('**/rest/v1/rpc/room_candidates', route => route.fulfill({ json: rows }));
  await refreshRoom(page);
  await expect(feed.locator('section')).toHaveCount(6);
  expect(await cardOnScreen(page)).toBe('Bob');
  expect(await feedNames(page)).toEqual(['Bob', 'Charlie', 'Dana', 'Eve', 'Fay', 'Gus']);

  await page.getByRole('button', { name: 'Someone just arrived ↓', exact: true }).click();
  await expect.poll(() => cardOnScreen(page)).toBe('Fay');

  // Dana leaves: the others keep their relative order, nobody is reshuffled.
  rows = rows.filter(row => row.first_name !== 'Dana');
  await refreshRoom(page);
  await expect(feed.locator('section')).toHaveCount(5);
  expect(await feedNames(page)).toEqual(['Bob', 'Charlie', 'Eve', 'Fay', 'Gus']);
  expect(await cardOnScreen(page)).toBe('Fay');
});
