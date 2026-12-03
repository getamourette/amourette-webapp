// What a guest sees at the door when Supabase Auth refuses the anonymous
// sign-in with 429 (#262). Runs against the disposable local stack only, with
// the stack's anonymous limit set to the production value (300 per hour per
// address, supabase/config.toml patched by the load workflow):
//
// 1. creates a live test venue (founder setup, service role);
// 2. spends the address's anonymous sign-in budget with real sign-ins until
//    Auth answers 429, and counts how many it accepted;
// 3. opens the venue QR link in a phone-sized browser, in French and English,
//    from the same address, and captures the screen after Auth refused it,
//    then again after the page's own automatic retries;
// 4. measures how long until Auth accepts one new sign-in again;
// 5. deletes every user and the venue it created.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { chromium } from '@playwright/test';
import { assertLocalAppTarget, assertLocalStackTarget } from './development-target.mjs';

const { values } = parseArgs({ args: process.argv.slice(2), strict: true, options: {
  'app-url': { type: 'string', default: 'http://127.0.0.1:3100' },
  'out-dir': { type: 'string', default: 'captures' },
  'max-sign-ins': { type: 'string', default: '400' },
  'refill-seconds': { type: 'string', default: '60' },
} });
const env = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY };
assertLocalStackTarget(env.url);
assertLocalAppTarget(values['app-url']);
const bounded = (name, max) => {
  if (!/^\d{1,4}$/.test(values[name]) || Number(values[name]) < 1 || Number(values[name]) > max) throw new Error(`--${name} must be an integer from 1 to ${max}`);
  return Number(values[name]);
};
const maxSignIns = bounded('max-sign-ins', 1000);
const refillSeconds = bounded('refill-seconds', 600);
if (!/^[\w-]{1,40}$/.test(values['out-dir'])) throw new Error('--out-dir must be a plain relative directory name');
if (!env.publishableKey || !env.serviceKey) throw new Error('Set the local stack keys from `supabase status -o env`.');

const service = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const appUrl = values['app-url'].replace(/\/$/, '');
const outDir = values['out-dir'];
mkdirSync(outDir, { recursive: true });
const userIds = [];
const result = {};
const slug = `load-429-${Date.now().toString(36)}`;
const { data: venue, error: venueError } = await service.from('venues').insert({
  slug, name: 'Load 429', city: 'Paris', timezone: 'Europe/Paris', is_live: true, is_test_venue: true,
}).select('id').single();
if (venueError) throw venueError;

const signIn = async () => {
  const client = createClient(env.url, env.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInAnonymously();
  if (data?.user) userIds.push(data.user.id);
  return error ? (error.status ?? 'error') : 200;
};

try {
  const now = Date.now();
  const { error: nightError } = await service.from('venue_nights').insert({
    venue_id: venue.id, status: 'live', launch_threshold: 2,
    waiting_opens_at: new Date(now - 3_600_000).toISOString(), opened_at: new Date(now - 3_600_000).toISOString(),
    guaranteed_launch_at: new Date(now - 1_800_000).toISOString(), launched_at: new Date(now - 1_800_000).toISOString(),
    launch_reason: 'threshold', closes_at: new Date(now + 3_600_000).toISOString(),
  });
  if (nightError) throw nightError;

  // Spend what is left of this address's anonymous budget.
  const spendBudget = async () => {
    let accepted = 0;
    for (let i = 0; i < maxSignIns; i++) {
      const status = await signIn();
      if (status === 200) { accepted++; continue; }
      if (status !== 429) throw new Error(`Expected a 429 after spending the budget, got ${status} after ${accepted} sign-ins`);
      return accepted;
    }
    throw new Error(`No 429 after ${maxSignIns} sign-ins: the per-address limit is not applied`);
  };
  result.acceptedBeforeRefusal = await spendBudget();
  result.refusalStatus = 429;

  // The guest scans the QR from the same address.
  const browser = await chromium.launch();
  try {
    for (const locale of ['fr', 'en']) {
      // The bucket refills one sign-in every 12 s at 300 per hour: empty it
      // again so this guest meets the refusal too.
      result[`refilledBefore_${locale}`] = await spendBudget();
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale });
      await context.addInitScript(value => { try { localStorage.setItem('amourette-locale', value); } catch { /* opaque origin */ } }, locale);
      const page = await context.newPage();
      const refusals = [];
      page.on('response', response => {
        if (response.url().includes('/auth/v1/signup')) refusals.push({ status: response.status(), at: Date.now() });
      });
      const refused = page.waitForResponse(response => response.url().includes('/auth/v1/signup') && response.status() === 429, { timeout: 30_000 });
      await page.goto(`${appUrl}/v/${slug}`);
      await refused;
      await page.waitForTimeout(2_000);
      await page.screenshot({ path: join(outDir, `door-sign-in-refused-${locale}.png`) });
      // The page retries on its own (backoff 2 s to 30 s): look again later.
      await page.waitForTimeout(25_000);
      await page.screenshot({ path: join(outDir, `door-sign-in-refused-after-retries-${locale}.png`) });
      result[`signUpResponses_${locale}`] = refusals.map(entry => entry.status);
      result[`visibleText_${locale}`] = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim().slice(0, 400);
      await context.close();
    }
  } finally { await browser.close(); }

  // How long until one new guest gets in again (the bucket refills).
  const refillStarted = Date.now();
  result.secondsUntilNextAcceptedSignIn = null;
  while (Date.now() - refillStarted < refillSeconds * 1000) {
    if (await signIn() === 200) { result.secondsUntilNextAcceptedSignIn = Math.round((Date.now() - refillStarted) / 1000); break; }
    await new Promise(resolve => setTimeout(resolve, 3_000));
  }
} finally {
  for (const id of userIds) await service.auth.admin.deleteUser(id).catch(() => {});
  await service.from('venues').delete().eq('id', venue.id);
  const { count } = await service.from('venues').select('id', { count: 'exact', head: true }).eq('id', venue.id);
  result.cleanup = { usersDeleted: userIds.length, venueLeft: count };
  writeFileSync(join(outDir, 'sign-in-429.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}
