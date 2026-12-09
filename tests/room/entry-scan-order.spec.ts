import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';

// #640: the room entry sends the venue scan while it reads the night. The scan
// still settles before the entry goes anywhere: before check-in, so the night
// report keeps scan before arrival, and before a first-time guest is sent to
// onboarding, so that scan is not lost to the redirect.

// Holds the scan request until `release`, and records every RPC the page sends
// and every one that finished, in order.
async function holdScan(page: Page) {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const events: string[] = [];
  const rpc = (url: string) => url.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1];
  page.on('request', request => { const name = rpc(request.url()); if (name) events.push(`sent ${name}`); });
  page.on('requestfinished', request => { const name = rpc(request.url()); if (name) events.push(`done ${name}`); });
  await page.route('**/rest/v1/rpc/record_venue_scan', async route => { await held; await route.continue(); });
  return { events, release };
}

test('the night is read while the scan is out, and check-in waits for the scan', async ({ data, contextFor }) => {
  test.setTimeout(90_000);
  const venue = await data.venue();
  const alice = await data.identity('Alice', 'woman');
  const page = await (await contextFor(alice)).newPage();
  const { events, release } = await holdScan(page);
  await page.goto(`/v/${venue.slug}`);
  await expect.poll(() => events.includes('sent record_venue_scan'), { timeout: 30_000 }).toBe(true);
  // One round trip instead of two: the night is asked for without waiting for the scan.
  await expect.poll(() => events.includes('sent venue_night_state'), { timeout: 5_000 }).toBe(true);
  // The scan has not answered: nobody is checked in.
  await page.waitForTimeout(2500);
  expect(events).not.toContain('sent check_in');
  expect(events).not.toContain('done record_venue_scan');
  release();
  await expect(page.getByRole('button', { name: 'Night options' })).toBeVisible({ timeout: 30_000 });
  expect(events).toContain('sent check_in');
  expect(events.indexOf('done record_venue_scan')).toBeGreaterThanOrEqual(0);
  expect(events.indexOf('done record_venue_scan')).toBeLessThan(events.indexOf('sent check_in'));
});

test('a first-time guest is sent to onboarding only once their scan is recorded', async ({ data, contextFor }) => {
  test.setTimeout(90_000);
  const venue = await data.venue();
  // Signed in, but no profile yet: the room sends this guest to onboarding.
  const guest = await data.identity('Guest', undefined, 'anonymous');
  const page = await (await contextFor(guest)).newPage();
  const { events, release } = await holdScan(page);
  const scanned = page.waitForResponse(response => response.url().includes('/rpc/record_venue_scan'), { timeout: 60_000 });
  await page.goto(`/v/${venue.slug}`);
  await expect.poll(() => events.includes('done venue_night_state'), { timeout: 30_000 }).toBe(true);
  // The scan has not answered: the guest is still on the venue page, so the
  // redirect cannot cancel it.
  await page.waitForTimeout(2500);
  expect(new URL(page.url()).pathname).toBe(`/v/${venue.slug}`);
  release();
  expect((await scanned).ok()).toBe(true);
  await expect(page).toHaveURL(new RegExp(`/profile\\?venue=${venue.slug}$`), { timeout: 30_000 });
});
