import sharp from 'sharp';
import { test, expect } from '@playwright/test';
import { mockPhotoOnboarding } from '../helpers/photo-onboarding-ui';
import { t } from '../../lib/strings';

// #495 Z4-M10: at the door a guest taps fast. A double tap on Continue used to
// land the second tap on the next step's button and skip the bio question.
const s = t.en.profile;
// The optional desktop project has no touch screen by default.
test.use({ hasTouch: true });

test('a double tap on Continue moves one step and never skips the bio', async ({ page }) => {
  await mockPhotoOnboarding(page.context());
  await page.route('**/rest/v1/rpc/venue_by_slug*', route => route.fulfill({ json: [{ id: '00000000-0000-4000-8000-000000000485', name: 'Door bar', slug: 'door-test', city: 'Paris' }] }));
  await page.goto('/profile?venue=door-test');
  await page.getByPlaceholder('First name', { exact: true }).fill('Door');
  await page.getByRole('button', { name: s.onb.continue, exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'portrait.png', mimeType: 'image/png', buffer: await sharp('public/test-profiles/portrait-1.svg').png().toBuffer(),
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByRole('group', { name: 'I am', exact: true }).getByRole('button', { name: 'Woman', exact: true }).click();
  await page.getByRole('group', { name: 'I’d like to meet', exact: true }).getByRole('button', { name: 'Man', exact: true }).click();

  // Two quick taps at the same place, as a thumb does.
  const box = (await page.getByRole('button', { name: s.onb.continue, exact: true }).boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(600);
  await expect(page.getByRole('heading', { name: s.onb.bioPrompt })).toBeVisible();
  await expect(page.getByTestId('onboarding-confirmation')).toHaveCount(0);

  // The bio step stays usable: a deliberate tap skips it as before.
  await page.getByRole('button', { name: s.onb.skip, exact: true }).click();
  await expect(page.getByTestId('onboarding-confirmation')).toBeVisible();
});
