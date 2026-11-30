import { test, expect, type Page } from "@playwright/test";

const venue = "00000000-0000-4000-8000-000000000010";
const night = "00000000-0000-4000-8000-000000000011";
const reservation = "00000000-0000-4000-8000-000000000012";
const path = `/admin/nights/${night}`;
const now = "2026-10-13T12:00:00Z";
async function setup(page: Page, configured = true) {
  await page.clock.setFixedTime(new Date(now));
  if (process.env.E2E_BASE_URL && process.env.E2E_VERCEL_BYPASS) {
    const origin = new URL(process.env.E2E_BASE_URL).origin;
    await page.route(url => url.origin === origin, route => route.continue({ headers: { ...route.request().headers(), "x-vercel-protection-bypass": process.env.E2E_VERCEL_BYPASS! } }));
  }
  const event = { night_id: night, capacity: 50, deposit_minor: 1000, currency: "eur", policy_version: "launch-v1", registration_opens_at: "2026-10-12T12:00:00Z", cancelled_at: null as string | null, cancellation_reason: null as string | null };
  const row = { id: reservation, night_id: night, first_name: "Alexandra", email: "alexandra.long.booking@example.com", locale: "en", state: "confirmed", hold_until: now, policy_version: "launch-v1", accepted_at: now,
    starts_at: "2026-10-20T18:00:00Z", ends_at: "2026-10-21T00:00:00Z", cancellation_deadline: "2026-10-18T18:00:00Z", cancelled_at: null, cancellation_refundable: null,
    amount_minor: 1000, currency: "eur", payment_state: "paid", arrival: null, verified_at: null, refund_state: null as string | null };
  const state = { configured, event, row, fail: false, commands: [] as { endpoint: string; payload: Record<string, unknown> }[],
    waitlist: [{ id: 1, email: "waiting@example.com", locale: "fr", state: "waiting", created_at: now }],
    refund: null as null | { id: string; operation_id: string; provider_refund_id: string | null; state: string; reason: string; attempts: number; last_error: string | null; updated_at: string; lease_until: null; provider_source: string; review_owner: string | null } };
  await page.routeWebSocket(/.*/, socket => {
    const url = new URL(socket.url());
    if (url.host === new URL(page.url()).host && url.pathname.startsWith("/_next/")) socket.connectToServer(); else socket.close();
  });
  await page.route("**/auth/v1/**", route => route.abort());
  await page.route("**/rest/v1/**", async route => {
    const endpoint = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const reply = (data: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
    // The admin shell polls the open-report count on every screen (#475).
    if (endpoint === "admin_moderation_queue") return reply([]);
    if (endpoint === "admin_launch_mail_problems") return reply({ total: 0, items: [] });
    if (endpoint === "am_i_admin") return reply(true);
    if (endpoint === "venues") return reply([{ id: venue, name: "Le Salon", slug: "le-salon", city: "Paris", timezone: "Europe/Paris", is_test_venue: true }]);
    if (endpoint === "venue_nights") return reply([{ id: night, venue_id: venue, waiting_opens_at: row.starts_at, guaranteed_launch_at: "2026-10-20T19:00:00Z", closes_at: row.ends_at, launch_threshold: 4, opened_at: null, terminal_at: event.cancelled_at, terminal_reason: event.cancelled_at ? "cancelled" : null, status: "closed" }]);
    if (endpoint === "admin_venue_night_participant_counts") return reply([]);
    // #561: the night overview also reads the reservation-link totals.
    if (endpoint === "admin_launch_channel_counts") return reply({ street: 0, instagram: 0, venue_flyer: 0, venue_story: 0, friends: 0, luma: 0, creator: 0, groups: 0, unspecified: 0 });
    if (endpoint === "admin_launch_survey") return reply({ enabled: false, send_at: "2026-10-21T09:00:00Z", queued: 0, answers: 0, matched_yes: 0, matched_no: 0, talked_yes: 0, talked_no: 0, at_ease_yes: 0, at_ease_somewhat: 0, at_ease_no: 0, heard_friend: 0, heard_instagram: 0, heard_venue: 0, heard_street: 0, heard_other: 0 });
    if (endpoint === "admin_launch_landing_visible") return reply(true);
    if (endpoint === "admin_launch_overview") return reply({ event: state.configured ? event : null, now, allocations: 1, finance: state.configured ? [{ currency: "eur", paid_count: 25, charged: 25000, refunded: 20000, outstanding: 1000, held: 3000, retained: 1000, anomalies: 1, awaiting_funds: 0, oldest_unresolved_update: now }] : [] });
    const payload = route.request().postDataJSON() as Record<string, unknown>;
    if (endpoint === "admin_search_launch_reservations") return reply(state.configured && (!payload.p_query || String(payload.p_query).includes("alex")) && (payload.p_filter === "all" || payload.p_filter === row.state) ? [row] : []);
    if (endpoint === "admin_launch_reservation") return reply({ ...row, payment: { payment_id: "pi_test", checkout_id: "cs_test", paid_at: now }, checkout_work: { state: "done", attempts: 1, last_error: null, account_id: "acct_test" }, refund: state.refund, failed_refund_attempts: [] });
    if (endpoint === "admin_launch_list" && payload.p_kind === "waitlist") return reply(state.waitlist.filter(row => row.id > Number(payload.p_after ?? 0)).slice(0,100));
    if (endpoint === "admin_launch_list") return reply([{ id: 1, reservation_id: reservation, action: "exception_approved", actor_id: venue, detail: { note: "Support verified the booking" }, created_at: now }]);
    state.commands.push({ endpoint, payload });
    if (state.fail) return reply({ message: "Synthetic refusal" }, 400);
    if (endpoint === "admin_follow_up_launch_waitlist") { const entry = state.waitlist.find(item => item.id === payload.p_id); if (!entry || entry.state !== payload.p_expected) return reply({ message: "waitlist changed; reload" }, 409); entry.state = String(payload.p_state); return reply(null); }
    if (endpoint === "admin_refund_launch_reservation") { row.refund_state = "queued"; state.refund = { id: "refund", operation_id: night, provider_refund_id: null, state: "queued", reason: "exception", attempts: 0, last_error: null, updated_at: now, lease_until: null, provider_source: "integration", review_owner: null }; return reply(null); }
    if (endpoint === "admin_expire_launch_hold") return reply(null);
    if (endpoint === "admin_correct_launch_email") { row.email = String(payload.p_email); return reply(null); }
    if (endpoint === "admin_cancel_launch_event") { event.cancelled_at = now; event.cancellation_reason = String(payload.p_reason); return reply(null); }
    if (endpoint === "admin_configure_launch_event") { event.capacity = Number(payload.p_capacity); state.configured = true; return reply(null); }
    throw new Error(`Unexpected RPC ${endpoint}`);
  });
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Reservations & deposits" })).toBeVisible();
  return state;
}
async function openReservation(page: Page) { await page.getByRole("tab", { name: "Reservations", exact: true }).click(); await page.getByRole("button", { name: /Alexandra.*Booking/ }).click(); await expect(page.getByRole("heading", { name: "Alexandra" })).toBeVisible(); }

test("night totals cover all payments, search filters independently, and mobile detail keeps separate states", async ({ page }, testInfo) => {
  await setup(page); await page.setViewportSize({ width: 320, height: 850 });
  await expect(page.getByText("€250.00", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Reservations", exact: true }).click();
  await page.getByLabel("Find a reservation").fill("nobody"); await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("No reservations match this search.")).toBeVisible();
  await page.getByLabel("Find a reservation").fill("alex"); await page.getByRole("button", { name: "Search", exact: true }).click();
  await openReservation(page);
  await expect(page.getByText("No refund requested", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /View payment in Stripe/ })).toHaveAttribute("href", "https://dashboard.stripe.com/test/payments/pi_test");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("heading", { name: "Alexandra" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("reservation-detail-320.png"), fullPage: true });
});

test("exception requires reason and confirmation, preserves rejected draft and never records attendance", async ({ page }, testInfo) => {
  const state = await setup(page); await openReservation(page);
  await page.getByRole("button", { name: "Refund full deposit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Refund full deposit", exact: true })).toBeDisabled();
  await dialog.getByLabel("Reason / verification note").fill("😀".repeat(501)); await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Refund full deposit", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("1–500"); expect(state.commands).toHaveLength(0);
  await dialog.getByLabel("Reason / verification note").fill("Verified support exception"); state.fail = true;
  await dialog.getByRole("button", { name: "Refund full deposit", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("could not be completed");
  await expect(dialog.getByLabel("Reason / verification note")).toHaveValue("Verified support exception");
  await page.screenshot({ path: testInfo.outputPath("refund-confirmation-error.png"), fullPage: true });
  state.fail = false; await dialog.getByRole("button", { name: "Refund full deposit", exact: true }).click();
  await expect(dialog).toHaveCount(0); await expect(page.getByRole("status").filter({ hasText: "asynchronous" })).toBeVisible();
  expect(state.commands.every(command => command.endpoint === "admin_refund_launch_reservation")).toBe(true);
  await expect(page.getByRole("button", { name: "Refund full deposit", exact: true })).toHaveCount(0);
  await expect(page.getByText("Not recorded", { exact: true })).toBeVisible();
});

test("an unpaid hold can be expired with a note; a paid reservation offers no expiry", async ({ page }, testInfo) => {
  const state = await setup(page); await openReservation(page);
  await expect(page.getByRole("button", { name: "Expire unpaid hold", exact: true })).toHaveCount(0);
  state.row.state = "holding"; state.row.payment_state = "pending"; await page.reload(); await openReservation(page);
  await page.setViewportSize({ width: 320, height: 850 });
  await page.getByRole("button", { name: "Expire unpaid hold", exact: true }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog).toContainText("a payment already in progress still confirms");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("expire-hold-dialog-320.png"), fullPage: true });
  await dialog.getByLabel("Reason / verification note").fill("Abusive holds from one connection"); await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Expire unpaid hold", exact: true }).click();
  await expect(dialog).toHaveCount(0); await expect(page.getByRole("status").filter({ hasText: "Expiry requested" })).toBeVisible();
  expect(state.commands).toEqual([{ endpoint: "admin_expire_launch_hold", payload: { p_id: reservation, p_note: "Abusive holds from one connection" } }]);
  await page.screenshot({ path: testInfo.outputPath("expire-hold-requested-320.png"), fullPage: true });
});

