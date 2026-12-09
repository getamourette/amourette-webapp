import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../lib/database.types';
import sharp from 'sharp';
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';

// #640: a photo already shown tonight opens on the next screen from memory,
// and a replaced or removed photo is never shown again from that memory.

const portrait = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } }).jpeg().toBuffer();

// Widths of every decoded photo painted inside `selector` until `until` appears.
async function widthsUntil(page: Page, selector: string, until: number) {
  const handle = await page.waitForFunction(({ selector, until }) => {
    const seen = ((window as unknown as { __widths?: number[] }).__widths ??= []);
    for (const img of document.querySelectorAll<HTMLImageElement>(`${selector} img`)) {
      if (img.complete && img.naturalWidth > 0 && !seen.includes(img.naturalWidth)) seen.push(img.naturalWidth);
    }
    return seen.includes(until) ? seen : false;
  }, { selector, until }, { polling: 'raf', timeout: 30_000 });
  const widths = await handle.jsonValue() as number[];
  await page.evaluate(() => { delete (window as unknown as { __widths?: number[] }).__widths; });
  return widths;
}

// Holds the page's own 30 s rereads until `resumePolls`, so a step that provokes
// a failure knows that only its own action reread the data.
function holdPolls() {
  const real = window.setInterval;
  window.setInterval = ((handler: TimerHandler, ms?: number, ...rest: unknown[]) => real(
    typeof handler === 'function' && ms === 30_000 ? () => { if (sessionStorage.getItem('polls') === 'on') handler(...rest); } : handler, ms, ...rest,
  )) as typeof window.setInterval;
}
const resumePolls = (page: Page, on: boolean) => page.evaluate(on => { if (on) sessionStorage.setItem('polls', 'on'); else sessionStorage.removeItem('polls'); }, on);

async function enterRoom(page: Page, slug: string) {
  await page.goto(`/v/${slug}`);
  await expect(page.getByTestId('profile-feed').or(page.getByTestId('match-stack')).first()).toBeVisible({ timeout: 30_000 });
}

