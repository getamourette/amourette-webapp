import { test, expect, type Page } from '@playwright/test';
import { mockNameUi, nameIds, nameUiState } from '../helpers/name-ui-fixture';
import { card, newRoom, openRoom } from '../helpers/room-mock';
import { t } from '../../lib/strings';

// Z6-M9 (#493) and #543 point 6: with very large text the match reveal keeps
// both exits reachable and the room menu stays on screen; a hyphenated first
// name wraps at its hyphen, never inside a word; and a chat error never moves
// the field the participant is typing in.

const fr = t.fr;

// Text zoom as a phone set to its largest text size applies it: every rem doubles.
async function largeText(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; });
  });
}

// What a swipe does: scroll the nearest ancestor the user is allowed to scroll
// (overflow auto or scroll) to its end. Mobile WebKit has no wheel in
// Playwright, and a programmatic scroll on an overflow-hidden box would prove
// nothing, so only a user-scrollable container counts.
async function swipeToEnd(locator: import('@playwright/test').Locator) {
  const scrolled = await locator.evaluate(el => {
    for (let node = el.parentElement; node; node = node.parentElement) {
      const { overflowY } = getComputedStyle(node);
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
        node.scrollTop = node.scrollHeight;
        return true;
      }
    }
    return false;
  });
  expect(scrolled, 'a container the user can scroll').toBe(true);
}

const refreshRoom = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));

test('with very large text, the match reveal scrolls to its exits', async ({ page }) => {
  await largeText(page);
  const feed = await openRoom(page, newRoom(), 'fr');
  await feed.locator('section').first().getByRole('button', { name: fr.room.like, exact: true }).click();
  const title = page.getByRole('heading', { name: fr.room.matchTitle, exact: true });
  await expect(title).toBeVisible();
  // The title fits the screen width instead of running off both edges.
  const titleBox = (await title.boundingBox())!;
  expect(titleBox.x).toBeGreaterThanOrEqual(0);
  expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  // Swipe to the end of the reveal, then tap where "Back to tonight" is drawn.
  const back = page.getByRole('button', { name: fr.room.matchDismiss, exact: true });
  await swipeToEnd(back);
  await expect(back).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('link', { name: fr.room.openChat, exact: true })).toBeInViewport({ ratio: 1 });
  const box = (await back.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('heading', { name: fr.room.matchTitle, exact: true })).toHaveCount(0);
});

test('with very large text, the room menu stays inside the screen and scrolls', async ({ page }) => {
  await largeText(page);
  await openRoom(page, newRoom(), 'fr');
  await page.getByRole('button', { name: fr.room.roomActions, exact: true }).click();
  const menu = page.locator('#room-overflow-menu');
  await expect(menu).toBeVisible();
  const viewport = page.viewportSize()!;
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  // Its last action is reachable by scrolling the menu itself.
  const last = menu.getByRole('button').last();
  await swipeToEnd(last);
  await expect(last).toBeInViewport({ ratio: 1 });
});

// Indexes in `text` where a new rendered line starts.
async function lineStarts(page: Page, testId: string) {
  return page.getByTestId(testId).first().evaluate(el => {
    const node = [...el.childNodes].find(child => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())!;
    const range = document.createRange();
    const starts: number[] = [];
    let top: number | null = null;
    for (let i = 0; i < node.textContent!.length; i++) {
      range.setStart(node, i); range.setEnd(node, i + 1);
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      if (top !== null && rect.top > top + 2) starts.push(i);
      top = rect.top;
    }
    return { text: node.textContent!, starts };
  });
}

test('a hyphenated first name wraps at its hyphen, not inside a word', async ({ page }) => {
  const room = newRoom();
  const feed = await openRoom(page, room, 'fr');
  await page.context().route('**/rest/v1/rpc/room_candidates', route => route.fulfill({
    json: room.feed.map(first => first === 'Bob' ? { ...card('Bob'), first_name: 'Marie-Charlotte' } : card(first)),
  }));
  await refreshRoom(page);
  await expect(feed.getByText('Marie-Charlotte', { exact: true })).toBeVisible();
  const { text, starts } = await lineStarts(page, 'room-profile-name');
  expect(text).toBe('Marie-Charlotte');
  expect(starts.length).toBeGreaterThan(0);
  for (const start of starts) expect(text[start - 1]).toBe('-');
});

test('a chat error appears without moving the field being typed in', async ({ page }) => {
  await mockNameUi(page.context(), nameUiState(), 'alice', 'fr');
  await page.goto(`/chat/${nameIds.match}`);
  const input = page.getByTestId('chat-input');
  await expect(input).toBeVisible();
  await input.fill('a'.repeat(2001));
  const before = (await input.boundingBox())!;
  await input.press('Enter');
  await expect(page.getByText(fr.chat.messageInvalid, { exact: true })).toBeVisible();
  await expect(input).toBeFocused();
  const after = (await input.boundingBox())!;
  expect(Math.round(after.y)).toBe(Math.round(before.y));
});
