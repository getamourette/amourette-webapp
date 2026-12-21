import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { test, expect, type Page } from '@playwright/test';
import { mockPhotoOnboarding } from '../helpers/photo-onboarding-ui';
import { t } from '../../lib/strings';
import { PHOTO_SAVE_TIMEOUT_MS, PHOTO_TICKET_TIMEOUT_MS, photoUploadTimeoutMs } from '../../lib/photo-upload';

// Door onboarding failures (#485). The backend is stubbed, no shared users.
const userId = '00000000-0000-4000-8000-000000000181';
const venue = 'door-test';
const s = t.en.profile;

async function stubBackend(page: Page, profile: () => boolean) {
  await mockPhotoOnboarding(page.context());
  await page.route('**/rest/v1/rpc/venue_by_slug*', route => route.fulfill({ json: [{ id: '00000000-0000-4000-8000-000000000485', name: 'Door bar', slug: venue, city: 'Paris' }] }));
  await page.route('**/rest/v1/profiles?*', route => route.fulfill({ json: profile() ? [{ id: userId }] : [] }));
  let permissions = 0;
  await page.route('**/api/profile-photo/upload', route => {
    permissions++;
    return route.fulfill({ json: { path: `${userId}/door.png`, token: 'test-token', ticket: 'door-ticket' } });
  });
  await page.route('**/storage/v1/object/upload/sign/profile-photo-staging/**', route => route.fulfill({ json: { Key: 'staged' } }));
  return { permissions: () => permissions };
}

async function reachConfirmation(page: Page) {
  await page.goto(`/profile?venue=${venue}`);
  await page.getByPlaceholder('First name', { exact: true }).fill('Door');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'portrait.png', mimeType: 'image/png', buffer: await sharp('public/test-profiles/portrait-1.svg').png().toBuffer(),
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByRole('group', { name: 'I am', exact: true }).getByRole('button', { name: 'Woman', exact: true }).click();
  await page.getByRole('group', { name: 'I’d like to meet', exact: true }).getByRole('button', { name: 'Man', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: t.en.profile.onb.skip, exact: true }).click();
  const confirmation = page.getByTestId('onboarding-confirmation');
  for (const checkbox of await confirmation.getByRole('checkbox').all()) await checkbox.check();
  return confirmation.getByRole('button', { name: s.save, exact: true });
}