// #407: at the door the founder reads the state by colour, never by parsing four grey words.
test("each reservation state carries its outcome colour in the list and the detail (#407)", async ({ page }, testInfo) => {
  const state = await setup(page); state.row.refund_state = "failed";
  await page.setViewportSize({ width: 390, height: 844 }); await page.reload();
  await page.getByRole("tab", { name: "Reservations", exact: true }).click();
  const row = page.getByRole("button", { name: /Alexandra.*Booking/ });
  await expect(row.locator('[data-tone="good"]')).toHaveCount(2); // confirmed, paid
  await expect(row.locator('[data-tone="bad"]')).toHaveText("failed");
  await expect(row.locator('[data-tone="neutral"]')).toHaveText("Not recorded");
  await page.screenshot({ path: testInfo.outputPath("door-reservation-list-390.png") });
  await row.click(); await expect(page.getByRole("heading", { name: "Alexandra" })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "confirmed" })).toHaveAttribute("data-tone", "good");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("door-reservation-detail-390.png") });
});

test("an expired hold stops showing holding on its own, without a manual refresh (#407)", async ({ page }, testInfo) => {
  const state = await setup(page); state.row.state = "holding"; state.row.payment_state = "pending";
  // The place is released only once Stripe confirms, after the command's own readback.
  let confirmedAt = 0;
  await page.route("**/rest/v1/rpc/admin_expire_launch_hold", route => { confirmedAt = Date.now() + 1500; return route.fallback(); });
  await page.route("**/rest/v1/rpc/admin_launch_reservation", route => {
    if (confirmedAt && Date.now() >= confirmedAt) { state.row.state = "expired"; state.row.payment_state = "unpaid"; }
    return route.fallback();
  });
  await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await openReservation(page);
  await page.getByRole("button", { name: "Expire unpaid hold", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason / verification note").fill("Abusive holds from one connection"); await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Expire unpaid hold", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("definition").filter({ hasText: "holding" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("door-expire-requested-390.png") });
  await expect(page.getByRole("definition").filter({ hasText: "expired" })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole("button", { name: "Expire unpaid hold", exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("door-expire-confirmed-390.png") });
});

test("a failed background re-read of a hold stays silent and the next one recovers (#407)", async ({ page }) => {
  const state = await setup(page); state.row.state = "holding"; state.row.payment_state = "pending";
  await page.reload(); await openReservation(page);
  // Only the background re-read fails; nothing else reloads the detail meanwhile.
  let failures = 0;
  const reread = page.waitForEvent("requestfailed", { predicate: request => request.url().includes("admin_launch_reservation"), timeout: 12_000 });
  await page.route("**/rest/v1/rpc/admin_launch_reservation", route => { if (failures === 0) { failures++; return route.abort(); } return route.fallback(); });
  await reread;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByRole("region", { name: "Reservations and deposits" }).getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("definition").filter({ hasText: "holding" })).toBeVisible();
  state.row.state = "expired";
  await expect(page.getByRole("definition").filter({ hasText: "expired" })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole("region", { name: "Reservations and deposits" }).getByRole("alert")).toHaveCount(0);
});

test("a re-read slower than the polling period still lands, so a resolved hold is shown (#407)", async ({ page }) => {
  test.setTimeout(60_000);
  const state = await setup(page); state.row.state = "holding"; state.row.payment_state = "pending";
  await page.reload(); await openReservation(page);
  // Every later read takes 7 s, longer than the 5 s between polls.
  await page.route("**/rest/v1/rpc/admin_launch_reservation", async route => { await new Promise(resolve => setTimeout(resolve, 7000)); return route.fallback(); });
  state.row.state = "expired";
  await expect(page.getByRole("definition").filter({ hasText: "expired" })).toBeVisible({ timeout: 25_000 });
});

test("an empty reason is refused in the admin's own English line, not a browser tooltip (#407)", async ({ page }, testInfo) => {
  const state = await setup(page); await page.setViewportSize({ width: 390, height: 844 }); await openReservation(page);
  await page.getByRole("button", { name: "Refund full deposit", exact: true }).click();
  const dialog = page.getByRole("dialog"); await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Refund full deposit", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Confirm the action and enter a reason of 1–500 characters.");
  expect(state.commands).toHaveLength(0);
  await page.screenshot({ path: testInfo.outputPath("door-empty-reason-390.png") });
});

test("frozen registration only edits capacity; quota refusal preserves the draft", async ({ page }) => {
  const state = await setup(page);
  await expect(page.getByRole("button", { name: "Edit schedule", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Edit capacity", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Deposit amount")).toBeDisabled();
  await dialog.getByLabel("Reservation capacity").fill("0"); await dialog.getByRole("button", { name: "Save reservation settings" }).click();
  await expect(dialog.getByRole("alert")).toContainText("allocated places"); expect(state.commands).toHaveLength(0);
  await dialog.getByLabel("Reservation capacity").fill("60"); await dialog.getByRole("button", { name: "Save reservation settings" }).click();
  await expect(dialog).toHaveCount(0); await expect(page.getByText("1 / 60 places allocated")).toBeVisible();
  expect(state.commands[0].payload.p_opens).toBe("2026-10-12T12:00:00Z");
});

test("organizer postponement explains all deposits, confirms explicitly and records the reason", async ({ page }) => {
  const state = await setup(page);
  await page.getByRole("button", { name: "Postpone event and refund deposits", exact: true }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog).toContainText("invalidates arrival QRs");
  await dialog.getByRole("checkbox").check(); await dialog.getByRole("button", { name: "Postpone event and refund deposits" }).click();
  await expect(dialog).toHaveCount(0); expect(state.commands[0]).toEqual({ endpoint: "admin_cancel_launch_event", payload: { p_night: night, p_reason: "postponed" } });
  await expect(page.getByRole("button", { name: "Postpone event and refund deposits", exact: true })).toHaveCount(0);
});

test("email correction is explicit about access expiry and no email delivery; history retains audit notes", async ({ page }) => {
  const state = await setup(page); await openReservation(page);
  await page.getByRole("button", { name: "Correct booking email" }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog).toContainText("arrival QR stays valid");
  await dialog.getByLabel("Correct email", { exact: true }).fill("Corrected@Example.com");
  await dialog.getByLabel("Reason / verification note").fill("Verified payment reference with guest"); await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Correct booking email" }).click();
  await expect(dialog).toHaveCount(0); expect(state.commands[0].payload.p_email).toBe("corrected@example.com");
  await expect(page.getByRole("status").filter({ hasText: "No email has been sent" })).toBeVisible();
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page.getByText("note: Support verified the booking", { exact: true })).toBeVisible();
});

test("empty setup supports keyboard dismissal and rejects unauthenticated refund HTTP requests", async ({ page, request }) => {
  await setup(page, false); await page.getByRole("button", { name: "Set up reservations" }).click();
  await expect(page.getByRole("dialog")).toBeVisible(); await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0); await expect(page.getByRole("button", { name: "Set up reservations" })).toBeFocused();
  const origin = new URL(page.url()).origin;
  const response = await request.post(`${origin}/api/admin/launch/refunds`, { headers: { Origin: origin }, data: {} });
  expect(response.status()).toBe(401); expect(response.headers()["cache-control"]).toContain("no-store");
});

