import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mockNameUi, nameUiState } from '../helpers/name-ui-fixture';
import { landingStrings } from '../../lib/landing-strings';
import { INSTAGRAM_URL, t } from '../../lib/strings';

// #603: the landing page sells the next upcoming night. Its booking button is read
// from the data (never a hardcoded night), is on the first screen of a small
// phone, relays the posted link it was opened from, and gives way to the
// waiting ticket and its email form when no night can be booked (#609).
const night = '7f9c1e9a-3b1d-4c55-9a51-2f7d3c1b8e10';
const event = {
  night_id: night, venue_name: 'Amalgam', city: 'Paris', address: '50 rue Léon Frot, Paris 11e', timezone: 'Europe/Paris',
  now: '2026-11-28T18:00:00Z', opens_at: '2026-11-28T17:00:00Z', closes_at: '2026-12-10T18:00:00Z',
  starts_at: '2026-12-10T19:00:00Z', ends_at: '2026-12-10T22:00:00Z', cancellation_deadline: '2026-12-08T19:00:00Z',
  amount_minor: 1000, currency: 'eur', policy_version: 'launch-v1', available: 40, status: 'open',
  walk_ins_possible: false, registration_open: true,
};

type Next = { event: typeof event | null } | 'unavailable';
async function openLanding(context: BrowserContext, page: Page, next: Next, query = '', locale: 'fr' | 'en' = 'fr') {
  await mockNameUi(context, nameUiState(), 'alice', locale);
  await context.addInitScript(value => localStorage.setItem('amourette-locale', value), locale);
  await context.route('**/rest/v1/rpc/get_my_profile', route => route.fulfill({ json: null }));
  const requests: string[] = [];
  await context.route('**/api/launch/next', route => {
    requests.push(route.request().url());
    return next === 'unavailable' ? route.fulfill({ status: 503, json: { error: 'event_unavailable' } }) : route.fulfill({ json: next });
  });
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto(`/${query}`);
  return requests;
}

for (const locale of ['fr', 'en'] as const) {
  test(`booking button opens the next night from the first screen (${locale})`, async ({ context, page }) => {
    const s = landingStrings[locale];
    const requests = await openLanding(context, page, { event }, '?via=instagram', locale);
    const book = page.getByRole('link', { name: s.book, exact: true });
    await expect(book).toHaveCount(1);
    await expect(book).toHaveAttribute('href', `/events/${night}?via=instagram`);
    await expect(page.getByRole('article')).toContainText('Amalgam');
    await expect(page.getByRole('article')).toContainText(locale === 'fr' ? '10 décembre' : 'December 10');
    // Fully visible without scrolling on a 375x600 phone.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const box = (await book.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(600);
    // The page asks for the next night with no parameter of its own.
    expect(requests.map(url => new URL(url).search)).toEqual(['']);

    await book.click();
    await expect(page).toHaveURL(`/events/${night}?via=instagram`);
  });
}

// Decision of 2026-12-10: a night that ends at 00:00 venue time ends at "midnight".
for (const locale of ['fr', 'en'] as const) {
  test(`the ticket says midnight when the night ends at 00:00 venue time (${locale})`, async ({ context, page }) => {
    await openLanding(context, page, { event: { ...event, ends_at: '2026-12-10T23:00:00Z' } }, '', locale);
    await expect(page.getByRole('article')).toContainText(locale === 'fr' ? '20 h à minuit' : '8 pm–midnight');
    // Any other end keeps its time.
    await page.unrouteAll({ behavior: 'wait' });
    await openLanding(context, page, { event }, '', locale);
    await expect(page.getByRole('article')).toContainText(locale === 'fr' ? '20 h à 23 h' : '8 pm–11 pm');
  });
}

test('an unknown, empty or repeated link channel is not relayed', async ({ context, page }) => {
  const s = landingStrings.fr;
  await openLanding(context, page, { event }, '?via=tiktok');
  const book = page.getByRole('link', { name: s.book, exact: true });
  await expect(book).toHaveAttribute('href', `/events/${night}`);
  // `/?via=street` temporarily redirects to Instagram at the HTTP layer, so check
  // extra-parameter dropping with another valid channel while keeping repeated `via` here.
  for (const query of ['?via=Instagram', '?via=', '?via=instagram&via=street', '?via=venue_story&utm_source=story']) {
    await page.goto(`/${query}`);
    await expect(book).toHaveAttribute('href', query.endsWith('story') ? `/events/${night}?via=venue_story` : `/events/${night}`);
  }
});

