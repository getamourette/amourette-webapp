import { test, expect } from '@playwright/test';
import { card, ids, mockRoom, names, newRoom } from '../helpers/room-mock';
import { nameIds } from '../helpers/name-ui-fixture';
import { feedSeed, shuffledFeed } from '../../lib/empty-room';

// On arrival the room starts the photo of the first card the guest will see,
// and only that one (#640): the first card of the guest's own order
// (feedOrder), not of the server's check-in order. Starting another one would
// share a slow network with the photo on screen. Before this spec, the case
// was only reached by chance in tests/room/photo-cache.spec.ts, whose two real
// guests get either order: it passed or failed depending on their random ids.

test('on arrival only the photo of the card on screen is requested, in the guest order', async ({ page }) => {
  const viewer = 'bob' as const;
  const order = shuffledFeed(names.map(first => ({ id: ids[first] })), feedSeed(nameIds[viewer], nameIds.night)).map(row => row.id);
  // The case that matters: this guest's first card is not the server's first.
  expect(order[0]).not.toBe(ids[names[0]]);

  const room = newRoom();
  await mockRoom(page, room, 'en', { viewer, serverOrder: false });
  // Every card has a stored photo, and a slow network: Storage answers
  // nothing while we look, so the first download is still running.
  const photo = (id: string) => `${id}/${id}.jpg`;
  await page.context().route('**/rest/v1/rpc/room_candidates', route => route.fulfill({ json: room.feed.map(first => ({ ...card(first), photo_url: photo(ids[first]) })) }));
  await page.context().route('**/rest/v1/rpc/profile_photo_presentation', route =>
    route.fulfill({ json: { source: photo((route.request().postDataJSON() as { p_profile: string }).p_profile) } }));
  const downloads: string[] = [];
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.context().route('**/storage/v1/object/**', async route => {
    downloads.push(new URL(route.request().url()).pathname);
    await held;
    await route.abort().catch(() => undefined);
  });
  const downloaded = (id: string) => downloads.some(path => path.endsWith(photo(id)));

  await page.goto('/v/test-bar');
  const feed = page.getByTestId('profile-feed');
  await expect(feed.locator('section')).toHaveCount(names.length);
  await expect(feed.getByTestId('room-profile-name').first()).toHaveText(names[Object.values(ids).indexOf(order[0])]);
  await expect.poll(() => downloaded(order[0])).toBe(true);
  // Give a wrong prefetch the time it would need to go out.
  await page.waitForTimeout(1500);
  expect(names.map(first => ids[first]).filter(downloaded)).toEqual([order[0]]);
  release();
});