test('a busy photo converter is retried with a status, without uploading the photo again', async ({ page }) => {
  const backend = await stubBackend(page, () => false);
  const saves: unknown[] = [];
  await page.route('**/api/profile-photo', route => {
    saves.push(route.request().postDataJSON());
    return saves.length === 1
      ? route.fulfill({ status: 503, json: { error: 'converter_busy' } })
      : route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000999' } });
  });
  const join = await reachConfirmation(page);
  await join.click();
  await expect(page.getByText(s.photoBusyRetrying, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/v/${venue}$`));
  expect(saves).toEqual([{ ticket: 'door-ticket' }, { ticket: 'door-ticket' }]);
  expect(backend.permissions()).toBe(1);
});

test('a converter still busy after every retry says so and leaves Join usable', async ({ page }) => {
  await stubBackend(page, () => false);
  let saves = 0;
  await page.route('**/api/profile-photo', route => { saves++; return route.fulfill({ status: 503, json: { error: 'converter_busy' } }); });
  const join = await reachConfirmation(page);
  await join.click();
  // Three pauses of 2, 4 and 8 seconds, then the final answer.
  await expect(page.getByText(s.photoBusy, { exact: true })).toBeVisible({ timeout: 20_000 });
  expect(saves).toBe(4);
  await expect(join).toBeEnabled();
  await expect(page).toHaveURL(/\/profile/);
});

test('a save whose answer was lost after the profile was created lands the guest in the room', async ({ page }) => {
  let created = false;
  await stubBackend(page, () => created);
  let saves = 0;
  await page.route('**/api/profile-photo', route => {
    saves++;
    // The server commits, then the phone loses the answer.
    if (saves === 1) { created = true; return route.abort('connectionreset'); }
    return route.fulfill({ status: 409, json: {} });
  });
  const join = await reachConfirmation(page);
  await join.click();
  // The dropped answer gets one automatic retry; its 409 finds the profile.
  await expect(page).toHaveURL(new RegExp(`/v/${venue}$`));
  expect(saves).toBe(2);
});

// Weak mobile network (3 December): the staged upload or the save request is
// stalled, or its answer is lost after the server succeeded. The real step
// hangs; only the client's own time limit can end the wait.
const savingButton = (page: Page) => page.getByTestId('onboarding-confirmation').getByRole('button', { name: s.saving, exact: true });

test('a staged upload whose answer is lost gives up, keeps the photo, and Join again saves without a second upload', async ({ page }) => {
  const backend = await stubBackend(page, () => false);
  let uploads = 0;
  // The storage server stored the bytes, but its answer never reaches the phone.
  await page.route('**/storage/v1/object/upload/sign/profile-photo-staging/**', () => { uploads++; return new Promise(() => undefined); });
  const saves: unknown[] = [];
  await page.route('**/api/profile-photo', route => {
    saves.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000999' } });
  });
  await page.clock.install();
  const join = await reachConfirmation(page);
  // Time jumps only once the stalled step is reached, never during an earlier one.
  const upload = page.waitForRequest('**/storage/v1/object/upload/sign/profile-photo-staging/**');
  await join.click();
  await upload;
  await expect(savingButton(page)).toBeVisible();
  await page.clock.fastForward(photoUploadTimeoutMs(0) - 1_000);
  await expect(savingButton(page)).toBeVisible();
  await page.clock.fastForward(photoUploadTimeoutMs(64 * 1024));
  await expect(page.getByText(s.photoSaveNetwork, { exact: true })).toBeVisible();
  await expect(join).toBeEnabled();
  expect(saves).toEqual([]);
  // The retry sends the staged upload's ticket: no second upload, no new ticket.
  await join.click();
  await expect(page).toHaveURL(new RegExp(`/v/${venue}$`));
  expect(saves).toEqual([{ ticket: 'door-ticket' }]);
  expect(uploads).toBe(1);
  expect(backend.permissions()).toBe(1);
});

test('a staged upload that never reached storage is sent again once with a fresh ticket on Join again', async ({ page }) => {
  const backend = await stubBackend(page, () => false);
  let uploads = 0;
  // The first upload stalls before any byte is stored; the second one lands.
  await page.route('**/storage/v1/object/upload/sign/profile-photo-staging/**', route => {
    uploads++;
    return uploads === 1 ? new Promise(() => undefined) : route.fulfill({ json: { Key: 'staged' } });
  });
  const saves: unknown[] = [];
  await page.route('**/api/profile-photo', route => {
    saves.push(route.request().postDataJSON());
    // The kept ticket points at a file the server never received.
    return saves.length === 1
      ? route.fulfill({ status: 400, json: { error: 'upload_missing' } })
      : route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000999' } });
  });
  await page.clock.install();
  const join = await reachConfirmation(page);
  const upload = page.waitForRequest('**/storage/v1/object/upload/sign/profile-photo-staging/**');
  await join.click();
  await upload;
  await expect(savingButton(page)).toBeVisible();
  await page.clock.fastForward(photoUploadTimeoutMs(1024 * 1024));
  await expect(page.getByText(s.photoSaveNetwork, { exact: true })).toBeVisible();
  await join.click();
  await expect(page).toHaveURL(new RegExp(`/v/${venue}$`));
  expect(saves).toEqual([{ ticket: 'door-ticket' }, { ticket: 'door-ticket' }]);
  expect(uploads).toBe(2);
  expect(backend.permissions()).toBe(2);
});

test('an upload permission request that stalls gives up, keeps the photo, and Join again completes the save', async ({ page }) => {
  await stubBackend(page, () => false);
  let permissions = 0;
  // Registered after stubBackend, so it takes precedence: the first request never answers.
  await page.route('**/api/profile-photo/upload', route => {
    permissions++;
    return permissions === 1 ? new Promise(() => undefined) : route.fulfill({ json: { path: `${userId}/door.png`, token: 'test-token', ticket: 'door-ticket' } });
  });
  const saves: unknown[] = [];
  await page.route('**/api/profile-photo', route => {
    saves.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000999' } });
  });
  await page.clock.install();
  const join = await reachConfirmation(page);
  const permission = page.waitForRequest('**/api/profile-photo/upload');
  await join.click();
  await permission;
  await expect(savingButton(page)).toBeVisible();
  await page.clock.fastForward(PHOTO_TICKET_TIMEOUT_MS + 1_000);
  await expect(page.getByText(s.photoSaveNetwork, { exact: true })).toBeVisible();
  await expect(join).toBeEnabled();
  await join.click();
  await expect(page).toHaveURL(new RegExp(`/v/${venue}$`));
  expect(permissions).toBe(2);
  expect(saves).toEqual([{ ticket: 'door-ticket' }]);
});

test('a save whose answer is lost after the server succeeded is retried once and lands the guest in the room', async ({ page }) => {
  let created = false;
  const backend = await stubBackend(page, () => created);
  const saves: unknown[] = [];
  await page.route('**/api/profile-photo', route => {
    saves.push(route.request().postDataJSON());
    // The server commits and deletes the staged file; the answer is lost.
    if (saves.length === 1) { created = true; return new Promise(() => undefined); }
    return route.fulfill({ status: 400, json: { error: 'upload_missing' } });
  });
  await page.clock.install();
  const join = await reachConfirmation(page);
  const save = page.waitForRequest(request => request.url().endsWith('/api/profile-photo'));
  await join.click();
  await save;
  await expect(savingButton(page)).toBeVisible();
  await page.clock.fastForward(PHOTO_SAVE_TIMEOUT_MS + 1_000);
  await expect(page).toHaveURL(new RegExp(`/v/${venue}$`));
  expect(saves).toEqual([{ ticket: 'door-ticket' }, { ticket: 'door-ticket' }]);
  expect(backend.permissions()).toBe(1);
});

test('a save request that stalls twice says so, keeps the photo, and Join again reuses the staged upload', async ({ page }) => {
  const backend = await stubBackend(page, () => false);
  const saves: unknown[] = [];
  await page.route('**/api/profile-photo', route => {
    saves.push(route.request().postDataJSON());
    // The request never reaches the server, twice.
    if (saves.length <= 2) return new Promise(() => undefined);
    return route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000999' } });
  });
  await page.clock.install();
  const join = await reachConfirmation(page);
  const save = page.waitForRequest(request => request.url().endsWith('/api/profile-photo'));
  await join.click();
  await save;
  await expect(savingButton(page)).toBeVisible();
  await page.clock.fastForward(PHOTO_SAVE_TIMEOUT_MS + 1_000);
  await expect(page.getByText(s.photoSaveRetrying, { exact: true })).toBeVisible();
  await expect(savingButton(page)).toBeVisible();
  await expect.poll(() => saves.length).toBe(2);
  await page.clock.fastForward(PHOTO_SAVE_TIMEOUT_MS + 1_000);
  await expect(page.getByText(s.photoSaveNetwork, { exact: true })).toBeVisible();
  await expect(join).toBeEnabled();
  expect(saves).toHaveLength(2);
  await join.click();
  await expect(page).toHaveURL(new RegExp(`/v/${venue}$`));
  expect(saves).toEqual([{ ticket: 'door-ticket' }, { ticket: 'door-ticket' }, { ticket: 'door-ticket' }]);
  expect(backend.permissions()).toBe(1);
});

test('a refused save with no profile behind it keeps the error and the guest on the form', async ({ page }) => {
  await stubBackend(page, () => false);
  await page.route('**/api/profile-photo', route => route.fulfill({ status: 409, json: {} }));
  const join = await reachConfirmation(page);
  await join.click();
  await expect(page.getByText(s.photoUploadFailed, { exact: true })).toBeVisible();
  await expect(join).toBeEnabled();
  await expect(page).toHaveURL(/\/profile/);
});

test('Join tonight stays reachable after an upload error on a small screen', async ({ page, browserName }) => {
  await stubBackend(page, () => false);
  await page.route('**/api/profile-photo', route => route.fulfill({ status: 400, json: { error: 'invalid_photo' } }));
  const join = await reachConfirmation(page);
  await page.setViewportSize({ width: 320, height: 460 });
  await join.click();
  await expect(page.getByText(s.photoPrepareFailed, { exact: true })).toBeVisible();
  // A guest's own scroll gesture, not scrollIntoView(): script can scroll a
  // clipped container that a finger cannot.
  if (browserName === 'webkit') {
    // Mobile WebKit has no wheel events in Playwright (#349). Scroll only what
    // a finger dragging at this point could scroll: the nearest container with
    // scrollable overflow, else the page if neither html nor body clips it.
    expect(await page.evaluate(({ x, y, label }) => {
      const clips = (element: Element) => ['hidden', 'clip'].includes(getComputedStyle(element).overflowY);
      let node = document.elementFromPoint(x, y);
      while (node && node !== document.body && node !== document.documentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) break;
        node = node.parentElement;
      }
      const page = !node || node === document.body || node === document.documentElement;
      if (page && (clips(document.documentElement) || clips(document.body))) return 'page clipped';
      const scroller = page ? document.scrollingElement! : node!;
      if (![...scroller.querySelectorAll('button')].some(button => button.textContent === label)) return 'button outside the dragged container';
      scroller.scrollBy(0, 600);
      return 'scrolled';
    }, { x: 160, y: 230, label: s.save })).toBe('scrolled');
  } else {
    await page.mouse.move(160, 230);
    await page.mouse.wheel(0, 600);
  }
  await expect.poll(async () => { const b = (await join.boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(460);
  const box = (await join.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(460);
  // Nothing clips or covers it: a tap at its centre reaches the button.
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe(s.save);
});

// Seed the drafts an unloaded tab leaves behind; the caller then comes back.
async function seedHeicDraft(page: Page) {
  await page.evaluate(async ({ userId, bytes }) => {
    localStorage.setItem(`amourette-onboarding-draft:${userId}`, JSON.stringify({ firstName: 'Door', bio: '', adultConfirmed: false, step: 2, editedAt: Date.now() }));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('amourette-onboarding', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('photo-drafts', { keyPath: 'userId' });
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('photo-drafts', 'readwrite');
      transaction.objectStore('photo-drafts').put({ userId, bytes: new Uint8Array(bytes).buffer, name: 'draft.heic', type: 'image/heic', lastModified: 1, savedAt: Date.now() });
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  }, { userId, bytes: [...readFileSync('tests/fixtures/heic/p3-10.heic')] });
}

// Chromium does not decode HEIC. Model a native decoder with a same-size PNG, as
// heic-native-preview.spec.ts does, keeping the genuine HEIC file and flow.
for (const outcome of ['accepted', 'refused', 'reoriented'] as const) {
  test(`a restored HEIC draft shows the wizard before the server conversion ends (${outcome})`, async ({ page }) => {
    await stubBackend(page, () => false);
    const png = await sharp({ create: { width: 128, height: 96, channels: 3, background: '#678abc' } }).png().toBuffer();
    await page.addInitScript(bytes => {
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = blob => create(blob instanceof Blob && blob.type === 'image/heic' ? new Blob([new Uint8Array(bytes)], { type: 'image/png' }) : blob);
    }, [...png]);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let conversions = 0;
    await page.route('**/api/profile-photo/prepare', async route => {
      if (!route.request().postDataJSON().ticket) return route.fulfill({ json: { path: `${userId}/draft.heic`, token: 'test-token', ticket: 'test-ticket' } });
      conversions++;
      await held;
      if (outcome === 'refused') return route.fulfill({ status: 400, json: { error: 'unsupported_heic' } }).catch(() => undefined);
      await route.fulfill({ contentType: 'image/png', headers: { 'X-Photo-Width': outcome === 'reoriented' ? '96' : '128', 'X-Photo-Height': outcome === 'reoriented' ? '128' : '96' }, body: png }).catch(() => undefined);
    });
    try {
      await page.goto(`/profile?venue=${venue}`);
      await expect(page.getByPlaceholder('First name', { exact: true })).toBeVisible();
      await seedHeicDraft(page);
      await page.reload();
      // The conversion is still held: the wizard must not wait for it.
      await expect(page.getByRole('group', { name: 'I am', exact: true })).toBeVisible({ timeout: 5_000 });
      expect(conversions).toBeLessThanOrEqual(1);
      // Reframing waits for the server check, as at selection: a late answer
      // must never overwrite framing the guest confirmed meanwhile.
      await page.getByRole('button', { name: '← Back', exact: true }).click();
      await page.getByTestId('photo-picker').getByRole('button', { name: 'Edit', exact: true }).click();
      const cropper = page.getByRole('dialog');
      await expect(cropper.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
      release();
      if (outcome === 'refused') {
        await expect(cropper).toHaveCount(0);
        await expect(page.getByRole('heading', { name: 'Help people recognize you' })).toBeVisible();
        await expect(page.getByText(s.photoHeicUnsupported, { exact: true })).toBeVisible();
        await expect(page.getByTestId('photo-picker').locator('img')).toHaveCount(0);
      } else if (outcome === 'reoriented') {
        // The server's pixels replace the native preview; the cropper closes.
        await expect(cropper).toHaveCount(0);
        await expect(page.getByTestId('photo-picker').locator('img')).toBeVisible();
        expect(await page.evaluate(() => performance.getEntriesByName('photo.prepare.download').length)).toBe(1);
      } else {
        await expect(cropper.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
        await page.keyboard.press('Escape');
        await expect(cropper).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => performance.getEntriesByName('photo.prepare.native-validation').length)).toBe(1);
        // The converted PNG body is never downloaded when the native preview matches.
        expect(await page.evaluate(() => performance.getEntriesByName('photo.prepare.download').length)).toBe(0);
        await expect(page.getByTestId('photo-picker').locator('img')).toBeVisible();
      }
    } finally { release(); }
  });
}

for (const stalled of ['conversion', 'upload'] as const) test(`a HEIC draft the browser cannot preview shows a status and gives up after the time limit (stalled ${stalled})`, async ({ page }) => {
  await stubBackend(page, () => false);
  // Registered after stubBackend, so it takes precedence for the staging upload.
  if (stalled === 'upload') await page.route('**/storage/v1/object/upload/sign/profile-photo-staging/**', () => new Promise(() => undefined));
  await page.route('**/api/profile-photo/prepare', async route => {
    if (!route.request().postDataJSON().ticket) return route.fulfill({ json: { path: `${userId}/draft.heic`, token: 'test-token', ticket: 'test-ticket' } });
    await new Promise(() => undefined); // The converter never answers.
  });
  await page.goto(`/profile?venue=${venue}`);
  await expect(page.getByPlaceholder('First name', { exact: true })).toBeVisible();
  await seedHeicDraft(page);
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: s.photoRestoring })).toBeVisible();
  await page.clock.fastForward(29_000);
  await expect(page.getByRole('status').filter({ hasText: s.photoRestoring })).toBeVisible();
  await page.clock.fastForward(2_000);
  // The guest gets the wizard back at the photo step; the draft is kept for later.
  await expect(page.getByRole('heading', { name: 'Help people recognize you' })).toBeVisible();
  expect(await page.evaluate(userId => new Promise<boolean>(resolve => {
    const request = indexedDB.open('amourette-onboarding', 1);
    request.onsuccess = () => {
      const get = request.result.transaction('photo-drafts').objectStore('photo-drafts').get(userId);
      get.onsuccess = () => { request.result.close(); resolve(Boolean(get.result)); };
    };
  }), userId)).toBe(true);
});

// #495: a source above the server's 25 Mpx limit used to pass selection and
// cropping, then fail the final save with a "try again" that never works.
for (const [format, type] of [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']] as const) {
  test(`a ${format} photo above the pixel limit is refused at selection with a clear message`, async ({ page }) => {
    await stubBackend(page, () => false);
    await page.goto(`/profile?venue=${venue}`);
    await page.getByPlaceholder('First name', { exact: true }).fill('Door');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const huge = await sharp({ create: { width: 5000, height: 5001, channels: 3, background: '#836b5a' } }).toFormat(format).toBuffer();
    await page.locator('input[type=file]').setInputFiles({ name: `huge.${format}`, mimeType: type, buffer: huge });
    await expect(page.getByText(s.photoTooManyPixels, { exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Another photo still opens the crop.
    await page.locator('input[type=file]').setInputFiles({
      name: 'portrait.png', mimeType: 'image/png', buffer: await sharp('public/test-profiles/portrait-1.svg').png().toBuffer(),
    });
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true })).toBeVisible();
  });
}
