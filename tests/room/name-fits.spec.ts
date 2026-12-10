import { test, expect, type Locator, type Page } from '@playwright/test';
import { card, newRoom, openRoom } from '../helpers/room-mock';
import { mockNameUi, nameIds, nameUiState } from '../helpers/name-ui-fixture';
import { FIRST_NAME_MAX_LENGTH } from '../../lib/profile';

// A first name shown large (room card, chat profile) shrinks rather than break
// inside a word: with the phone's largest text size, "Charlie" used to wrap as
// "Charl / ie". A name that already fits keeps its usual size, a hyphenated
// name still wraps at its hyphen, and a single word too long for one line even
// at 32px (the 30-letter maximum) keeps its two lines at 32px, as decided in
// tests/match-chat/chat.spec.ts.

const longest = 'Bartholomew';
const hyphenated = 'Marie-Charlotte';
const maximal = 'Maximilienne'.padEnd(FIRST_NAME_MAX_LENGTH, 'x');

// Text zoom as a phone set to its largest text size applies it: every rem doubles.
async function largeText(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; });
  });
}

const refreshRoom = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('amourette-photo-refresh')));

// Characters before which a rendered line starts, other than after a space or a hyphen.
async function breaksInsideWords(name: Locator) {
  return name.evaluate(el => {
    const node = [...el.childNodes].find(child => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())!;
    const text = node.textContent!;
    const range = document.createRange();
    const inside: string[] = [];
    let top: number | null = null;
    for (let i = 0; i < text.length; i++) {
      range.setStart(node, i); range.setEnd(node, i + 1);
      const rect = range.getClientRects()[0];
      if (!rect || text[i] === ' ') continue;
      if (top !== null && rect.top > top + 2 && !/[\s-]/.test(text[i - 1])) inside.push(`${text.slice(0, i)} / ${text.slice(i)}`);
      top = rect.top;
    }
    return inside;
  });
}

async function roomWithNames(page: Page) {
  const room = newRoom();
  const feed = await openRoom(page, room, 'fr');
  const renamed: Record<string, string> = { Dana: longest, Eve: hyphenated, Bob: maximal };
  await page.context().route('**/rest/v1/rpc/room_candidates', route => route.fulfill({
    json: room.feed.map(first => ({ ...card(first), first_name: renamed[first] ?? first })),
  }));
  await refreshRoom(page);
  await expect(feed.getByTestId('room-profile-name').filter({ hasText: longest })).toHaveCount(1);
  return (name: string) => feed.getByTestId('room-profile-name').filter({ hasText: name });
}

const fontSize = (name: Locator) => name.evaluate(el => getComputedStyle(el).fontSize);
const lines = (name: Locator) => name.evaluate(el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));

async function expectMaximalName(name: Locator) {
  expect(await fontSize(name)).toBe('32px');
  expect(await lines(name)).toBeLessThanOrEqual(2);
}

test('with very large text, names on room cards never break inside a word', async ({ page }) => {
  await largeText(page);
  const name = await roomWithNames(page);
  for (const first of ['Charlie', longest, hyphenated]) {
    expect(await breaksInsideWords(name(first)), first).toEqual([]);
  }
  await expectMaximalName(name(maximal));
});

test('at the usual text size, names keep their size', async ({ page }) => {
  const name = await roomWithNames(page);
  for (const first of ['Charlie', longest, hyphenated]) {
    expect(await fontSize(name(first)), first).toBe('52px');
    expect(await breaksInsideWords(name(first)), first).toEqual([]);
  }
  await expectMaximalName(name(maximal));
});

test('with very large text, the name in the chat profile never breaks inside a word', async ({ page }) => {
  await largeText(page);
  await mockNameUi(page.context(), { ...nameUiState(), name: longest }, 'bob', 'fr');
  await page.goto(`/chat/${nameIds.match}`);
  await expect(page.getByTestId('chat-profile-name')).toHaveText(longest);
  await page.getByTestId('chat-profile-name').click();
  const title = page.getByRole('dialog').getByRole('heading', { name: longest });
  await expect(title).toBeVisible();
  expect(await breaksInsideWords(title)).toEqual([]);
});
