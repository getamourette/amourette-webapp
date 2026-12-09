import { test, expect } from '@playwright/test';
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

  test(`a conversation opened after the night's end says the night is over (${locale})`, async ({ page }) => {
    await mockNameUi(page.context(), nameUiState(), 'alice', locale);
    await page.route('**/rest/v1/matches?*', route => route.fulfill({ json: matchRow(new Date(Date.now() - 60_000).toISOString()) }));
    await page.goto(`/chat/${nameIds.match}`);
    await expect(page.getByRole('heading', { name: s.room.endedTitle, exact: true })).toBeVisible();
    await expect(page.getByText(s.room.endedBody, { exact: true })).toBeVisible();
    await expect(page.getByText(s.chat.closed, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: s.chat.backToRoom, exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: s.room.backHome, exact: true })).toHaveAttribute('href', '/');
    await expect(page.getByRole('link', { name: new RegExp(s.room.instagramTitle) })).toHaveAttribute('href', INSTAGRAM_URL);
    await expectNoTextOverflow(page, 'chat-night-end', locale, []);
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
