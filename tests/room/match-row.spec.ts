import { test, expect, type Page } from '@playwright/test';
import { ids, night, now, newRoom, openRoom } from '../helpers/room-mock';
import { nameIds } from '../helpers/name-ui-fixture';
import { t } from '../../lib/strings';

// Two matches above the feed: who comes first, what the badges say, and how the
// row opens and closes around a swipe.
const s = t.en.room;
const matchOf = { Bob: nameIds.match, Dana: nameIds.secondMatch };
const minutesAgo = (minutes: number) => new Date(Date.parse(now) - minutes * 60_000).toISOString();

async function openWithTwoMatches(page: Page, messages: Array<{ from: keyof typeof matchOf; minutes: number }>) {
  const feed = await openRoom(page, newRoom());
  await page.context().route('**/rest/v1/matches?*', route => route.fulfill({ json: (['Bob', 'Dana'] as const).map((name, index) => ({
    id: matchOf[name], profile_a: nameIds.alice, profile_b: ids[name], expires_at: night.closes_at, created_at: minutesAgo(60 + index),
  })) }));
  await page.context().route('**/rest/v1/messages?*', route => route.fulfill({ json: messages.map(({ from, minutes }, index) => ({
    id: `00000000-0000-4000-8000-0000000009${String(index).padStart(2, '0')}`, match_id: matchOf[from], sender_id: ids[from], created_at: minutesAgo(minutes),
  })) }));
  await page.evaluate(ids => {
    localStorage.setItem('amourette-revealed-matches:00000000-0000-4000-8000-000000000001', JSON.stringify(ids));
  }, Object.values(matchOf));
  await page.reload();
  await expect(feed.locator('section')).toHaveCount(2);
  return feed;
}

test('the match row opens on a tap, puts unread conversations first, and folds when the guest goes back to the feed', async ({ page }) => {
  const feed = await openWithTwoMatches(page, [{ from: 'Bob', minutes: 5 }, { from: 'Dana', minutes: 9 }, { from: 'Dana', minutes: 8 }]);
  const pill = page.getByRole('button', { name: s.matchesCount(2), exact: true });
  await expect(pill).toContainText('3');
  await pill.click();
  const strip = page.getByTestId('match-strip');
  const links = strip.getByRole('link');
  // Both are unread: the latest message comes first.
  await expect(links).toHaveText([/1\s*Bob/, /2\s*Dana/]);
  // A press inside the strip keeps it open.
  await strip.dispatchEvent('pointerdown');
  await expect(strip).toBeVisible();
  // Bob's conversation was read on this phone: Dana's, unread, moves first.
  await page.evaluate(([key, at]) => localStorage.setItem(key, at), [`amourette-chat-read:${matchOf.Bob}`, now] as const);
  await page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));
  await expect(links).toHaveText([/2\s*Dana/, /^Bob$/]);
  // The press that folds the strip also reaches the card under it.
  await feed.locator('section').first().click({ position: { x: 60, y: 400 } });
  await expect(strip).toHaveCount(0);
  await expect(pill).toContainText('2');
});
