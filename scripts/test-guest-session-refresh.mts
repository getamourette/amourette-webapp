import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mock } from "node:test";

// #675: a rate-limited token refresh must not delete a guest's identity, and a
// phone clock that is wrong, or that changes, must neither turn every read into
// a refresh nor leave a guest with a token the server no longer accepts.
//
// This runs the installed Supabase client, its storage and its background
// refreshes (wake-up recovery, 30-second ticker), the app's guest session and
// the app's Auth transport. Only the network below the transport is simulated,
// with synthetic users and tokens, and time is controlled: nothing here reaches
// a real Auth service.

// Timers follow elapsed time, as in a browser; the phone's clock is a separate
// value that a lock moves forward and that the guest can set to anything.
mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
let phoneClockMs = Date.UTC(2026, 11, 18, 21, 0, 0);
mock.method(Date, "now", () => phoneClockMs);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// The page's monotonic clock: it follows elapsed time, never a clock change.
let monotonicMs = 0;

// Lets pending promise chains and response bodies settle between timer steps.
async function settle() {
  for (let turn = 0; turn < 8; turn++) await new Promise(resolve => setImmediate(resolve));
}
async function advance(ms: number, step = 100) {
  for (let elapsed = 0; elapsed < ms; elapsed += step) {
    const slice = Math.min(step, ms - elapsed);
    monotonicMs += slice;
    phoneClockMs += slice;
    mock.timers.tick(slice);
    await settle();
  }
}

// The client reports transport failures on console.error; keep the output
// readable and free of anything but the scenario lines.
const consoleErrors: string[] = [];
mock.method(console, "error", (...args: unknown[]) => { consoleErrors.push(String(args[0])); });
// Two tabs of one browser share a storage key on purpose here; the client warns about it.
mock.method(console, "warn", () => {});
// A storage failure in one of the client's background refreshes: a browser
// logs it and goes on.
let unhandled = 0;
process.on("unhandledRejection", () => { unhandled++; });