test('street card QR (/carte) and legacy /?via=street redirect temporarily without caching', async ({ request }) => {
  for (const path of ['/carte', '/carte?utm_source=card', '/?via=street', '/?via=street&utm_source=story']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    expect(response.headers()['location'], path).toBe(INSTAGRAM_URL);
    expect(response.headers()['cache-control'], path).toBe('no-store');
  }
  for (const path of ['/', '/?via=instagram', '/?via=friends', '/?via=Street', '/?via=instagram&via=street', `/events/${night}?via=street`]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
  }
});

test('the four channels added for December 10 are relayed to the night page (#627)', async ({ context, page }) => {
  const s = landingStrings.fr;
  await openLanding(context, page, { event });
  const book = page.getByRole('link', { name: s.book, exact: true });
  for (const via of ['friends', 'luma', 'creator', 'groups']) {
    await page.goto(`/?via=${via}`);
    await expect(book).toHaveAttribute('href', `/events/${night}?via=${via}`);
  }
  await book.click();
  await expect(page).toHaveURL(`/events/${night}?via=groups`);
});

for (const [name, next] of [['no night is open', { event: null }], ['the next night cannot be read', 'unavailable']] as const) {
  test(`the waiting ticket replaces the booking button when ${name}`, async ({ context, page }) => {
    const s = landingStrings.fr;
    await openLanding(context, page, next);
    await expect(page.getByRole('heading', { level: 1, name: s.headline })).toBeVisible();
    await expect(page.getByRole('article', { name: s.soonTitle })).toContainText(s.soonDate);
    await expect(page.locator('a[href^="/events/"]')).toHaveCount(0);
    // #609: the email field and its button sit in the ticket, on the first screen.
    await expect(page.getByLabel(s.emailLabel)).toBeVisible();
    const button = page.getByRole('button', { name: s.notify });
    const box = (await button.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(600);
    await expect(page.getByText(t.fr.landing.waitlistHelp)).toBeVisible();
  });
}

// #609: the announcement email is saved with the landing consent, then the
// ticket is stamped "on the list". An already known address reads differently.
for (const locale of ['fr', 'en'] as const) {
  for (const already of [false, true]) {
    test(`leaving an email stamps the waiting ticket (${locale}, ${already ? 'already listed' : 'new'})`, async ({ context, page }) => {
      const s = landingStrings[locale];
      const bodies: unknown[] = [];
      await context.route('**/api/email/subscribe', route => {
        bodies.push(route.request().postDataJSON());
        return route.fulfill({ json: { alreadySubscribed: already, email: 'guest@example.com' } });
      });
      await openLanding(context, page, { event: null }, '', locale);
      await page.getByLabel(s.emailLabel).fill(' Guest@Example.com ');
      await page.getByRole('button', { name: s.notify }).click();
      await expect(page.getByRole('status')).toHaveText(already ? s.notifyAlready : s.notifyDone);
      await expect(page.getByRole('status')).toBeFocused();
      await expect(page.getByText(s.doneStamp)).toBeVisible();
      await expect(page.getByLabel(s.emailLabel)).toHaveCount(0);
      expect(bodies).toEqual([{ email: 'guest@example.com', locale, source: 'landing' }]);
    });
  }
}

test('an invalid email is refused before any request, and a failed save can be retried', async ({ context, page }) => {
  const s = landingStrings.fr;
  let calls = 0;
  await context.route('**/api/email/subscribe', route => {
    calls += 1;
    return calls === 1 ? route.fulfill({ status: 503, json: { error: 'unavailable' } }) : route.fulfill({ json: { alreadySubscribed: false, email: 'guest@example.com' } });
  });
  await openLanding(context, page, { event: null });
  const field = page.getByLabel(s.emailLabel), button = page.getByRole('button', { name: s.notify });
  await field.fill('guest@');
  await button.click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText(t.fr.landing.waitlistInvalid)).toBeVisible();
  expect(calls).toBe(0);

  await field.fill('guest@example.com');
  await expect(page.getByText(t.fr.landing.waitlistHelp)).toBeVisible();
  await button.click();
  await expect(page.getByText(t.fr.landing.waitlistError)).toBeVisible();
  await expect(page.getByText(s.doneStamp)).toHaveCount(0);
  await button.click();
  await expect(page.getByRole('status')).toHaveText(s.notifyDone);
  expect(calls).toBe(2);
});