test('a photo seen tonight reopens without a second download, and never after a replacement or refusal', async ({ data, contextFor, request }) => {
  test.setTimeout(150_000);
  const venue = await data.venue();
  const alice = await data.identity('Alice', 'woman');
  const bob = await data.identity('Bob', 'man', undefined, await portrait(390, 845, '#8d354d'));
  const carl = await data.identity('Carl', 'man', undefined, await portrait(360, 780, '#35648d'));
  await data.checkIn(venue, [alice, bob, carl]);
  await data.match(venue, alice, bob);
  const founder = await data.founder(await data.identity('Founder', undefined, 'password'));
  const reviewer = createClient<Database>(data.env.url, data.env.publishableKey, { global: { headers: { Authorization: `Bearer ${founder.session.access_token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const first = (await data.service.from('profiles').select('photo_url').eq('id', bob.id).single()).data!.photo_url!;
  const carlPath = (await data.service.from('profiles').select('photo_url').eq('id', carl.id).single()).data!.photo_url!;

  const context = await contextFor(alice);
  await context.addInitScript(() => { try { localStorage.setItem('amourette-room-hint-dismissed', '1'); } catch { /* opaque origin */ } });
  await context.addInitScript(holdPolls);
  const page = await context.newPage();
  const downloads: string[] = [];
  page.on('request', request => { if (request.url().includes('/storage/v1/object/')) downloads.push(new URL(request.url()).pathname); });
  const downloadsOf = (path: string) => downloads.filter(url => url.endsWith(path)).length;
  // Carl's downloads fail for real until the network comes back: a failure is not remembered.
  let carlOffline = true, carlFailures = 0;
  await page.route(`**/storage/v1/object/**/${carlPath}*`, route => carlOffline ? (carlFailures++, route.abort('connectionreset')) : route.continue());

  const chatLink = page.getByRole('link', { name: 'Open conversation with Bob' });
  const header = '[data-testid=chat-profile-open]';
  const sheet = '[data-testid=chat-profile-dialog]';

  await test.step('the room shows the match photo once', async () => {
    await enterRoom(page, venue.slug);
    await expect(chatLink.locator('img')).toHaveJSProperty('naturalWidth', 390, { timeout: 30_000 });
    expect(downloadsOf(first)).toBe(1);
  });

  await test.step('a failed download shows the placeholder, then a retry downloads it again', async () => {
    const card = page.getByTestId('profile-feed').locator('section').filter({ has: page.getByRole('heading', { name: 'Carl', exact: true }) });
    await expect(card.locator('span[role=img][aria-label="Carl"]')).toBeVisible();
    await expect(card.locator('img[alt="Carl"]')).toHaveCount(0);
    expect(carlFailures).toBeGreaterThan(0);
    // Alice's own arrival still rereads photos for a moment: wait until it is over.
    let seen = -1;
    await expect.poll(() => { const before = seen; seen = downloadsOf(carlPath); return seen === before; }, { intervals: [2500], timeout: 30_000 }).toBe(true);
    // The network comes back. The page's periodic rereads are held and nobody
    // signals Alice any more: nothing asks for the photo again by itself.
    carlOffline = false;
    const asked = downloadsOf(carlPath);
    await page.waitForTimeout(1500);
    expect(downloadsOf(carlPath)).toBe(asked);
    // Only this recovery event does.
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    // The retry first rereads the participant revision, a database round trip.
    await expect(card.locator('img[alt="Carl"]')).toHaveJSProperty('naturalWidth', 360, { timeout: 30_000 });
    // A failure is not remembered: the photo was asked for again after it.
    expect(downloadsOf(carlPath)).toBeGreaterThan(carlFailures);
    await resumePolls(page, true);
  });

  await test.step('the chat header, the profile sheet and the room again reuse it', async () => {
    await chatLink.click();
    await expect(page.locator(`${header} img`)).toHaveJSProperty('naturalWidth', 390);
    await page.locator(header).click();
    await expect(page.locator(`${sheet} img`)).toHaveJSProperty('naturalWidth', 390);
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Back to tonight' }).first().click();
    await expect(chatLink.locator('img')).toHaveJSProperty('naturalWidth', 390);
    expect(downloadsOf(first)).toBe(1);
  });

  await test.step('a replaced photo is shown, never the remembered one', async () => {
    // Bob sends a new photo through the real route and a founder approves it.
    const revision = (await data.service.from('photo_state').select('revision').eq('profile_id', bob.id).single()).data!.revision;
    const sent = await request.post('/api/profile-photo', {
      headers: { Authorization: `Bearer ${bob.session.access_token}` },
      multipart: { revision: String(revision), photo: { name: 'new.jpg', mimeType: 'image/jpeg', buffer: await portrait(400, 800, '#d4af70') } },
    });
    expect(sent.ok(), await sent.text()).toBe(true);
    const pending = (await data.service.from('photo_state').select('pending_id, revision').eq('profile_id', bob.id).single()).data!;
    expect((await reviewer.rpc('decide_profile_photo', { p_owner: bob.id, p_version: pending.pending_id!, p_expected_revision: pending.revision, p_action: 'approved' })).error).toBeNull();
    await expect(chatLink.locator('img')).toHaveJSProperty('naturalWidth', 400);
    await chatLink.click();
    expect(await widthsUntil(page, header, 400)).toEqual([400]);
    await page.locator(header).click();
    expect(await widthsUntil(page, sheet, 400)).toEqual([400]);
    await page.keyboard.press('Escape');
    expect(downloadsOf(first)).toBe(1);
  });

  await test.step('a refused photo is not shown again from memory', async () => {
    // The API stops answering: the phone still hears that something changed
    // but can read neither its participant revision nor the chat's own data,
    // so nothing but the photo memory decides what a new screen shows.
    await resumePolls(page, false);
    let revisionDown = true, revisionAttempts = 0;
    await page.route('**/rest/v1/**', route => {
      if (!revisionDown) return route.continue();
      if (route.request().url().includes('/rpc/my_participant_revision')) revisionAttempts++;
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"unavailable"}' });
    });
    // A founder refuses the photo Bob now shows.
    const current = (await data.service.from('photo_state').select('displayed_id, revision').eq('profile_id', bob.id).single()).data!;
    expect((await reviewer.rpc('decide_profile_photo', { p_owner: bob.id, p_version: current.displayed_id!, p_expected_revision: current.revision, p_action: 'rejected', p_reason: 'face_unclear' })).error).toBeNull();
    // The signal arrived and the revision read failed.
    await expect.poll(() => revisionAttempts, { timeout: 30_000 }).toBeGreaterThan(0);
    // A screen opened now asks the server instead of trusting memory, and
    // shows no photo while the server cannot answer.
    await page.locator(header).click();
    await expect(page.locator(sheet)).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.locator(`${sheet} img`)).toHaveCount(0);
    await page.keyboard.press('Escape');
    // The API answers again: the photo leaves every screen.
    revisionDown = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await resumePolls(page, true);
    await expect(page.locator(`${header} img`)).toHaveCount(0, { timeout: 30_000 });
    await page.getByRole('link', { name: 'Back to tonight' }).first().click();
    await expect(chatLink).toBeVisible();
    await expect(chatLink.locator('img')).toHaveCount(0);
    await chatLink.click();
    await expect(page.getByTestId('chat-input')).toBeVisible();
    await page.locator(header).click();
    await expect(page.locator(sheet)).toBeVisible();
    // Give any remembered image the time it would need to be painted.
    await page.waitForTimeout(1000);
    await expect(page.locator(`${header} img, ${sheet} img`)).toHaveCount(0);
  });
});

test('a card swiped onto while another photo downloads starts its own download at once', async ({ data, contextFor }) => {
  test.setTimeout(120_000);
  const venue = await data.venue();
  const alice = await data.identity('Alice', 'woman');
  const bob = await data.identity('Bob', 'man', undefined, await portrait(390, 845, '#8d354d'));
  const carl = await data.identity('Carl', 'man', undefined, await portrait(360, 780, '#35648d'));
  await data.checkIn(venue, [alice, bob, carl]);
  const paths = [bob, carl].map(async person => (await data.service.from('profiles').select('photo_url').eq('id', person.id).single()).data!.photo_url!);
  const [bobPath, carlPath] = await Promise.all(paths);
  const context = await contextFor(alice);
  await context.addInitScript(() => { try { localStorage.setItem('amourette-room-hint-dismissed', '1'); } catch { /* opaque origin */ } });
  const page = await context.newPage();
  // A slow network: Storage answers nothing until released, so the first
  // card's photo is still downloading when the guest swipes.
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const asked: string[] = [];
  await page.route('**/storage/v1/object/**', async route => {
    asked.push(new URL(route.request().url()).pathname);
    await held;
    await route.continue().catch(() => undefined);
  });
  const askedFor = (path: string) => asked.some(url => url.endsWith(path));
  await enterRoom(page, venue.slug);
  await expect.poll(() => askedFor(bobPath) || askedFor(carlPath), { timeout: 30_000 }).toBe(true);
  const next = askedFor(bobPath) ? carlPath : bobPath;
  // The card below waits its turn while the photo on screen downloads.
  await page.waitForTimeout(1500);
  expect(askedFor(next)).toBe(false);
  // Swiped onto, it is on screen: its photo starts without waiting.
  const feed = page.getByTestId('profile-feed');
  await feed.evaluate(element => element.scrollBy(0, element.clientHeight));
  await expect.poll(() => askedFor(next), { timeout: 10_000 }).toBe(true);
  release();
  await expect(feed.locator('img[alt="Bob"]')).toHaveJSProperty('naturalWidth', 390, { timeout: 30_000 });
  await expect(feed.locator('img[alt="Carl"]')).toHaveJSProperty('naturalWidth', 360, { timeout: 30_000 });
});

test('after sending a new photo, the editor keeps it on screen until the stored one is ready', async ({ data, contextFor }) => {
  test.setTimeout(120_000);
  const alice = await data.identity('Alice', 'woman', undefined, await portrait(390, 845, '#8d354d'));
  const page = await (await contextFor(alice)).newPage();
  await page.goto('/profile?edit=1');
  const picker = page.getByTestId('photo-picker');
  await expect(picker.locator('img')).toHaveJSProperty('complete', true);
  await picker.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Next', exact: true })).toBeEnabled({ timeout: 30_000 });
  await dialog.locator('input[type=file]').setInputFiles({ name: 'new.jpg', mimeType: 'image/jpeg', buffer: await portrait(900, 1600, '#d4af70') });
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const preview = await picker.locator('img').getAttribute('src');
  // A slow network: the stored photo takes 1.5 s to arrive.
  await page.route('**/storage/v1/object/**/profile-photos/**', async route => {
    await new Promise(resolve => setTimeout(resolve, 1500));
    await route.continue();
  });
  // Record every frame in which the picker shows no photo.
  await page.evaluate(() => {
    const state = { empty: 0 };
    (window as unknown as { __picker: typeof state }).__picker = state;
    const tick = () => {
      if (!document.querySelector('[data-testid=photo-picker] img')) state.empty++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByRole('button', { name: 'Send this photo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Send this photo', exact: true })).toHaveCount(0, { timeout: 60_000 });
  await expect(picker.locator('img')).not.toHaveAttribute('src', preview!, { timeout: 30_000 });
  await expect(picker.locator('img')).toHaveJSProperty('complete', true);
  expect(await page.evaluate(() => (window as unknown as { __picker: { empty: number } }).__picker.empty)).toBe(0);

  // Cancelling that submission brings back the photo shown before: the kept
  // preview of the cancelled photo is never shown in its place, even while the
  // previous photo is still downloading.
  await page.evaluate(preview => {
    const state = { stale: 0 };
    (window as unknown as { __cancelled: typeof state }).__cancelled = state;
    const tick = () => {
      if (document.querySelector(`[data-testid=photo-picker] img[src="${preview}"]`)) state.stale++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, preview!);
  await page.getByRole('button', { name: 'Cancel submission', exact: true }).click();
  await expect(picker.locator('img')).toHaveJSProperty('naturalWidth', 390, { timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as { __cancelled: { stale: number } }).__cancelled.stale)).toBe(0);
});