class MemoryStorage {
  #items = new Map<string, string>();
  // A browser that still reads but refuses to store (quota), or to remove.
  refuseWrites = false;
  refuseRemovals = false;
  refuseReads = false;
  get length() { return this.#items.size; }
  key(index: number) { return [...this.#items.keys()][index] ?? null; }
  getItem(key: string) {
    if (this.refuseReads) throw new DOMException("The operation is insecure.", "SecurityError");
    return this.#items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.refuseWrites) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    this.#items.set(key, String(value));
  }
  removeItem(key: string) {
    if (this.refuseRemovals) throw new DOMException("The operation is insecure.", "SecurityError");
    this.#items.delete(key);
  }
  clear() { this.#items.clear(); }
}

// The smallest browser the client needs to take its browser paths: localStorage
// persistence and the visibility-driven background refresh.
type Browser = EventTarget & { localStorage: MemoryStorage; location: { href: string; hash: string } };
const tab = { visibilityState: "visible" as "visible" | "hidden", activeElement: null as { value: string } | null };
const realNavigator = globalThis.navigator;
const setOnline = (onLine: boolean | null) =>
  Object.defineProperty(globalThis, "navigator", { value: onLine === null ? realNavigator : { onLine }, configurable: true });
function openBrowser(): Browser {
  const browser = Object.assign(new EventTarget(), {
    localStorage: new MemoryStorage(),
    location: { href: "https://app.example.com/v/synthetic-venue", hash: "" },
  });
  Object.assign(globalThis, { window: browser, localStorage: browser.localStorage, document: tab });
  tab.visibilityState = "visible";
  tab.activeElement = null;
  setOnline(null);
  return browser;
}
openBrowser();

const { createClient, isAuthApiError, isAuthRetryableFetchError } = await import("@supabase/supabase-js");
// @ts-expect-error Node's direct TypeScript runner requires the file extension.
const { createAuthTransport } = await import("../lib/auth-fetch.ts");
// @ts-expect-error Node's direct TypeScript runner requires the file extension.
const { withAuthRequestTimeout } = await import("../lib/auth-request-timeout.ts");
// The client tests once per page load whether localStorage takes a write, and
// remembers the answer. A page that picks its storage by itself therefore gets
// its own copy of the client here, as a real page load does.
const requireFromHere = createRequire(import.meta.url);
function createClientAsOnPageLoad() {
  for (const id of Object.keys(requireFromHere.cache)) if (id.includes("/node_modules/@supabase/")) delete requireFromHere.cache[id];
  return (requireFromHere("@supabase/supabase-js") as { createClient: typeof createClient }).createClient;
}
// @ts-expect-error Node's direct TypeScript runner requires the file extension.
const { browserIdentityMarker, createGuestSession, GuestSessionEndedError } = await import("../lib/guest-session.ts");

type RefreshMode = "ok" | "429-json" | "429-html" | "503" | "offline" | "not-found" | "already-used" | "session-missing";
type Account = { id: string; anonymous: boolean };
type Grant = { account: Account; aal: "aal1" | "aal2" };
type Call = { at: number; kind: "signup" | "refresh" | "password" | "data" | "other"; asUser?: boolean };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const rateLimited = (html: boolean) => html
  ? new Response("<html><body><h1>429 Too Many Requests</h1></body></html>", { status: 429, headers: { "content-type": "text/html" } })
  : json(429, { code: 429, error_code: "over_request_rate_limit", msg: "Request rate limit reached" });
const refused = (status: number, code: string) => json(status, { code: status, error_code: code, msg: `Synthetic refusal: ${code}` });
const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const claims = (accessToken: string) => JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString()) as { sub: string; aal: string };

let serial = 0;

// A stand-in for Supabase Auth and the database API, with its own clock.
// `aheadMs` is how far the phone's clock runs ahead of it (negative: behind).
function createServer(aheadMs: number) {
  const now = () => Date.now() - aheadMs;
  const calls: Call[] = [];
  const accounts = new Map<string, Account>();
  const active = new Map<string, Grant>(); // refresh token -> who it belongs to
  const child = new Map<string, string>(); // rotated refresh token -> the token that replaced it
  const accessExpiry = new Map<string, number>(); // access token -> real expiry, server clock (ms)
  const bearer = (init?: RequestInit) => new Headers(init?.headers).get("authorization")?.replace(/^Bearer /, "") ?? "";
  const isLive = (accessToken: string) => (accessExpiry.get(accessToken) ?? 0) > now();
  const server = {
    calls,
    refresh: "ok" as RefreshMode,
    signup: "ok" as "ok" | "429-json",
    password: "ok" as "ok" | "429-json",
    // Refresh requests answered normally before `refresh` applies; null means all.
    refreshBudget: null as number | null,
    count: (kind: Call["kind"]) => calls.filter(call => call.kind === kind).length,
    isLive,
    founder: { id: "", password: "synthetic-founder-password", email: "founder@example.com", factorId: "synthetic-factor" },
    // The phone's clock is set to another time; Auth's clock does not move.
    movePhoneClock(deltaMs: number) { phoneClockMs += deltaMs; aheadMs += deltaMs; },
    // A session as Auth would have issued it, for a browser that already holds one.
    issueFor: (accountId: string) => issue({ account: accounts.get(accountId)!, aal: "aal1" }),
    registerGuest: () => register(true),
    // The fragment of a password recovery link, as Auth redirects to it.
    recoveryFragment() {
      const session = issue({ account: accounts.get(server.founder.id)!, aal: "aal1" });
      return `#access_token=${session.access_token}&refresh_token=${session.refresh_token}&expires_in=3600&expires_at=${session.expires_at}&token_type=bearer&type=recovery`;
    },
    transport: (async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      const grant = url.searchParams.get("grant_type");
      if (url.pathname.startsWith("/rest/v1/")) {
        const asUser = isLive(bearer(init));
        calls.push({ at: Date.now(), kind: "data", asUser });
        // Without a live user token the request is the `anon` role, which has no grant.
        return asUser ? json(200, []) : json(401, { code: "42501", message: "permission denied for table presence" });
      }
      const kind: Call["kind"] = url.pathname.endsWith("/signup") ? "signup"
        : grant === "refresh_token" ? "refresh" : grant === "password" ? "password" : "other";
      calls.push({ at: Date.now(), kind });
      if (kind === "signup") {
        if (server.signup === "429-json") return rateLimited(false);
        return json(200, issue({ account: register(true), aal: "aal1" }));
      }
      if (kind === "password") {
        if (server.password === "429-json") return rateLimited(false);
        if (body.password !== server.founder.password) return refused(400, "invalid_credentials");
        return json(200, issue({ account: accounts.get(server.founder.id)!, aal: "aal1" }));
      }
      if (kind === "refresh") {
        const budgeted = server.refreshBudget !== null && server.refreshBudget > 0;
        if (budgeted) server.refreshBudget!--;
        const mode = budgeted ? "ok" : server.refresh;
        if (mode === "offline") throw new TypeError("Failed to fetch");
        if (mode === "503") return new Response("Service unavailable", { status: 503 });
        if (mode === "429-json" || mode === "429-html") return rateLimited(mode === "429-html");
        if (mode === "not-found") return refused(400, "refresh_token_not_found");
        if (mode === "already-used") return refused(400, "refresh_token_already_used");
        if (mode === "session-missing") return refused(403, "session_not_found");
        const presented = String(body.refresh_token);
        const holder = active.get(presented);
        if (holder) {
          active.delete(presented);
          const session = issue(holder);
          child.set(presented, session.refresh_token);
          return json(200, session);
        }
        // Auth answers the parent of the active token with that active token
        // (a concurrent refresh from another tab); anything older is refused.
        const replacement = child.get(presented);
        const owner = replacement ? active.get(replacement) : undefined;
        if (replacement && owner) return json(200, issue(owner, replacement));
        return refused(400, "refresh_token_already_used");
      }
      if (url.pathname.endsWith("/logout")) return new Response(null, { status: 204 });
      if (url.pathname.endsWith("/user")) {
        const token = bearer(init);
        return isLive(token) ? json(200, user(accounts.get(claims(token).sub)!)) : refused(403, "bad_jwt");
      }
      if (url.pathname.endsWith(`/factors/${server.founder.factorId}/challenge`)) {
        return json(200, { id: "synthetic-challenge", type: "totp", expires_at: Math.floor(now() / 1000) + 300 });
      }
      if (url.pathname.endsWith(`/factors/${server.founder.factorId}/verify`)) {
        if (body.code !== "000000") return refused(422, "mfa_verification_failed");
        return json(200, issue({ account: accounts.get(server.founder.id)!, aal: "aal2" }));
      }
      return refused(404, "not_found");
    }) as typeof fetch,
  };
  function register(anonymous: boolean) {
    const id = `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`;
    const account = { id, anonymous };
    accounts.set(id, account);
    return account;
  }
  function user(account: Account) {
    return {
      id: account.id, aud: "authenticated", role: "authenticated", is_anonymous: account.anonymous,
      app_metadata: {}, user_metadata: {}, created_at: new Date(now()).toISOString(),
      factors: account.anonymous ? [] : [{ id: server.founder.factorId, factor_type: "totp", status: "verified" }],
    };
  }
  function issue(holder: Grant, refreshToken = `synthetic-refresh-${++serial}`) {
    const issuedAt = Math.floor(now() / 1000);
    const expiresAt = issuedAt + 3600;
    const accessToken = [segment({ alg: "none" }), segment({ sub: holder.account.id, exp: expiresAt, aal: holder.aal, n: ++serial }), segment("synthetic")].join(".");
    accessExpiry.set(accessToken, expiresAt * 1000);
    active.set(refreshToken, holder);
    return { access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: expiresAt, refresh_token: refreshToken, user: user(holder.account) };
  }
  server.founder.id = register(false).id;
  return server;
}

type Server = ReturnType<typeof createServer>;

// One tab of the app: the client built as `lib/supabase.ts` builds it and the
// guest session wired as `lib/auth.ts` wires it. A "base" tab is built as
// `lib/supabase.ts` builds it on main: the request timeout and the client's own
// storage, nothing of this change.
type Wiring = "app" | "base";
function openTab(url: string, server: Server, random: () => number, wiring: Wiring = "app") {
  const page = { restarts: 0 };
  const transport = wiring === "base"
    ? { fetch: withAuthRequestTimeout(url, undefined, server.transport) as typeof fetch, storage: undefined }
    : createAuthTransport(url, { base: server.transport, random, monotonic: () => monotonicMs, restart: () => { page.restarts++; } });
  const create = transport.storage ? createClient : createClientAsOnPageLoad();
  const client = create(url, "synthetic-publishable-key", {
    db: { timeout: 15_000 },
    auth: { storage: transport.storage },
    global: { fetch: transport.fetch },
  });
  const guest = createGuestSession(client.auth, browserIdentityMarker);
  const events: string[] = [];
  client.auth.onAuthStateChange((event, session) => {
    events.push(event);
    guest.observeUser(session?.user ?? null);
  });
  return { client, guest, events, page };
}

let phones = 0;
type PhoneOptions = {
  aheadMs?: number;
  random?: () => number;
  wiring?: Wiring;
  // What the browser already holds or shows before the app's page loads.
  before?: (context: { browser: Browser; server: Server; storageKey: string }) => void;
};
async function openPhone({ aheadMs = 0, random = () => 0.5, wiring = "app", before }: PhoneOptions = {}) {
  const browser = openBrowser();
  const url = `https://phone-${++phones}.supabase.test`;
  const storageKey = `sb-phone-${phones}-auth-token`;
  const server = createServer(aheadMs);
  before?.({ browser, server, storageKey });
  const first = openTab(url, server, random, wiring);
  await settle();
  const stored = () => JSON.parse(browser.localStorage.getItem(storageKey) ?? "null") as
    { refresh_token: string; expires_at: number; user?: { id: string } } | null;
  const visibility = async (state: "visible" | "hidden") => {
    tab.visibilityState = state;
    browser.dispatchEvent(new Event("visibilitychange"));
    await settle();
  };
  return {
    ...first,
    server,
    browser,
    storedUserId: () => stored()?.user?.id ?? null,
    storedRefreshToken: () => stored()?.refresh_token ?? null,
    storedExpiry: () => (stored()?.expires_at ?? 0) * 1000,
    openTab: async () => { const opened = openTab(url, server, random, wiring); await settle(); return opened; },
    // The phone is locked: the page is hidden, its timers stop and the clock
    // moves on. Phones differ on whether the page's monotonic clock counts the
    // time asleep. Unlocking makes the client recover the session in the background.
    lock: async (ms: number, { monotonicPaused = false } = {}) => {
      await visibility("hidden");
      phoneClockMs += ms;
      if (!monotonicPaused) monotonicMs += ms;
    },
    unlock: () => visibility("visible"),
    refreshTimes: (since: number) => server.calls.filter(call => call.kind === "refresh" && call.at >= since).map(call => (call.at - since) / 1000),
  };
}

type Phone = Awaited<ReturnType<typeof openPhone>>;
type Tab = ReturnType<typeof openTab>;
// The page is closed or reloaded: its client stops; the stored session stays.
const closeTab = (closed: Tab) => closed.client.auth.dispose();
type Outcome<T> = { done: boolean; value?: T; error?: unknown };
function watch<T>(promise: Promise<T>): Outcome<T> {
  const outcome: Outcome<T> = { done: false };
  promise.then(value => { outcome.done = true; outcome.value = value; }, error => { outcome.done = true; outcome.error = error; });
  return outcome;
}
async function until(done: () => boolean, limitMs: number) {
  for (let elapsed = 0; elapsed < limitMs && !done(); elapsed += 100) await advance(100);
}
// Awaits a client call while time passes: the client's retries run on timers.
async function drive<T>(promise: PromiseLike<T>, limitMs = 2 * MINUTE): Promise<T> {
  const outcome = watch(Promise.resolve(promise));
  await settle();
  await until(() => outcome.done, limitMs);
  assert.ok(outcome.done, "the call finished in time");
  if (outcome.error) throw outcome.error;
  return outcome.value as T;
}
async function firstVisit(phone: Phone) {
  const pending = watch(phone.guest.ensure());
  await until(() => pending.done, 5_000);
  assert.ok(pending.value, "the first visit signs in");
  return pending.value;
}
// What an open room does every five seconds and when it wakes up: a database
// read. It asks the client for the access token, never the guest session.
const roomRead = (reader: Tab) => { void reader.client.from("presence").select("id").then(() => {}, () => {}); };
// Reads the session as a page would and checks the server still accepts its token.
async function liveRead(phone: Phone, reader: Tab, userId: string, label: string) {
  const { data } = await drive(reader.client.auth.getSession());
  assert.equal(data.session?.user.id, userId, `${label}: the same guest`);
  assert.ok(phone.server.isLive(data.session!.access_token), `${label}: a token the server still accepts`);
}
const seconds = (values: number[]) => values.map(value => value.toFixed(1)).join(", ");

const scenarios: Array<[string, () => Promise<string | void>]> = [];
const scenario = (name: string, run: () => Promise<string | void>) => { scenarios.push([name, run]); };

// --- Rate-limited refresh, guest ---------------------------------------------

// An hour with the phone locked, then a page asks for the session while the
// refresh is rate limited: the guest keeps her identity, is told she is
// reconnecting and is herself again afterwards.
for (const mode of ["429-json", "429-html"] as const) {
  scenario(`rate-limited refresh (${mode}): a page that asks for the session keeps the guest and recovers her`, async () => {
    const phone = await openPhone();
    const me = await firstVisit(phone);
    await phone.lock(61 * MINUTE);
    phone.server.refresh = mode;
    const woke = Date.now();
    await phone.unlock(); // the client refreshes in the background first
    const pending = watch(phone.guest.ensure());
    await advance(40_000);
    assert.equal(phone.storedUserId(), me.id, "the stored session survives the rate-limited refresh");
    assert.equal(phone.guest.getState(), "reconnecting", "the guest is told she is reconnecting");
    assert.equal(pending.done, false, "the page keeps waiting instead of failing");
    assert.ok(!phone.events.includes("SIGNED_OUT"), "the client did not sign her out");
    assert.equal(phone.server.count("signup"), 1, "no new anonymous user");

    phone.server.refresh = "ok";
    await until(() => pending.done, 3 * MINUTE);
    assert.equal(pending.value?.id, me.id, "the same guest once the service answers");
    assert.equal(phone.guest.getState(), "ok");
    assert.equal(phone.storedUserId(), me.id);
    assert.equal(phone.server.count("signup"), 1, "still no new anonymous user");
    return `network refresh attempts at ${seconds(phone.refreshTimes(woke))} s after wake-up; recovered ${((Date.now() - woke) / 1000).toFixed(0)} s after wake-up`;
  });
}

// The room that was already open: waking up, it reads the database again and
// nothing asks for the guest session. Recovery is the client's own.
scenario("rate-limited refresh: an open room that wakes up keeps the guest and its reads recover", async () => {
  const phone = await openPhone();
  const me = await firstVisit(phone);
  roomRead(phone);
  await advance(1_000);
  assert.equal(phone.server.calls.at(-1)?.asUser, true, "the room reads as the guest");
  await phone.lock(61 * MINUTE);
  phone.server.refresh = "429-json";
  const woke = Date.now();
  await phone.unlock();
  for (let elapsed = 0; elapsed < 6 * MINUTE; elapsed += 5_000) {
    if (elapsed === 4 * MINUTE) phone.server.refresh = "ok";
    roomRead(phone);
    await advance(5_000);
  }
  const reads = phone.server.calls.filter(call => call.kind === "data" && call.at >= woke);
  const limitedReads = reads.filter(call => call.at < woke + 4 * MINUTE);
  assert.ok(limitedReads.length > 20 && limitedReads.every(call => !call.asUser), "while limited, reads go out without her token and the server refuses them");
  const recoveredAt = reads.find(call => call.asUser)?.at ?? 0;
  assert.equal(phone.storedUserId(), me.id, "the session was never deleted");
  assert.ok(!phone.events.includes("SIGNED_OUT"));
  assert.equal(phone.server.count("signup"), 1);
  assert.ok(recoveredAt, "a later read carries her token again");
  await liveRead(phone, phone, me.id, "after recovery");
  assert.equal(phone.guest.getState(), "ok", "nothing asked for the guest session: no notice is shown on this path");
  const times = phone.refreshTimes(woke);
  return `refresh requests at ${seconds(times)} s; service back at 240 s, reads recovered at ${((recoveredAt - woke) / 1000).toFixed(0)} s; guest state stayed "ok" (no "Reconnecting" notice on this path)`;
});

scenario("rate-limited background refreshes alone (no page asks) keep the session", async () => {
  const phone = await openPhone();
  const me = await firstVisit(phone);
  // Visible page, token about to expire: the 30-second ticker refreshes it.
  phone.server.refresh = "429-json";
  await advance(57 * MINUTE, 1_000);
  await advance(10 * MINUTE, 1_000);
  assert.ok(phone.server.count("refresh") > 0, "the ticker tried to refresh");
  assert.equal(phone.storedUserId(), me.id, "the ticker did not delete the expired session");
  assert.ok(!phone.events.includes("SIGNED_OUT"));
  phone.server.refresh = "ok";
  await advance(3 * MINUTE, 1_000);
  await liveRead(phone, phone, me.id, "after the ticker recovered");
  assert.equal(phone.server.count("signup"), 1);
});

scenario("retries after a rate limit are spaced, jittered and never multiplied", async () => {
  const run = async (random: () => number) => {
    const phone = await openPhone({ random });
    const me = await firstVisit(phone);
    await phone.lock(61 * MINUTE);
    phone.server.refresh = "429-json";
    const woke = Date.now();
    await phone.unlock();
    // Every page asks at once, as a room does when it wakes up.
    const pending = watch(Promise.all([
      phone.guest.ensure(), phone.guest.ensure(),
      ...Array.from({ length: 20 }, () => phone.client.auth.getSession()),
    ]));
    await advance(1_000);
    assert.equal(phone.server.count("refresh"), 1, "concurrent readers share one refresh request");
    await advance(10 * MINUTE - 1_000);
    assert.equal(phone.storedUserId(), me.id, "ten rate-limited minutes later the session is still there");
    assert.equal(pending.done, false);
    return phone.refreshTimes(woke);
  };
  const low = await run(() => 0);
  const high = await run(() => 0.999);
  const gapsOf = (times: number[]) => times.slice(1).map((time, index) => time - times[index]);
  for (const times of [low, high]) {
    assert.ok(Math.min(...gapsOf(times)) >= 5, `at least 5 s between two refresh requests, got ${seconds(gapsOf(times))}`);
    assert.ok(Math.max(...gapsOf(times)) <= 171, `at most 171 s between two refresh requests, got ${seconds(gapsOf(times))}`);
    assert.ok(times.length <= 12, `at most 12 refresh requests in ten minutes, got ${times.length}`);
  }
  assert.notDeepEqual(low, high, "the random draw moves the retries");
  return `10 rate-limited minutes: ${low.length} requests at ${seconds(low)} s (low draw), ${high.length} at ${seconds(high)} s (high draw); longest gap ${Math.max(...gapsOf(low), ...gapsOf(high)).toFixed(1)} s`;
});

// The client holds a failed refresh for a minute of the phone's clock. Set
// back two hours meanwhile, that minute would last two hours.
for (const path of ["a page waiting for the session", "an open room"] as const) {
  scenario(`rate limit, then the clock is set back two hours: ${path} recovers when the service is back`, async () => {
    const phone = await openPhone();
    const me = await firstVisit(phone);
    await phone.lock(4 * HOUR);
    phone.server.refresh = "429-json";
    await phone.unlock();
    const waiting = path === "an open room" ? null : watch(phone.guest.ensure());
    if (!waiting) roomRead(phone);
    await advance(40_000);
    assert.equal(phone.storedUserId(), me.id);

    phone.server.movePhoneClock(-2 * HOUR); // the token is still three hours past its expiry
    phone.server.refresh = "ok";
    const before = phone.server.count("refresh");
    let current: Tab = phone;
    for (let elapsed = 0; elapsed < 3 * MINUTE; elapsed += 5_000) {
      if (!waiting) roomRead(current);
      await advance(5_000);
      if (current.page.restarts > 0 && current === phone) {
        // The page reloads: a new client on the same stored session.
        await closeTab(phone);
        current = await phone.openTab();
        if (waiting) { const again = watch(current.guest.ensure()); await until(() => again.done, MINUTE); assert.equal(again.value?.id, me.id); }
      }
    }
    assert.equal(phone.page.restarts, 1, "the page restarted once, because the clock went back during a failed refresh");
    assert.ok(phone.server.count("refresh") > before, "the refresh reached the network within three minutes");
    await liveRead(phone, current, me.id, "after the restart");
    assert.equal(current.page.restarts, 0, "and it does not restart again");
    assert.equal(phone.server.count("signup"), 1);
  });
}

// A reload offline shows the browser's error page, and one while she types loses
// her text: the restart waits for the first read after that.
for (const [reason, hold, release] of [
  ["the phone is offline", () => setOnline(false), () => setOnline(true)],
  ["she is typing", () => { tab.activeElement = { value: "synthetic draft" }; }, () => { tab.activeElement = { value: "" }; }],
] as const) {
  scenario(`rate limit, then the clock is set back two hours: the restart waits while ${reason}`, async () => {
    const phone = await openPhone();
    const me = await firstVisit(phone);
    await phone.lock(4 * HOUR);
    phone.server.refresh = "429-json";
    await phone.unlock();
    roomRead(phone);
    await advance(40_000);
    hold();
    phone.server.movePhoneClock(-2 * HOUR);
    phone.server.refresh = "ok";
    for (let elapsed = 0; elapsed < MINUTE; elapsed += 5_000) { roomRead(phone); await advance(5_000); }
    assert.equal(phone.page.restarts, 0, `no reload while ${reason}`);
    assert.equal(phone.storedUserId(), me.id);
    release();
    for (let elapsed = 0; elapsed < 30_000 && phone.page.restarts === 0; elapsed += 5_000) { roomRead(phone); await advance(5_000); }
    assert.equal(phone.page.restarts, 1, "the page restarts at the first read after that");
    await closeTab(phone);
    await liveRead(phone, await phone.openTab(), me.id, "after the restart");
    assert.equal(phone.server.count("signup"), 1);
  });
}

// --- The phone's clock ---------------------------------------------------------

// Wrong by two hours and staying so: expiry follows the hour that really passed.
for (const [label, aheadMs] of [["ahead", 2 * HOUR], ["behind", -2 * HOUR]] as const) {
  scenario(`a clock two hours ${label} refreshes once per real hour, not on every read`, async () => {
    const phone = await openPhone({ aheadMs });
    const me = await firstVisit(phone);
    let reads = 0;
    const read = () => liveRead(phone, phone, me.id, `read ${++reads}`);
    for (let index = 0; index < 40; index++) { await read(); await advance(15_000, 1_000); }
    assert.equal(phone.server.count("refresh"), 0, "40 reads in the first ten minutes refresh nothing");
    await advance(45 * MINUTE, 1_000);
    assert.equal(phone.server.count("refresh"), 0, "no refresh while the token has minutes left");
    await advance(6 * MINUTE, 1_000);
    await read();
    assert.equal(phone.server.count("refresh"), 1, "one refresh as the hour really ends");
    for (let index = 0; index < 20; index++) { await read(); await advance(15_000, 1_000); }
    assert.equal(phone.server.count("refresh"), 1, "and none on the reads that follow");
    assert.equal(phone.server.count("signup"), 1);
    return `${reads} reads over 66 min, ${phone.server.count("refresh")} refresh`;
  });
}

// Two hours ahead when she signed up, locked for 61 real minutes, and the clock
// is corrected meanwhile: the token is dead and must not be handed out.
for (const variant of ["same page, monotonic clock paused while locked", "same page, monotonic clock running", "page reopened"] as const) {
  scenario(`a clock two hours ahead at sign-up and corrected while locked: no dead token (${variant})`, async () => {
    const phone = await openPhone({ aheadMs: 2 * HOUR });
    const me = await firstVisit(phone);
    await phone.lock(61 * MINUTE, { monotonicPaused: variant.includes("paused") });
    phone.server.movePhoneClock(-2 * HOUR);
    let reader: Tab = phone;
    if (variant === "page reopened") { await closeTab(phone); reader = await phone.openTab(); } else await phone.unlock();
    await liveRead(phone, reader, me.id, "after the correction");
    assert.equal(phone.server.count("refresh"), 1, "one refresh replaced the expired token");
    assert.ok(Math.abs(phone.storedExpiry() - (Date.now() + HOUR)) < 5_000, "the new session expires in one hour on the corrected clock");
    for (let index = 0; index < 20; index++) { await liveRead(phone, reader, me.id, `read ${index}`); await advance(15_000, 1_000); }
    assert.equal(phone.server.count("refresh"), 1, "and the reads that follow refresh nothing");
    assert.equal(phone.server.count("signup"), 1);
  });
}

// Where the page's monotonic clock stops during sleep, a correction as long as
// the sleep leaves the phone's clock and the monotonic clock in step: around two
// hours of sleep for a two-hour correction, the page sees no change at all.
for (const minutes of [61, 119, 120, 121, 125]) {
  scenario(`a clock two hours ahead corrected during a ${minutes}-minute sleep, monotonic clock paused: no dead token on the same page`, async () => {
    const phone = await openPhone({ aheadMs: 2 * HOUR });
    const me = await firstVisit(phone);
    await phone.lock(minutes * MINUTE, { monotonicPaused: true });
    phone.server.movePhoneClock(-2 * HOUR);
    await phone.unlock();
    await liveRead(phone, phone, me.id, "after the wake-up");
    assert.equal(phone.server.count("refresh"), 1, "one refresh replaced the expired token");
    assert.ok(Math.abs(phone.storedExpiry() - (Date.now() + HOUR)) < 5_000, "the new session expires in one hour on the corrected clock");
    for (let index = 0; index < 20; index++) { await liveRead(phone, phone, me.id, `read ${index}`); await advance(15_000, 1_000); }
    assert.equal(phone.server.count("refresh"), 1, "and the reads that follow refresh nothing");
    assert.equal(phone.server.count("signup"), 1);
  });
}

// The clock changes while the page stays open and visible.
for (const [label, aheadMs, moveMs] of [
  ["two hours ahead, then corrected", 2 * HOUR, -2 * HOUR],
  ["right, then set back two hours", 0, -2 * HOUR],
  ["right, then set two hours ahead", 0, 2 * HOUR],
] as const) {
  scenario(`a clock changed during the session (${label}): every token handed out is still accepted`, async () => {
    const phone = await openPhone({ aheadMs });
    const me = await firstVisit(phone);
    await advance(10 * MINUTE, 1_000);
    phone.server.movePhoneClock(moveMs);
    for (let minute = 10; minute < 70; minute++) { await liveRead(phone, phone, me.id, `minute ${minute}`); await advance(MINUTE, 1_000); }
    assert.ok(phone.server.count("refresh") <= 3, `a few refreshes, not one per read: ${phone.server.count("refresh")}`);
    assert.equal(phone.server.count("signup"), 1);
    return `${phone.server.count("refresh")} refreshes in 70 min`;
  });
}

// A wrong clock that stays wrong, across locks and reloads: the cost is bounded.
// A wake-up costs one refresh whether or not the page's monotonic clock counted
// the sleep, because the page cannot tell which (the scenarios above).
for (const [label, aheadMs] of [["ahead", 2 * HOUR], ["behind", -2 * HOUR]] as const) {
  scenario(`a clock two hours ${label}: one check per wake-up and per reload, never one per read`, async () => {
    const phone = await openPhone({ aheadMs });
    const me = await firstVisit(phone);
    let wakes = 0;
    for (const monotonicPaused of [false, true, false, true]) {
      await phone.lock(5 * MINUTE, { monotonicPaused });
      await phone.unlock();
      wakes++;
      for (let index = 0; index < 5; index++) { await liveRead(phone, phone, me.id, `wake-up ${wakes}, read ${index}`); await advance(15_000, 1_000); }
      assert.equal(phone.server.count("refresh"), wakes, `wake-up ${wakes}: one refresh checked the clock, and five reads added none`);
    }
    await closeTab(phone);
    const reopened = await phone.openTab();
    for (let index = 0; index < 20; index++) { await liveRead(phone, reopened, me.id, `read ${index}`); await advance(15_000, 1_000); }
    assert.equal(phone.server.count("refresh"), wakes + 1, "a reload checks once, then reads refresh nothing");
    assert.equal(phone.server.count("signup"), 1);
  });
}

// A phone on time pays nothing for this: its session is stored as Auth sent it.
scenario("a phone on time wakes up without a refresh", async () => {
  const phone = await openPhone();
  const me = await firstVisit(phone);
  for (const monotonicPaused of [false, true, false, true]) {
    await phone.lock(5 * MINUTE, { monotonicPaused });
    await phone.unlock();
    for (let index = 0; index < 5; index++) { await liveRead(phone, phone, me.id, "after a wake-up"); await advance(15_000, 1_000); }
  }
  assert.equal(phone.server.count("refresh"), 0, "four wake-ups, twenty reads, no refresh");
});

scenario("a clock two hours behind: a page reopened after the real hour gets a new token", async () => {
  const phone = await openPhone({ aheadMs: -2 * HOUR });
  const me = await firstVisit(phone);
  await phone.lock(61 * MINUTE);
  await closeTab(phone);
  const reopened = await phone.openTab();
  await liveRead(phone, reopened, me.id, "after reopening");
  assert.equal(phone.server.count("signup"), 1);
});

// Sessions stored before this change carry Auth's `expires_at` and nothing else.
scenario("a session stored before this change is used as it is, and a wrong clock is caught at its first refresh", async () => {
  const seeded = async (aheadMs: number) => {
    let userId = "";
    const phone = await openPhone({ aheadMs, before: ({ browser, server, storageKey }) => {
      const account = server.registerGuest();
      userId = account.id;
      browser.localStorage.setItem(storageKey, JSON.stringify(server.issueFor(account.id)));
    } });
    return { phone, userId };
  };
  const right = await seeded(0);
  for (let index = 0; index < 20; index++) { await liveRead(right.phone, right.phone, right.userId, `read ${index}`); await advance(15_000, 1_000); }
  assert.equal(right.phone.server.count("refresh"), 0, "a right clock: nothing changes, no refresh");

  const ahead = await seeded(2 * HOUR);
  for (let index = 0; index < 20; index++) { await liveRead(ahead.phone, ahead.phone, ahead.userId, `read ${index}`); await advance(15_000, 1_000); }
  assert.equal(ahead.phone.server.count("refresh"), 1, "two hours ahead: the first read refreshes, as before, and the reads that follow do not");
  assert.equal(right.phone.server.count("signup") + ahead.phone.server.count("signup"), 0, "the stored guests are kept");
});

scenario("two tabs on a phone two hours ahead do not make each other refresh", async () => {
  const phone = await openPhone({ aheadMs: 2 * HOUR });
  const me = await firstVisit(phone);
  const second = await phone.openTab();
  for (let index = 0; index < 20; index++) {
    await liveRead(phone, phone, me.id, `first tab, read ${index}`);
    await liveRead(phone, second, me.id, `second tab, read ${index}`);
    await advance(15_000, 1_000);
  }
  assert.equal(phone.server.count("refresh"), 1, "the second tab checked the clock once when it opened; nothing since");
});

scenario("a clock two hours ahead under a rate limit keeps the guest too", async () => {
  const phone = await openPhone({ aheadMs: 2 * HOUR });
  const me = await firstVisit(phone);
  await phone.lock(61 * MINUTE);
  phone.server.refresh = "429-json";
  await phone.unlock();
  const pending = watch(phone.guest.ensure());
  await advance(2 * MINUTE);
  assert.equal(phone.storedUserId(), me.id);
  phone.server.refresh = "ok";
  await until(() => pending.done, 3 * MINUTE);
  assert.equal(pending.value?.id, me.id);
  assert.equal(phone.server.count("signup"), 1);
});

// --- Unchanged behaviour -------------------------------------------------------

for (const mode of ["503", "offline"] as const) {
  scenario(`an outage (${mode}) still keeps the guest and recovers her`, async () => {
    const phone = await openPhone();
    const me = await firstVisit(phone);
    await phone.lock(61 * MINUTE);
    phone.server.refresh = mode;
    const woke = Date.now();
    await phone.unlock();
    const pending = watch(phone.guest.ensure());
    await advance(40_000);
    assert.equal(phone.storedUserId(), me.id);
    assert.equal(phone.guest.getState(), "reconnecting");
    const during = phone.refreshTimes(woke).length;
    phone.server.refresh = "ok";
    await until(() => pending.done, 3 * MINUTE);
    assert.equal(pending.value?.id, me.id);
    assert.equal(phone.server.count("signup"), 1);
    return `${during} refresh requests in the first 40 s (the client's own backoff, unchanged)`;
  });
}

for (const mode of ["not-found", "already-used", "session-missing"] as const) {
  scenario(`a refused refresh token (${mode}) still ends the session, with no new guest`, async () => {
    const phone = await openPhone();
    const me = await firstVisit(phone);
    await phone.lock(61 * MINUTE);
    phone.server.refresh = mode;
    await phone.unlock();
    const pending = watch(phone.guest.ensure());
    await until(() => pending.done, MINUTE);
    assert.ok(pending.error instanceof GuestSessionEndedError, "the guest is told her session ended");
    assert.equal(phone.guest.getState(), "ended");
    assert.equal(phone.storedUserId(), null, "the refused session is gone");
    assert.equal(phone.server.count("signup"), 1, "nothing signed in behind her back");
    const again = watch(phone.guest.ensure());
    await until(() => again.done, MINUTE);
    assert.ok(again.error instanceof GuestSessionEndedError, "asking again does not create a guest either");
    assert.equal(phone.server.count("signup"), 1);

    // Only her own choice starts a new identity.
    phone.guest.forgetIdentity();
    const fresh = watch(phone.guest.ensure());
    await until(() => fresh.done, MINUTE);
    assert.ok(fresh.value && fresh.value.id !== me.id);
    assert.equal(phone.server.count("signup"), 2);
  });
}

scenario("a first visit signs in once, and a rate-limited sign-up is reported as it is", async () => {
  const phone = await openPhone();
  phone.server.signup = "429-json";
  const refusedVisit = watch(phone.guest.ensure());
  await until(() => refusedVisit.done, MINUTE);
  assert.ok(isAuthApiError(refusedVisit.error) && refusedVisit.error.status === 429, "the sign-up refusal reaches the page");
  assert.equal(phone.storedUserId(), null);
  assert.equal(phone.server.count("signup"), 1, "the refused sign-up is not repeated on its own");

  phone.server.signup = "ok";
  const [a, b] = [watch(phone.guest.ensure()), watch(phone.guest.ensure())];
  await until(() => a.done && b.done, MINUTE);
  assert.ok(a.value && a.value.id === b.value?.id, "the retry signs in, once for both callers");
  assert.equal(phone.server.count("signup"), 2, "the retry reached Auth at once: sign-up is not held back");
  assert.equal(phone.storedUserId(), a.value.id);
  assert.ok(Math.abs(phone.storedExpiry() - (Date.now() + HOUR)) < 5_000, "the new session expires one hour from now on this phone");
});

scenario("two tabs refreshing the same expired session end on the same guest", async () => {
  for (const secondTabLimited of [false, true]) {
    const phone = await openPhone();
    const me = await firstVisit(phone);
    const second = await phone.openTab();
    await phone.lock(61 * MINUTE);
    // With a limit of one, the second tab's refresh is rate limited.
    if (secondTabLimited) { phone.server.refreshBudget = 1; phone.server.refresh = "429-json"; }
    await phone.unlock();
    const both = [watch(phone.guest.ensure()), watch(second.guest.ensure())];
    await until(() => both.every(tabOutcome => tabOutcome.done), 3 * MINUTE);
    assert.deepEqual(both.map(tabOutcome => tabOutcome.value?.id), [me.id, me.id], "both tabs keep the same guest");
    assert.equal(phone.guest.getState(), "ok");
    assert.equal(second.guest.getState(), "ok");
    assert.equal(phone.storedUserId(), me.id);
    assert.equal(phone.server.count("signup"), 1);
    await liveRead(phone, second, me.id, "the tab that lost the race");
  }
});

// --- A browser that refuses to store ---------------------------------------------

// The storage still reads but refuses writes (quota). What the client just
// stored is what this page reads, not the older value still in the browser.
scenario("the browser refuses to store a refreshed session for a while: one refresh, the same guest, saved once it can be", async () => {
  const phone = await openPhone();
  const me = await firstVisit(phone);
  const older = phone.storedRefreshToken();
  // A second tab, open since before: it only sees what the browser holds.
  const second = await phone.openTab();
  await phone.lock(61 * MINUTE);
  phone.browser.localStorage.refuseWrites = true;
  tab.visibilityState = "visible"; // the first tab wakes up alone
  for (let index = 0; index < 5; index++) { await liveRead(phone, phone, me.id, `read ${index}`); await advance(15_000, 1_000); }
  assert.equal(phone.server.count("refresh"), 1, "five reads after the wake-up share the one refresh");
  assert.equal(phone.storedRefreshToken(), older, "the browser still holds the older session: the new one was not saved");

  // Auth answers the older refresh token with the session the first tab
  // already has, and the second tab holds it the same way.
  for (let index = 0; index < 5; index++) {
    await liveRead(phone, second, me.id, `second tab, read ${index}`);
    await liveRead(phone, phone, me.id, `first tab, read ${index}`);
    await advance(15_000, 1_000);
  }
  assert.equal(phone.server.count("refresh"), 2, "one refresh for the second tab, none per read");

  phone.browser.localStorage.refuseWrites = false;
  await liveRead(phone, phone, me.id, "first tab, storage back");
  await liveRead(phone, second, me.id, "second tab, storage back");
  const current = (await drive(phone.client.auth.getSession())).data.session!.refresh_token;
  assert.notEqual(current, older);
  assert.equal(phone.storedRefreshToken(), current, "the first read after that saved the session");
  assert.equal((await drive(second.client.auth.getSession())).data.session!.refresh_token, current, "and the second tab reads the saved one");
  await closeTab(phone);
  await closeTab(second);
  const reopened = await phone.openTab();
  for (let index = 0; index < 5; index++) { await liveRead(phone, reopened, me.id, `reopened, read ${index}`); await advance(15_000, 1_000); }
  assert.equal(phone.server.count("refresh"), 2, "nothing more after the storage came back, reload included");
  assert.equal(phone.server.count("signup"), 1);
});

scenario("the browser never stores anything: one refresh per hour on this page, no loop, no second guest", async () => {
  const phone = await openPhone({ before: ({ browser }) => { browser.localStorage.refuseWrites = true; } });
  const me = await firstVisit(phone);
  assert.equal(phone.storedUserId(), null, "nothing was saved");
  for (let hour = 1; hour <= 3; hour++) {
    await phone.lock(61 * MINUTE);
    await phone.unlock();
    for (let index = 0; index < 5; index++) { await liveRead(phone, phone, me.id, `hour ${hour}, read ${index}`); await advance(15_000, 1_000); }
    assert.equal(phone.server.count("refresh"), hour, `hour ${hour}: one refresh`);
  }
  assert.equal(phone.storedUserId(), null);
  assert.equal(phone.server.count("signup"), 1);
});

// Refused for hours after a session was saved: this page goes on, but the browser
// only ever held the first session. A reopened page cannot be her again, and it
// is told so instead of becoming someone else.
scenario("the browser stops storing for good: the page goes on, and a reopened page gets no replacement guest", async () => {
  const phone = await openPhone();
  const me = await firstVisit(phone);
  const older = phone.storedRefreshToken();
  phone.browser.localStorage.refuseWrites = true;
  for (let hour = 1; hour <= 3; hour++) {
    await phone.lock(61 * MINUTE);
    await phone.unlock();
    for (let index = 0; index < 5; index++) { await liveRead(phone, phone, me.id, `hour ${hour}, read ${index}`); await advance(15_000, 1_000); }
    assert.equal(phone.server.count("refresh"), hour, `hour ${hour}: one refresh`);
  }
  assert.equal(phone.storedRefreshToken(), older, "the browser still holds the first session");
  await closeTab(phone);
  // Loaded while the browser still refuses, a page gets the client's memory
  // storage and sees no session at all.
  const reopened = await phone.openTab();
  const pending = watch(reopened.guest.ensure());
  await until(() => pending.done, MINUTE);
  assert.ok(pending.error instanceof GuestSessionEndedError, "reopened while still refused: she is told her session ended");
  assert.equal(phone.server.count("refresh"), 3, "without a request");
  await closeTab(reopened);
  // Loaded once it stores again, a page finds the first session, three refreshes old.
  phone.browser.localStorage.refuseWrites = false;
  const later = await phone.openTab();
  const again = watch(later.guest.ensure());
  await until(() => again.done, MINUTE);
  assert.ok(again.error instanceof GuestSessionEndedError, "reopened once it stores again: Auth refuses the old refresh token, her session ended");
  assert.equal(phone.server.count("signup"), 1, "and no guest was created in her place");
});

// --- The client's own storage behaviour ------------------------------------------

// A founder's session, a change of identity and the client's other keys keep the
// client's own storage behaviour, failures included. Each journey runs on main's
// wiring, then on the app's, and what is observed must be the same.
type Observed = Record<string, unknown>;
const named = (phone: Phone, id: string | null | undefined, guestUserId?: string) =>
  id == null ? "nobody" : id === phone.server.founder.id ? "founder" : id === guestUserId ? "guest" : "someone else";
const failure = (error: unknown) => `threw ${error instanceof Error || error instanceof DOMException ? error.name : String(error)}`;
async function attempt(call: PromiseLike<{ error: { name: string } | null }>) {
  try { const { error } = await drive(call); return error ? `error ${error.name}` : "ok"; } catch (error) { return failure(error); }
}
async function signedIn(phone: Phone, reader: Tab, guestUserId?: string) {
  try { return named(phone, (await drive(reader.client.auth.getSession())).data.session?.user.id, guestUserId); } catch (error) { return failure(error); }
}
function sameAsOnMain(name: string, journey: (phone: Phone) => Promise<Observed>, onMain: Observed, setUp: PhoneOptions["before"] = undefined) {
  scenario(`as on main: ${name}`, async () => {
    const base = await journey(await openPhone({ wiring: "base", before: setUp }));
    assert.deepEqual(base, onMain, `what main does, with the client's own storage: ${JSON.stringify(base)}`);
    const app = await journey(await openPhone({ wiring: "app", before: setUp }));
    assert.deepEqual(app, base, "the app's storage does the same");
    return JSON.stringify(app);
  });
}

sameAsOnMain("a founder's sign-in the browser refuses to store fails, and the guest who was there stays", async phone => {
  const me = await firstVisit(phone);
  const { founder } = phone.server;
  const second = await phone.openTab();
  phone.browser.localStorage.refuseWrites = true;
  const signIn = await attempt(phone.client.auth.signInWithPassword({ email: founder.email, password: founder.password }));
  const page = await signedIn(phone, phone, me.id);
  const browserHolds = named(phone, phone.storedUserId(), me.id);
  const otherTab = await signedIn(phone, second, me.id);
  const events = phone.events.join(",");
  await closeTab(phone);
  await closeTab(second);
  // Reloaded while the browser still refuses: the client picks memory by itself.
  const reloaded = await phone.openTab();
  const afterReload = await signedIn(phone, reloaded, me.id);
  await closeTab(reloaded);
  phone.browser.localStorage.refuseWrites = false;
  const later = await phone.openTab();
  const onceItStoresAgain = await signedIn(phone, later, me.id);
  await closeTab(later);
  return { signIn, page, browserHolds, otherTab, events, afterReload, onceItStoresAgain, signups: phone.server.count("signup") };
}, {
  signIn: "threw QuotaExceededError", page: "guest", browserHolds: "guest", otherTab: "guest", events: "INITIAL_SESSION,SIGNED_IN,SIGNED_IN",
  afterReload: "nobody", onceItStoresAgain: "guest", signups: 1,
});

sameAsOnMain("a founder's sign-out the browser refuses to apply fails, and the session is still there after a reload", async phone => {
  const { founder } = phone.server;
  const signIn = await attempt(phone.client.auth.signInWithPassword({ email: founder.email, password: founder.password }));
  const second = await phone.openTab();
  phone.browser.localStorage.refuseRemovals = true;
  const signOut = await attempt(phone.client.auth.signOut());
  const toldSignedOut = phone.events.includes("SIGNED_OUT");
  const page = await signedIn(phone, phone);
  const browserHolds = named(phone, phone.storedUserId());
  const otherTab = await signedIn(phone, second);
  await closeTab(phone);
  await closeTab(second);
  // Reloaded while the browser still refuses to remove.
  const reloaded = await phone.openTab();
  const afterReload = await signedIn(phone, reloaded);
  const browserHoldsAfterReload = named(phone, phone.storedUserId());
  await closeTab(reloaded);
  phone.browser.localStorage.refuseRemovals = false;
  const later = await phone.openTab();
  const onceItRemovesAgain = await signedIn(phone, later);
  await closeTab(later);
  return { signIn, signOut, toldSignedOut, page, browserHolds, otherTab, afterReload, browserHoldsAfterReload, onceItRemovesAgain, signups: phone.server.count("signup") };
}, {
  signIn: "ok", signOut: "threw SecurityError", toldSignedOut: false, page: "founder", browserHolds: "founder", otherTab: "founder",
  afterReload: "nobody", browserHoldsAfterReload: "founder", onceItRemovesAgain: "founder", signups: 0,
});

sameAsOnMain("a browser that refuses to store from the page load keeps a founder in memory, for that page only", async phone => {
  const { founder } = phone.server;
  const signIn = await attempt(phone.client.auth.signInWithPassword({ email: founder.email, password: founder.password }));
  const page = await signedIn(phone, phone);
  const browserHolds = named(phone, phone.storedUserId());
  const second = await phone.openTab();
  const otherTab = await signedIn(phone, second);
  const signOut = await attempt(phone.client.auth.signOut());
  const afterSignOut = await signedIn(phone, phone);
  await closeTab(phone);
  await closeTab(second);
  return { signIn, page, browserHolds, otherTab, signOut, afterSignOut, signups: phone.server.count("signup") };
}, {
  signIn: "ok", page: "founder", browserHolds: "nobody", otherTab: "nobody", signOut: "ok", afterSignOut: "nobody", signups: 0,
}, ({ browser }) => { browser.localStorage.refuseWrites = true; });

// --- Founder: nothing changes --------------------------------------------------

// A founder's session keeps the client's own rules. Signing out with an expired
// token while the refresh is rate limited must leave no session behind: kept, it
// would come back at its second-factor level when the page is reopened.
for (const entry of ["password, then second factor", "recovery link, then second factor"] as const) {
  scenario(`a founder signed in by ${entry} is signed out for good under a rate limit`, async () => {
    const phone = await openPhone({ before: ({ browser, server }) => {
      if (entry.startsWith("recovery")) browser.location.href = `https://app.example.com/admin/reset-password${server.recoveryFragment()}`;
    } });
    const { founder } = phone.server;
    if (entry.startsWith("password")) {
      const signedIn = await drive(phone.client.auth.signInWithPassword({ email: founder.email, password: founder.password }));
      assert.equal(signedIn.data.user?.id, founder.id);
    } else {
      await advance(1_000);
      assert.ok(phone.events.includes("PASSWORD_RECOVERY"), "the recovery link opened a session");
    }
    const verified = await drive(phone.client.auth.mfa.challengeAndVerify({ factorId: founder.factorId, code: "000000" }));
    assert.equal(verified.error, null);
    const before = await drive(phone.client.auth.getSession());
    assert.equal(claims(before.data.session!.access_token).aal, "aal2", "the session holds the second factor");
    const second = await phone.openTab();
    assert.equal((await drive(second.client.auth.getSession())).data.session?.user.id, founder.id, "a second tab shares it");

    await phone.lock(61 * MINUTE);
    phone.server.refresh = "429-json";
    await phone.unlock();
    await drive(phone.client.auth.signOut());
    await advance(5_000);
    assert.equal(phone.storedUserId(), null, "signing out left no stored session");
    assert.equal((await drive(second.client.auth.getSession())).data.session, null, "nor in the second tab");

    phone.server.refresh = "ok";
    await advance(3 * MINUTE);
    await closeTab(phone);
    const reopened = await phone.openTab();
    await advance(5_000);
    assert.equal((await drive(reopened.client.auth.getSession())).data.session, null, "reopened after the service is back: still signed out");
    assert.equal((await drive(second.client.auth.getSession())).data.session, null);
    assert.equal(phone.storedUserId(), null);
    assert.equal(phone.server.count("signup"), 0, "the admin flow never creates a guest");
  });
}

scenario("a founder's refusals are reported as they are; an outage at sign-out behaves as before", async () => {
  const phone = await openPhone();
  const { founder } = phone.server;
  const signIn = (password: string) => drive(phone.client.auth.signInWithPassword({ email: founder.email, password }));

  phone.server.password = "429-json";
  const limited = await signIn(founder.password);
  assert.ok(isAuthApiError(limited.error) && limited.error.status === 429, "a rate-limited password sign-in says so");
  assert.equal((await signIn(founder.password)).error?.status, 429);
  assert.equal(phone.server.count("password"), 2, "each password attempt reaches Auth: nothing is held back or retried");
  phone.server.password = "ok";
  const wrong = await signIn("synthetic-wrong-password");
  assert.ok(isAuthApiError(wrong.error) && wrong.error.status === 400 && wrong.error.code === "invalid_credentials");
  assert.equal(phone.storedUserId(), null, "no session after refused sign-ins");

  // A founder's rate-limited refresh is not turned into an outage: the client
  // applies its own rule, as on main, and nothing is retried in the browser.
  assert.equal((await signIn(founder.password)).data.user?.id, founder.id);
  await phone.lock(61 * MINUTE);
  phone.server.refresh = "429-json";
  await phone.unlock();
  await advance(5_000);
  const afterLimit = await drive(phone.client.auth.getSession());
  assert.equal(afterLimit.data.session, null);
  assert.equal(phone.storedUserId(), null, "the client dropped the founder's expired session, as it did before this change");
  assert.equal(phone.server.count("refresh"), 1, "one request: no retry was added for a founder");

  // Before this change already: when the refresh fails on the network, the
  // client's sign-out reports the failure and keeps the session. Not touched here.
  phone.server.refresh = "ok";
  assert.equal((await signIn(founder.password)).data.user?.id, founder.id);
  await phone.lock(61 * MINUTE);
  phone.server.refresh = "offline";
  await phone.unlock();
  const signedOut = await drive(phone.client.auth.signOut());
  assert.ok(isAuthRetryableFetchError(signedOut.error), "sign-out reports the network failure");
  assert.equal(phone.storedUserId(), founder.id, "and the session is still stored (the client's behaviour before this change)");

  phone.server.refresh = "not-found";
  await advance(2 * MINUTE);
  assert.equal((await drive(phone.client.auth.getSession())).data.session, null, "a revoked founder session is not kept alive");
  assert.equal(phone.storedUserId(), null);
  assert.equal(phone.server.count("signup"), 0);
  return "outage at sign-out: session kept, as on main (the client's own behaviour, outside this change)";
});

// --- The transport's input contract ------------------------------------------

scenario("the transport reads only what it needs, within bounds, and leaves the rest untouched", async () => {
  const BASE = "https://transport.supabase.test";
  const nowS = () => Math.round(Date.now() / 1000);
  const guestUser = { id: "00000000-0000-4000-8000-999999999999", is_anonymous: true };
  const sessionBody = (extra: Record<string, unknown>) => ({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", token_type: "bearer", user: guestUser, ...extra });
  let answer: () => Response = () => json(200, {});
  let sent = 0;
  const transport = createAuthTransport(BASE, { base: async () => { sent++; return answer(); }, random: () => 0, monotonic: () => monotonicMs, restart: () => {} });
  const refresh = () => transport.fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, { method: "POST", body: "{}" }) as Promise<Response>;
  // The client reads the stored session before it refreshes: a guest's here.
  globalThis.window.localStorage.setItem("sb-transport-auth-token", JSON.stringify(sessionBody({ expires_in: 3600, expires_at: nowS() + 3600 })));
  transport.storage.getItem("sb-transport-auth-token");

  // A phone within a minute of Auth's clock: the answer is the same object.
  for (const aheadS of [0, 60, -60]) {
    const original = json(200, sessionBody({ expires_in: 3600, expires_at: nowS() - aheadS + 3600 }));
    answer = () => original;
    assert.equal(await refresh(), original, `clock ${aheadS} s ahead: Auth's answer is passed on untouched`);
  }
  // Beyond a minute, and `expires_in` in ]0, one week]: expiry on this phone's clock.
  for (const [aheadS, lifetime] of [[61, 3600], [-61, 3600], [7200, 1], [7200, 604_800]] as const) {
    answer = () => json(200, sessionBody({ expires_in: lifetime, expires_at: nowS() - aheadS + lifetime }));
    const body = await (await refresh()).json() as Record<string, unknown>;
    assert.deepEqual(body, sessionBody({ expires_in: lifetime, expires_at: nowS() + lifetime, clock_ahead_s: aheadS }),
      `clock ${aheadS} s ahead, lifetime ${lifetime} s: expiry rewritten and the offset recorded, the rest intact`);
  }
  const off = () => nowS() - 7200 + 3600;
  const untouched: Array<[string, () => Response]> = [
    ...[0, -1, 604_801, "3600", null, undefined, {}].map(lifetime =>
      [`expires_in ${JSON.stringify(lifetime)}`, () => json(200, sessionBody({ expires_in: lifetime, expires_at: off() }))] as [string, () => Response]),
    ...[0, -5, "1", null, undefined].map(expiresAt =>
      [`expires_at ${JSON.stringify(expiresAt)}`, () => json(200, sessionBody({ expires_in: 3600, expires_at: expiresAt }))] as [string, () => Response]),
    ["a founder's session", () => json(200, sessionBody({ expires_in: 3600, expires_at: off(), user: { id: guestUser.id, is_anonymous: false } }))],
    ["no user", () => json(200, sessionBody({ expires_in: 3600, expires_at: off(), user: undefined }))],
    ["no access token", () => json(200, { expires_in: 3600, expires_at: off(), user: guestUser })],
    ["a JSON array", () => json(200, [1])],
    ["not JSON", () => new Response("ok", { status: 200, headers: { "content-type": "text/plain" } })],
    ["malformed JSON", () => new Response("{", { status: 200, headers: { "content-type": "application/json" } })],
    ["an error answer", () => json(400, sessionBody({ expires_in: 3600, expires_at: off() }))],
  ];
  for (const [label, build] of untouched) {
    const original = build();
    answer = () => original;
    assert.equal(await refresh(), original, `${label}: passed on untouched`);
  }

  // A 429 is only changed on a guest's refresh; elsewhere Auth's answer comes back.
  for (const path of ["/auth/v1/signup", "/auth/v1/token?grant_type=password", "/auth/v1/token?grant_type=pkce", "/auth/v1/user", "/rest/v1/profiles", "/storage/v1/object/x"]) {
    const original = rateLimited(false);
    answer = () => original;
    assert.equal(await transport.fetch(`${BASE}${path}`, { method: "POST", body: "{}" }), original, `${path}: its 429 is not rewritten`);
  }
  const elsewhere = rateLimited(false);
  answer = () => elsewhere;
  assert.equal(await transport.fetch("https://elsewhere.example.com/auth/v1/token?grant_type=refresh_token"), elsewhere, "another host is not ours");

  // The stored value: only a guest's session is ever shown differently.
  const { storage } = transport;
  for (const value of ["", "not json", "[1]", "{\"a\":1}", JSON.stringify({ access_token: 1, refresh_token: "x" }), "synthetic-code-verifier"]) {
    storage.setItem("sb-transport-other", value);
    assert.equal(storage.getItem("sb-transport-other"), value, `stored ${JSON.stringify(value)}: read back as written`);
  }
  storage.removeItem("sb-transport-other");
  assert.equal(storage.getItem("sb-transport-other"), null);

  // The storage is the browser's own, failures included: a refused write,
  // removal or read throws to the client, and nothing is kept aside.
  const browserStorage = globalThis.window.localStorage as unknown as MemoryStorage;
  assert.ok(![...Array(browserStorage.length).keys()].some(index => browserStorage.key(index)?.startsWith("lswt-")), "the write test left nothing behind");
  storage.setItem("sb-transport-other", "saved");
  browserStorage.refuseWrites = true;
  assert.throws(() => storage.setItem("sb-transport-other", "refused"), { name: "QuotaExceededError" }, "a refused write throws");
  assert.equal(storage.getItem("sb-transport-other"), "saved", "and the stored value is still the one read");
  browserStorage.refuseWrites = false;
  browserStorage.refuseRemovals = true;
  assert.throws(() => storage.removeItem("sb-transport-other"), { name: "SecurityError" }, "a refused removal throws");
  assert.equal(storage.getItem("sb-transport-other"), "saved");
  browserStorage.refuseRemovals = false;
  browserStorage.refuseReads = true;
  assert.throws(() => storage.getItem("sb-transport-other"), { name: "SecurityError" }, "a refused read throws");
  browserStorage.refuseReads = false;
  storage.removeItem("sb-transport-other");

  // One refused write is held instead: a guest's refreshed session over her own.
  const KEY = "sb-transport-auth-token";
  const hers = (n: number) => JSON.stringify(sessionBody({ refresh_token: `synthetic-refresh-${n}`, expires_in: 3600, expires_at: nowS() + 3600 }));
  const anotherGuest = JSON.stringify(sessionBody({ expires_in: 3600, expires_at: nowS() + 3600, user: { id: "00000000-0000-4000-8000-999999999998", is_anonymous: true } }));
  const aFounder = JSON.stringify(sessionBody({ expires_in: 3600, expires_at: nowS() + 3600, user: { id: guestUser.id, is_anonymous: false } }));
  const notHers: Array<[string, string]> = [["a founder's session", aFounder], ["another guest's session", anotherGuest], ["a value that is not a session", "synthetic"]];
  storage.setItem(KEY, hers(1));
  browserStorage.refuseWrites = true;
  for (const [label, value] of notHers) {
    assert.throws(() => storage.setItem(KEY, value), { name: "QuotaExceededError" }, `${label} refused over a guest's: thrown, as the browser threw it`);
    assert.equal(storage.getItem(KEY), hers(1), `${label}: the guest's session is still the one read`);
    assert.equal(browserStorage.getItem(KEY), hers(1), `${label}: and still the one stored`);
  }
  storage.setItem(KEY, hers(2));
  assert.equal(storage.getItem(KEY), hers(2), "her own refreshed session, refused, is read back");
  assert.equal(browserStorage.getItem(KEY), hers(1), "and is not in the browser");
  storage.setItem(KEY, hers(3));
  assert.equal(storage.getItem(KEY), hers(3), "the next refused refresh replaces the one held");
  for (const [label, value] of notHers) {
    assert.throws(() => storage.setItem(KEY, value), { name: "QuotaExceededError" }, `${label} refused over a held guest session: thrown`);
    assert.equal(storage.getItem(KEY), hers(3));
  }
  browserStorage.refuseRemovals = true;
  assert.throws(() => storage.removeItem(KEY), { name: "SecurityError" }, "a refused removal throws while a session is held");
  assert.equal(storage.getItem(KEY), hers(3), "and the held session is still the one read");
  browserStorage.refuseRemovals = false;
  browserStorage.refuseWrites = false;
  assert.equal(storage.getItem(KEY), hers(3));
  assert.equal(browserStorage.getItem(KEY), hers(3), "the first read after the browser accepts writes saves it");
  browserStorage.refuseWrites = true;
  storage.setItem(KEY, hers(4));
  browserStorage.refuseWrites = false;
  browserStorage.setItem(KEY, anotherGuest);
  assert.equal(storage.getItem(KEY), anotherGuest, "what another tab stored since wins over the held session");
  storage.setItem(KEY, hers(5));
  browserStorage.refuseWrites = true;
  storage.setItem(KEY, hers(6));
  storage.removeItem(KEY);
  assert.equal(storage.getItem(KEY), null, "an accepted removal removes the held session too");
  browserStorage.refuseWrites = false;
  storage.setItem(KEY, aFounder);
  browserStorage.refuseWrites = true;
  assert.throws(() => storage.setItem(KEY, hers(7)), { name: "QuotaExceededError" }, "a guest's session refused over a founder's: thrown");
  assert.equal(storage.getItem(KEY), aFounder);
  storage.removeItem(KEY);
  assert.throws(() => storage.setItem(KEY, hers(8)), { name: "QuotaExceededError" }, "a guest's first session refused: thrown");

  // A page loaded while the browser refuses to store: memory, as the client picks.
  const inMemory = createAuthTransport(BASE, { base: async () => answer(), monotonic: () => monotonicMs, restart: () => {} }).storage;
  browserStorage.refuseWrites = false;
  browserStorage.setItem("sb-transport-other", "in the browser");
  for (const value of [hers(9), aFounder, "synthetic"]) {
    inMemory.setItem("sb-transport-other", value);
    assert.equal(inMemory.getItem("sb-transport-other"), value);
  }
  inMemory.setItem("sb-transport-other", "");
  assert.equal(inMemory.getItem("sb-transport-other"), null, "an empty value reads as none, as in the client's memory storage");
  inMemory.removeItem("sb-transport-other");
  assert.equal(inMemory.getItem("sb-transport-other"), null);
  assert.equal(browserStorage.getItem("sb-transport-other"), "in the browser", "the browser's storage is never touched");
  browserStorage.removeItem("sb-transport-other");

  const founderSession = JSON.stringify(sessionBody({ expires_in: 3600, expires_at: 5, clock_ahead_s: 7200, user: { id: guestUser.id, is_anonymous: false } }));
  storage.setItem("sb-transport-auth-token", founderSession);
  assert.equal(storage.getItem("sb-transport-auth-token"), founderSession, "a founder's session is read back as stored, whatever it carries");
  const limitedFounder = rateLimited(false);
  answer = () => limitedFounder;
  assert.equal(await refresh(), limitedFounder, "and a 429 on her refresh is Auth's own answer");

  // The delay holds a guest's refresh off the network, and a clock set back
  // cannot hold it off for longer than the delay itself.
  storage.setItem("sb-transport-auth-token", JSON.stringify(sessionBody({ expires_in: 3600, expires_at: nowS() + 3600 })));
  answer = () => rateLimited(true);
  sent = 0;
  await assert.rejects(refresh(), /rate limited/);
  await assert.rejects(refresh(), /rate limited/);
  assert.equal(sent, 1, "the second refresh did not reach the network");
  phoneClockMs -= HOUR;
  await assert.rejects(refresh(), /rate limited/);
  assert.equal(sent, 2, "after the clock moved back an hour, the refresh is tried again");
  phoneClockMs += HOUR;
});

let failures = 0;
for (const [name, run] of scenarios) {
  try {
    const detail = await run();
    console.log(`PASS  ${name}${detail ? `\n      ${detail}` : ""}`);
  } catch (error) {
    failures++;
    console.log(`FAIL  ${name}\n      ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}
console.log(`\nguest session refresh: ${scenarios.length - failures}/${scenarios.length} scenarios passed`
  + ` (${new Set(consoleErrors).size} distinct transport errors logged by the client, silenced`
  + `${unhandled ? "; storage failures in the client's background work happened, as in a browser" : ""})`);
process.exit(failures ? 1 : 0);
