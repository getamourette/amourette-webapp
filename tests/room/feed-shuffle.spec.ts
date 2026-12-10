import { test, expect, type Browser, type Page } from '@playwright/test';
import { card, ids, mockRoom, names, newRoom, type Room } from '../helpers/room-mock';
import { nameIds } from '../helpers/name-ui-fixture';
import { FEED_ORDER_MAX_IDS, feedOrderKey, feedSeed, shuffledFeed } from '../../lib/empty-room';

// Each guest's feed is in their own order for the night: nobody sits at the
// top of everyone's feed because they checked in early. The order is a hash of
// the guest, the night and each profile id, remembered in browser storage so a
// reload or a return from a chat finds the same cards in the same places;
// arrivals are still appended at the bottom. No order is stored beforehand here
// (serverOrder: false): every check goes through the guest's own order.

type Viewer = 'alice' | 'bob';
const fay = { ...card('Eve'), id: '00000000-0000-4000-8000-000000000209', first_name: 'Fay' };
const gus = { ...card('Eve'), id: '00000000-0000-4000-8000-000000000210', first_name: 'Gus' };
const byId = new Map<string, string>([...names.map(first => [ids[first], first] as const), [fay.id, 'Fay'], [gus.id, 'Gus']]);

// The order a guest is expected to see, from the same pure function.
const ownOrder = (viewer: Viewer, firsts: readonly string[]) =>
  shuffledFeed(firsts.map(first => ({ id: ids[first] ?? (first === 'Fay' ? fay.id : gus.id) })), feedSeed(nameIds[viewer], nameIds.night)).map(row => byId.get(row.id)!);

// The guest these checks follow. Bob's own order differs from the check-in
// order, so every check below fails on a build that shows the check-in order
// (with these fixed ids Alice's own order happens to equal it).
const viewer: Viewer = 'bob';
test.beforeAll(() => { expect(ownOrder(viewer, names)).not.toEqual(names); });

const feedNames = (page: Page) => page.getByTestId('profile-feed').getByTestId('room-profile-name').allTextContents();
const refreshRoom = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));

async function enter(page: Page, room: Room, count = room.feed.length) {
  await page.goto('/v/test-bar');
  const feed = page.getByTestId('profile-feed');
  await expect(feed.locator('section')).toHaveCount(count);
  await expect(feed.getByRole('button', { name: 'Like', exact: true }).first()).toBeEnabled();
  return feed;
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  // WebKit reports a fetch the page cancels by navigating away (here an
  // unmocked photo read) as "... due to access control checks"; that is not an
  // error of the page.
  page.on('pageerror', error => { if (!error.message.endsWith('due to access control checks.')) errors.push(error.message); });
  return errors;
}

async function guest(browser: Browser, viewer: Viewer) {
  const page = await (await browser.newContext()).newPage();
  const room = newRoom();
  await mockRoom(page, room, 'en', { viewer, serverOrder: false });
  await enter(page, room);
  return { page, names: await feedNames(page) };
}

test('two guests in the same room see their own order, not the check-in order', async ({ browser }) => {
  const alice = await guest(browser, 'alice');
  const bob = await guest(browser, 'bob');
  expect(alice.names).toEqual(ownOrder('alice', names));
  expect(bob.names).toEqual(ownOrder('bob', names));
  expect(alice.names).not.toEqual(bob.names);
  await alice.page.context().close();
  await bob.page.context().close();
});

