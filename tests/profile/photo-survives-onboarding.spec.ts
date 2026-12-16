import { rmSync, writeFileSync } from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';
import sharp from 'sharp';
import { test, expect } from '@playwright/test';
import { mockPhotoOnboarding } from '../helpers/photo-onboarding-ui';
import { preparePhoto, prepareRoundPhoto } from '../../lib/server/prepare-photo';
import type { PhotoCrop } from '../../lib/photo-upload';

// #672: a photo chosen at step 2 was refused at the last step, forever. The
// backend is stubbed, but every staged byte goes through the server's own photo
// preparation, so a refusal here is the one production gives.
test.use({ viewport: { width: 390, height: 844 } });

type Manifest = { type: string; size: number; crop?: PhotoCrop; roundSourceCrop: PhotoCrop };

// A backend holding staged files; `saves` lists the outcome of each final save.
async function stubPhotoServer(context: BrowserContext, page: Page) {
  await mockPhotoOnboarding(context);
  const saves: { type: string; accepted: boolean }[] = [];
  const manifests: Manifest[] = [];
  let staged: Buffer = Buffer.alloc(0);
  // Playwright does not report file parts on every engine. Read the file where the
  // browser would, so a file that is gone still fails, and send its bytes alone.
  await page.addInitScript(() => {
    const send = window.fetch;
    window.fetch = async (input, init) => {
      const file = init?.body instanceof FormData ? [...init.body.values()].find(part => part instanceof Blob) : undefined;
      return send(input, file ? { ...init, body: await file.arrayBuffer() } : init);
    };
  });
  await page.route('**/api/profile-photo/upload', route => {
    manifests.push(route.request().postDataJSON() as Manifest);
    return route.fulfill({ json: { path: `owner/${manifests.length}.jpg`, token: 'token', ticket: `ticket-${manifests.length}` } });
  });
  await page.route('**/storage/v1/object/upload/sign/profile-photo-staging/**', async route => {
    staged = route.request().postDataBuffer()!;
    expect(staged.length).toBe(manifests.at(-1)!.size);
    await route.fulfill({ json: { Key: 'staged' } });
  });
  await page.route('**/api/profile-photo', async route => {
    const manifest = manifests.at(-1)!;
    try {
      const prepared = await preparePhoto(new File([new Uint8Array(staged)], 'photo', { type: manifest.type }), manifest.crop);
      await prepareRoundPhoto(prepared.source, manifest.roundSourceCrop);
      saves.push({ type: manifest.type, accepted: true });
      await route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000672' } });
    } catch {
      saves.push({ type: manifest.type, accepted: false });
      await route.fulfill({ status: 400, json: { error: 'invalid_photo' } });
    }
  });
  return saves;
}

async function choosePhoto(page: Page, file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) {
  await page.goto('/profile');
  await page.getByPlaceholder('First name', { exact: true }).fill('Alice');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByTestId('photo-picker').locator('input[type=file]').setInputFiles(file);
}

