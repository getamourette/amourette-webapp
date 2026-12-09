import { test, expect, type Page } from '@playwright/test';
import { newRoom, openRoom, type Room } from '../helpers/room-mock';
import { t } from '../../lib/strings';

// The "someone just arrived" pill sits under the room header and the match row,
// never on top of the live count, whatever height the header takes (a match
// row, very large text). It used to float at a fixed offset from the top.

type Locale = 'en' | 'fr';

const refreshRoom = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));

// Text zoom as a phone set to its largest text size applies it: every rem doubles.
async function largeText(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; });
  });
}

async function showArrival(page: Page, room: Room, locale: Locale) {
  const everyone = [...room.feed];
  room.feed = everyone.filter(first => first !== 'Dana');
  await openRoom(page, room, locale);
  // A match opens its reveal first; the participant goes back to the room.
  if (room.matchedWith) await page.getByRole('button', { name: t[locale].room.matchDismiss, exact: true }).click();
  room.feed = everyone;
  await refreshRoom(page);
  const pill = page.getByRole('button', { name: t[locale].room.newArrivalCue, exact: true });
  await expect(pill).toBeVisible();
  return pill;
}

async function expectBelowHeader(page: Page, pill: import('@playwright/test').Locator) {
  const box = await pill.boundingBox();
  if (!box) throw new Error('The arrival pill has no box');
  const above = [page.getByTestId('room-live-count'), page.getByTestId('match-stack')];
  for (const element of above) {
    if (!(await element.isVisible())) continue;
    const other = await element.boundingBox();
    if (!other) continue;
    expect(box.y, `pill top under ${await element.getAttribute('data-testid')}`).toBeGreaterThanOrEqual(other.y + other.height);
  }
  const width = page.viewportSize()?.width ?? 0;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
}

for (const locale of ['fr', 'en'] as const) {
  test(`${locale}: the arrival pill stays under the live count`, async ({ page }) => {
    const pill = await showArrival(page, newRoom(), locale);
    await expectBelowHeader(page, pill);
  });

  test(`${locale}: the arrival pill stays under the match row`, async ({ page }) => {
    const room = newRoom();
    room.matchedWith = 'Bob';
    room.feed = room.feed.filter(first => first !== 'Bob');
    const pill = await showArrival(page, room, locale);
    await expect(page.getByTestId('match-stack')).toBeVisible();
    await expectBelowHeader(page, pill);
  });

  test(`${locale}: with very large text, the arrival pill stays under the header`, async ({ page }) => {
    await largeText(page);
    const room = newRoom();
    room.matchedWith = 'Bob';
    room.feed = room.feed.filter(first => first !== 'Bob');
    const pill = await showArrival(page, room, locale);
    await expectBelowHeader(page, pill);
  });
}