test('a guest finds the same order after a reload and after a chat, with arrivals meanwhile at the bottom', async ({ page }) => {
  const room = newRoom();
  const errors = collectErrors(page);
  await mockRoom(page, room, 'en', { viewer, serverOrder: false });
  await enter(page, room);
  const first = await feedNames(page);
  expect(first).toEqual(ownOrder(viewer, names));

  await page.reload();
  await enter(page, room);
  expect(await feedNames(page)).toEqual(first);

  // Into a chat and back; Fay checks in meanwhile. The server lists her first.
  await page.goto(`/chat/${nameIds.match}`);
  await expect(page).toHaveURL(new RegExp(`/chat/${nameIds.match}`));
  const rows = [fay, ...names.map(card)];
  await page.context().route('**/rest/v1/rpc/room_candidates', route => route.fulfill({ json: rows }));
  await enter(page, room, 5);
  expect(await feedNames(page)).toEqual([...first, 'Fay']);

  // Another reload keeps Fay where this guest saw her.
  await page.reload();
  await enter(page, room, 5);
  expect(await feedNames(page)).toEqual([...first, 'Fay']);
  expect(errors).toEqual([]);
});

test('in the page, arrivals are appended and the pill leads to the first new card', async ({ page }) => {
  const room = newRoom();
  await mockRoom(page, room, 'en', { viewer, serverOrder: false });
  const feed = await enter(page, room);
  const first = await feedNames(page);
  await page.context().route('**/rest/v1/rpc/room_candidates', route => route.fulfill({ json: [gus, fay, ...names.map(card).reverse()] }));
  await refreshRoom(page);
  await expect(feed.locator('section')).toHaveCount(6);
  const arrivals = ownOrder(viewer, ['Fay', 'Gus']);
  expect(await feedNames(page)).toEqual([...first, ...arrivals]);
  await page.getByRole('button', { name: 'Someone just arrived ↓', exact: true }).click();
  await expect.poll(() => feed.evaluate(el => {
    const index = Math.round(el.scrollTop / el.clientHeight);
    return el.querySelectorAll('section')[index]?.querySelector('[data-testid=room-profile-name]')?.textContent?.trim();
  })).toBe(arrivals[0]);
});

// What browser storage may hold instead of a valid order: none of it is
// trusted, the feed still shows this guest's own order, without an error.
const key = feedOrderKey(nameIds[viewer], nameIds.night);
const reversed = names.map(first => ids[first]).reverse();
const refusals: Array<[string, Record<string, string>]> = [
  ['unreadable', { [key]: '{not json' }],
  ['unknown ids', { [key]: JSON.stringify(['00000000-0000-4000-8000-000000000999']) }],
  ['duplicated ids', { [key]: JSON.stringify([...reversed, reversed[0]]) }],
  ['more ids than the bound', { [key]: JSON.stringify([...reversed, ...Array.from({ length: FEED_ORDER_MAX_IDS }, (_, n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`)]) }],
  ['another night', { [feedOrderKey(nameIds[viewer], nameIds.venue)]: JSON.stringify(reversed) }],
  ['another guest on the same phone', { [feedOrderKey(nameIds.alice, nameIds.night)]: JSON.stringify(reversed) }],
];
for (const [label, stored] of refusals) {
  test(`a stored order that is ${label} is ignored`, async ({ page }) => {
    const room = newRoom();
    const errors = collectErrors(page);
    await mockRoom(page, room, 'en', { viewer, serverOrder: false });
    await page.addInitScript(values => { for (const [name, value] of Object.entries(values)) localStorage.setItem(name, value); }, stored);
    await enter(page, room);
    expect(await feedNames(page)).toEqual(ownOrder(viewer, names));
    expect(errors).toEqual([]);
  });
}

test('with storage blocked, the feed shows the guest order and keeps it across reads and reloads', async ({ page }) => {
  const room = newRoom();
  const errors = collectErrors(page);
  await mockRoom(page, room, 'en', { viewer, serverOrder: false });
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage'] as const) {
      Object.defineProperty(window, name, { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } });
    }
  });
  const feed = await enter(page, room);
  const expected = ownOrder(viewer, names);
  expect(await feedNames(page)).toEqual(expected);
  await refreshRoom(page);
  await expect(feed).toHaveAttribute('aria-busy', 'false');
  expect(await feedNames(page)).toEqual(expected);
  await page.reload();
  await enter(page, room);
  expect(await feedNames(page)).toEqual(expected);
  expect(errors).toEqual([]);
});