async function finishOnboarding(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('group', { name: 'I am', exact: true }).getByRole('button', { name: 'Woman', exact: true }).click();
  await page.getByRole('group', { name: 'I’d like to meet', exact: true }).getByRole('button', { name: 'Man', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Later', exact: true }).click();
  await page.getByRole('checkbox', { name: 'I’m 18 or older.' }).check();
  await page.getByRole('checkbox', { name: /^I agree that Amourette/ }).check();
}

const save = (page: Page) => page.getByRole('button', { name: 'Join tonight', exact: true }).click();
const portrait = () => sharp('public/demo-profiles/demo-07.jpg').resize(900, 1200).jpeg({ quality: 70 }).toBuffer();
// Larger than the display budget: the save reads the original again to shrink it.
const largePortrait = () => sharp('public/demo-profiles/demo-07.jpg').resize(2100, 2800).jpeg({ quality: 95 }).toBuffer();

for (const size of ['small', 'large'] as const) {
  test(`a ${size} photo whose file disappears after selection is still saved`, async ({ context, page, browserName }, info) => {
    const saves = await stubPhotoServer(context, page);
    // iOS drops the picker's temporary copy about a minute after a pick from
    // Files (WebKit 228683). WebKit fails for real once the file is removed;
    // Chromium keeps its own handle, so there the same object refuses reads.
    if (browserName !== 'webkit') await page.addInitScript(() => {
      document.addEventListener('change', event => {
        if (event.target instanceof HTMLInputElement && event.target.files?.[0]) Object.assign(window, { picked: event.target.files[0] });
      }, true);
    });
    const path = info.outputPath('portrait.jpg');
    writeFileSync(path, size === 'small' ? await portrait() : await largePortrait());
    await choosePhoto(page, path);
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
    rmSync(path);
    await page.evaluate(() => {
      const picked = (window as unknown as { picked?: File }).picked;
      const gone = () => { throw new DOMException('The object can not be found here.', 'NotFoundError'); };
      if (picked) Object.assign(picked, { slice: gone, arrayBuffer: gone, stream: gone });
    });
    await finishOnboarding(page);
    await save(page);
    await expect.poll(() => saves).toEqual([{ type: 'image/jpeg', accepted: true }]);
  });
}

test('a photo that can no longer be read is refused at selection, not at the end', async ({ context, page }) => {
  await stubPhotoServer(context, page);
  await page.addInitScript(() => {
    document.addEventListener('change', event => {
      const picked = event.target instanceof HTMLInputElement && event.target.files?.[0];
      const gone = () => Promise.reject(new DOMException('The I/O read operation failed.', 'NotReadableError'));
      if (picked) Object.assign(picked, { slice: () => ({ arrayBuffer: gone }), arrayBuffer: gone });
    }, true);
  });
  await choosePhoto(page, { name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: await portrait() });
  await expect(page.getByText("Couldn't prepare this photo. Try again or choose another photo.", { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

// What each file needs: its real type alone, or a fresh encoding by the phone
// after the server's refusal.
const cases = {
  'a WebP saved as .jpg': { bytes: async () => sharp(await portrait()).webp().toBuffer(), saves: [{ type: 'image/webp', accepted: true }] },
  'a PNG declared as a JPEG': { bytes: async () => sharp(await portrait()).png().toBuffer(), saves: [{ type: 'image/png', accepted: true }] },
  'a JPEG missing its last bytes': { bytes: async () => { const jpeg = await portrait(); return jpeg.subarray(0, Math.floor(jpeg.length * 0.99)); },
    saves: [{ type: 'image/jpeg', accepted: false }, { type: 'image/jpeg', accepted: true }] },
  'a JPEG with damaged image data': { bytes: async () => {
    const jpeg = await portrait(); const scan = jpeg.indexOf(Buffer.from([0xff, 0xda]));
    jpeg.set([0xff, 0xd9], scan + Math.floor((jpeg.length - scan) * 0.9)); return jpeg;
  }, saves: [{ type: 'image/jpeg', accepted: false }, { type: 'image/jpeg', accepted: true }] },
};
for (const [name, expected] of Object.entries(cases)) {
  test(`${name} is accepted at the first try`, async ({ context, page }) => {
    const saves = await stubPhotoServer(context, page);
    await choosePhoto(page, { name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: await expected.bytes() });
    await finishOnboarding(page);
    await save(page);
    await expect.poll(() => saves).toEqual(expected.saves);
    await expect(page.getByText(/Couldn.t (upload|prepare)/)).toHaveCount(0);
  });
}

test('a photo the server refuses twice asks for another photo instead of another try', async ({ context, page }) => {
  await stubPhotoServer(context, page);
  let refusals = 0;
  await page.route('**/api/profile-photo', route => { refusals++; return route.fulfill({ status: 400, json: { error: 'invalid_photo' } }); });
  await choosePhoto(page, { name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: await portrait() });
  await finishOnboarding(page);
  await save(page);
  await expect(page.getByText("Couldn't prepare this photo. Try again or choose another photo.", { exact: true })).toBeVisible();
  expect(refusals).toBe(2);
});
