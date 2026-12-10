import { test, expect, type Page } from '@playwright/test';
import { mockNameUi, nameIds, nameUiState } from '../helpers/name-ui-fixture';
import { expectNoTextOverflow } from '../helpers/text-overflow';
import { INSTAGRAM_URL, t } from '../../lib/strings';

// Guest journey audit, 2026-12-09: at closing time every open conversation
// said "This conversation is no longer available" in the error colour, with a
// button back to a night that was over. The end of the night is not an error.
// A block still closes the chat with the neutral message: participant-invalidation.spec.ts.
const matchRow = (expiresAt: string) => ({
  id: nameIds.match, profile_a: nameIds.alice, profile_b: nameIds.bob, venue_id: nameIds.venue,
  venue_night_id: nameIds.night, expires_at: expiresAt, venues: { name: 'Test bar', city: 'Paris', slug: 'test-bar', timezone: 'Europe/Paris' },
});

for (const locale of ['fr', 'en'] as const) {
  const s = t[locale];

  const expectNightOver = async (page: Page) => {
    await expect(page.getByRole('heading', { name: s.room.endedTitle, exact: true })).toBeVisible();
    await expect(page.getByText(s.room.endedBody, { exact: true })).toBeVisible();
    await expect(page.getByText(s.chat.closed, { exact: true })).toHaveCount(0);
    await expect(page.getByText(s.chat.unavailable, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: s.chat.backToRoom, exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: s.room.backHome, exact: true })).toHaveAttribute('href', '/');
    await expect(page.getByRole('link', { name: new RegExp(s.room.instagramTitle) })).toHaveAttribute('href', INSTAGRAM_URL);
  };

  // What production answers after closing time: the access rules of `matches`
  // no longer return the row (`private.is_live_venue_night`), so the reload gets
  // no match at all. The tab remembers the end time of the conversation it opened.
  test(`a conversation reloaded after the night's end says the night is over (${locale})`, async ({ page }) => {
    await mockNameUi(page.context(), nameUiState(), 'alice', locale);
    let over = false;
    await page.route('**/rest/v1/matches?*', route => {
      if (!over) return route.fulfill({ json: matchRow(new Date(Date.now() + 30_000).toISOString()) });
      return route.request().headers().accept?.includes('object+json')
        ? route.fulfill({ status: 406, json: { code: 'PGRST116', details: 'The result contains 0 rows', hint: null, message: 'Cannot coerce the result to a single JSON object' } })
        : route.fulfill({ json: [] });
    });
    await page.goto(`/chat/${nameIds.match}`);
    await expect(page.getByTestId('chat-input')).toBeVisible();
    over = true;
    await page.reload();
    await expectNightOver(page);
    await expectNoTextOverflow(page, 'chat-night-end', locale, []);
  });

  // A match still returned although its end time has passed on this phone: a
  // request that raced the closing, or a phone clock that runs ahead.
  test(`a conversation whose end time has passed on this phone says the night is over (${locale})`, async ({ page }) => {
    await mockNameUi(page.context(), nameUiState(), 'alice', locale);
    await page.route('**/rest/v1/matches?*', route => route.fulfill({ json: matchRow(new Date(Date.now() - 60_000).toISOString()) }));
    await page.goto(`/chat/${nameIds.match}`);
    await expectNightOver(page);
  });

  test(`an open conversation says the night is over when the night ends (${locale})`, async ({ page }) => {
    await mockNameUi(page.context(), nameUiState(), 'alice', locale);
    // The server ends the night while this phone's clock still shows 30 seconds
    // to go: the chat opens, then the server stops answering.
    const expiresAt = new Date(Date.now() + 30_000).toISOString();
    await page.route('**/rest/v1/matches?*', route => route.fulfill({ json: matchRow(expiresAt) }));
    let over = false;
    await page.route('**/rest/v1/rpc/chat_partner_state', route => over ? route.fulfill({ json: null }) : route.fallback());
    await page.goto(`/chat/${nameIds.match}`);
    await expect(page.getByTestId('chat-input')).toBeVisible();
    over = true;
    await page.evaluate(() => window.dispatchEvent(new Event('amourette-participant-refresh')));
    await expect(page.getByRole('heading', { name: s.room.endedTitle, exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(s.chat.closed, { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('chat-input')).toHaveCount(0);
  });
}

// Without a conversation opened in this tab there is nothing to tell the end of
// the night from a block: the neutral refusal stays.
test('a conversation never opened in this tab keeps the neutral refusal when no match comes back', async ({ page }) => {
  await mockNameUi(page.context(), nameUiState(), 'alice', 'en');
  await page.route('**/rest/v1/matches?*', route => route.request().headers().accept?.includes('object+json')
    ? route.fulfill({ status: 406, json: { code: 'PGRST116', details: 'The result contains 0 rows', hint: null, message: 'Cannot coerce the result to a single JSON object' } })
    : route.fulfill({ json: [] }));
  await page.context().addInitScript(key => sessionStorage.setItem(key, 'not a date'), `amourette-chat-night-end:${nameIds.match}:v1`);
  await page.goto(`/chat/${nameIds.match}`);
  await expect(page.getByText(t.en.chat.unavailable, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: t.en.room.endedTitle, exact: true })).toHaveCount(0);
});