test("manual waitlist tracks contact explicitly and blocks retries until refresh after uncertainty",async({page},info)=>{
  const state=await setup(page);await page.setViewportSize({width:320,height:850});
  await page.getByRole("tab",{name:"Waitlist",exact:true}).click();
  await expect(page.getByText("waiting@example.com",{exact:true})).toBeVisible();
  expect(state.commands).toHaveLength(0);
  await page.screenshot({path:info.outputPath("manual-waitlist.png"),fullPage:true});
  await page.getByRole("button",{name:"Mark Contacted",exact:true}).click();
  await expect(page.getByText("Follow-up recorded. No email sent, no place allocated.")).toBeVisible();
  expect(state.commands.at(-1)).toMatchObject({endpoint:"admin_follow_up_launch_waitlist",payload:{p_night:night,p_id:1,p_expected:"waiting",p_state:"contacted"}});
  state.fail=true;await page.getByRole("button",{name:"Close entry",exact:true}).click();
  await expect(page.getByRole("button",{name:"Close entry",exact:true})).toBeDisabled();
  state.fail=false;await page.getByRole("button",{name:"Refresh waitlist",exact:true}).click();
  await expect(page.getByRole("button",{name:"Close entry",exact:true})).toBeEnabled();
  await page.getByRole("button",{name:"Close entry",exact:true}).click();
  await expect(page.getByRole("button",{name:"Return to Waiting",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

const waitlistGuests = (states: string[]) => states.map((state, index) => ({ id: index + 1, email: `guest${index + 1}@example.com`, locale: "en", state, created_at: now }));
const waitlistRow = (page: Page, id: number) => page.getByRole("listitem").filter({ has: page.getByText(`guest${id}@example.com`, { exact: true }) });
const pageTop = (page: Page, id: number) => waitlistRow(page, id).evaluate(element => element.getBoundingClientRect().top + scrollY);
const waitlistCommands = (state: { commands: { endpoint: string; payload: Record<string, unknown> }[] }) => state.commands.filter(command => command.endpoint === "admin_follow_up_launch_waitlist").map(command => command.payload);

test("returning to the window keeps the waitlist in place and a click still reaches the aimed entry (#404)", async ({ page }) => {
  const state = await setup(page); state.waitlist = waitlistGuests(Array(10).fill("waiting"));
  await page.getByRole("tab", { name: "Waitlist", exact: true }).click();
  const target = waitlistRow(page, 8).getByRole("button", { name: "Mark Contacted", exact: true });
  await target.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => scrollY); expect(scrolled).toBeGreaterThan(0);
  const box = (await target.boundingBox())!;
  // Coming back from the mailbox, the press that focuses the window fires
  // "focus" just before its click lands on the row the founder aimed at.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  expect(waitlistCommands(state)).toEqual([{ p_night: night, p_id: 8, p_expected: "waiting", p_state: "contacted" }]);
  await expect(waitlistRow(page, 8).getByRole("status")).toHaveText("Follow-up recorded. No email sent, no place allocated.");
  // The section has no collapsible header that a stray click could close.
  await page.getByRole("heading", { name: "Manual waitlist", exact: true }).click();
  await expect(waitlistRow(page, 1)).toBeVisible();
});

test("a second click at the same spot never changes the entry again (#404)", async ({ page }) => {
  // Rehearsal C7: closing a contacted entry, then clicking again, reopened it.
  const state = await setup(page); state.waitlist = waitlistGuests(["waiting", "contacted", "waiting"]);
  await page.getByRole("tab", { name: "Waitlist", exact: true }).click();
  const close = waitlistRow(page, 2).getByRole("button", { name: "Close entry", exact: true });
  await close.scrollIntoViewIfNeeded();
  const box = (await close.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(waitlistRow(page, 2).getByText(/\bclosed\b/)).toBeVisible();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForLoadState("networkidle");
  expect(waitlistCommands(state)).toEqual([{ p_night: night, p_id: 2, p_expected: "contacted", p_state: "closed" }]);
  expect(state.waitlist.map(entry => entry.state)).toEqual(["waiting", "closed", "waiting"]);
  await expect(waitlistRow(page, 2).getByText(/\bclosed\b/)).toBeVisible();
});

test("waitlist feedback stays on the changed row, rows do not move, and the next action replaces it (#404)", async ({ page }) => {
  const state = await setup(page); state.waitlist = waitlistGuests(["waiting", "waiting", "waiting"]);
  await page.getByRole("tab", { name: "Waitlist", exact: true }).click();
  const before = await pageTop(page, 3);
  await waitlistRow(page, 2).getByRole("button", { name: "Mark Contacted", exact: true }).click();
  await expect(waitlistRow(page, 2).getByText(/\bcontacted\b/)).toBeVisible();
  expect(await pageTop(page, 3)).toBe(before);
  await expect(waitlistRow(page, 2).getByRole("status")).toHaveText("Follow-up recorded. No email sent, no place allocated.");
  await waitlistRow(page, 3).getByRole("button", { name: "Close entry", exact: true }).click();
  await expect(waitlistRow(page, 3).getByRole("status")).toHaveText("Follow-up recorded. No email sent, no place allocated.");
  await expect(page.getByText("Follow-up recorded.", { exact: false })).toHaveCount(1);
  // A refused change is reported on its own row and blocks further changes until refresh.
  state.waitlist[0].state = "closed";
  await waitlistRow(page, 1).getByRole("button", { name: "Mark Contacted", exact: true }).click();
  await expect(waitlistRow(page, 1).getByRole("alert")).toContainText("another founder changed this entry");
  await expect(page.getByText("Follow-up recorded.", { exact: false })).toHaveCount(0);
  await expect(waitlistRow(page, 3).getByRole("button", { name: "Return to Waiting", exact: true })).toBeDisabled();
  expect(waitlistCommands(state)).toHaveLength(3);
});

test("waitlist preserves signup order across pages and shows the empty state",async({page})=>{
  const state=await setup(page);state.waitlist=Array.from({length:101},(_,index)=>({id:index+1,email:`guest${index+1}@example.com`,locale:"en",state:"waiting",created_at:now}));
  await page.getByRole("tab",{name:"Waitlist",exact:true}).click();
  await expect(page.getByText("guest100@example.com",{exact:true})).toBeVisible();
  await expect(page.getByText("guest101@example.com",{exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Load next 100 waitlist entries"}).click();
  await expect(page.getByText("guest101@example.com",{exact:true})).toBeVisible();
  state.waitlist=[];await page.getByRole("button",{name:"Refresh waitlist",exact:true}).click();
  await expect(page.getByText("No waitlist signups yet.")).toBeVisible();
});

test("terminal night keeps the existing confirmed refund exception without configuration or organizer edits", async ({ page }) => {
  const state = await setup(page);
  state.row.ends_at = now;
  await page.getByRole("button", { name: "Refresh night" }).click();
  await expect(page.getByText("Ended", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Edit capacity|Edit reservation settings|Edit schedule|Postpone event|Cancel event/ })).toHaveCount(0);
  await openReservation(page);
  await page.getByRole("button", { name: "Refund full deposit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Refund full deposit", exact: true })).toBeDisabled();
  await dialog.getByLabel("Reason / verification note").fill("Verified post-event support exception");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Refund full deposit", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "asynchronous" })).toBeVisible();
  expect(state.commands).toEqual([{ endpoint: "admin_refund_launch_reservation", payload: { p_id: reservation, p_note: "Verified post-event support exception" } }]);
  await expect(page.getByText("Not recorded", { exact: true })).toBeVisible();
});
