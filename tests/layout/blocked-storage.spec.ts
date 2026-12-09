import { test, expect, type Page } from '@playwright/test';
import { mockRoom, newRoom, openRoom } from '../helpers/room-mock';
import { t } from '../../lib/strings';

// Z6-M2 and Z6-M6 (#493). Safari with "Block All Cookies" throws on the
// storage getter itself: no page may crash on it. A page must declare the
// language it shows, or the browser offers a translation that rewrites text
// under React. And a page that does crash shows Amourette's own way out.

async function blockStorage(page: Page) {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage'] as const) {
      Object.defineProperty(window, name, {
        configurable: true,
        get() { throw new DOMException('The operation is insecure.', 'SecurityError'); },
      });
    }
  });
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return errors;
}

test('with site data blocked, the home page renders instead of crashing', async ({ page }) => {
  await blockStorage(page);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('global-error')).toHaveCount(0);
  await expect(page.getByText('This page couldn’t load')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('when storage keeps an old language but refuses the new one, the choice still applies', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('amourette-locale', 'en');
    Storage.prototype.setItem = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
  });
  const errors = collectErrors(page);
  await page.goto('/');
  // The landing footer's language buttons.
  await expect(page.locator('button[lang="en"][aria-pressed]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('button[lang="fr"][aria-pressed]').click();
  await expect(page.locator('button[lang="fr"][aria-pressed]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  expect(errors).toEqual([]);
});

test('with site data blocked, a room link opens the room', async ({ page }) => {
  const room = newRoom();
  await mockRoom(page, room, 'fr');
  await blockStorage(page);
  const errors = collectErrors(page);
  await page.goto('/v/test-bar');
  // The stored session cannot be read, so the guest signs in again (mocked);
  // the session then lives in memory and the room opens.
  const feed = page.getByTestId('profile-feed');
  await expect(feed.locator('section')).toHaveCount(room.feed.length);
  await expect(feed.getByRole('button', { name: t.fr.room.like, exact: true }).first()).toBeEnabled();
  await expect(page.getByTestId('global-error')).toHaveCount(0);
  await expect(page.getByText('This page couldn’t load')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the room declares the language it shows', async ({ page }) => {
  const feed = await openRoom(page, newRoom(), 'fr');
  await expect(feed.getByRole('button', { name: t.fr.room.like, exact: true }).first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
});

test('a page that crashes shows a way out in Amourette’s words', async ({ page }) => {
  // A real render crash at the root: the language getter throws.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'language', { configurable: true, get() { throw new Error('Synthetic crash'); } });
  });
  await page.goto('/');
  const screen = page.getByTestId('global-error');
  await expect(screen.getByRole('heading', { name: t.en.session.crashTitle })).toBeVisible();
  const reload = page.waitForEvent('framenavigated');
  await screen.getByRole('button', { name: t.en.session.reload }).click();
  await reload;
});
