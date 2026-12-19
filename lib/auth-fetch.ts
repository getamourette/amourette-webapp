// @ts-expect-error Node's direct TypeScript runner requires source extensions.
import { AUTH_REQUEST_TIMEOUT_MS, withAuthRequestTimeout } from "./auth-request-timeout.ts";

// What the Supabase client is given to talk to Auth and to keep its session
// (#675): its `fetch` and its storage. Both leave everything as it was except
// for an anonymous guest's session, where the client's own rules cost a guest
// her identity or spend the venue's refresh budget:
//
//   - A rate-limited token refresh (HTTP 429) is reported as a network failure.
//     The client deletes an expired session on any other refresh error, although
//     a 429 refused nothing. As a network failure the session is kept (#480).
//     The client then retries a failed refresh up to eight times in 25 seconds
//     and again a minute later; here those retries stay off the network until a
//     delay has passed. It doubles from 10 seconds to 2 minutes and is drawn at
//     random between half and all of it.
//   - The client compares Auth's `expires_at` with the phone's clock. When a
//     session arrives on a phone whose clock is more than a minute off, its
//     expiry is stored on that phone's clock instead, with the offset that was
//     measured. Such a session is only trusted while this page can tell the
//     clock has not changed since, which it cannot after a wake-up; otherwise
//     the client is shown an expired session and refreshes it, which measures
//     the clock again.
//   - The client holds a failed refresh for a minute of the phone's clock. If
//     the clock is set back meanwhile, that minute lasts as long as the change:
//     the page is restarted instead, once it is online and no text is being typed.
//   - When the browser refuses to store a guest's refreshed session over her
//     older one, the page keeps the new one and reads it back, instead of the
//     older one the browser still holds.
//
// A founder's password session, sign-in, sign-up and every refusal other than a
// 429 on a guest's refresh reach the client exactly as Auth sent them, and the
// storage is the client's own for everything but that one guest write.
export const REFRESH_RETRY_BASE_MS = 10_000;
export const REFRESH_RETRY_MAX_MS = 120_000;
// Longest access token lifetime taken from `expires_in`, in seconds (one week).
export const MAX_TOKEN_LIFETIME_S = 7 * 24 * 60 * 60;
// A phone within a minute of Auth's clock is left alone: the client refreshes 90
// seconds early, and a slow answer can add a quarter of a minute by itself.
export const CLOCK_TOLERANCE_S = 60;

type AuthStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type AuthTransportOptions = {
  base?: typeof fetch;
  random?: () => number;
  // Milliseconds that keep counting when the phone's clock is changed.
  monotonic?: () => number;
  restart?: () => void;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isGuest = (session: Record<string, unknown>) => isRecord(session.user) && session.user.is_anonymous === true;

// The storage the client would pick by itself: the browser's localStorage when
// it takes a write, otherwise memory for the life of the page (no browser, no
// localStorage, or one that refuses to store).
function browserStorage(): Storage | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  try {
    if (typeof globalThis.localStorage !== "object") return null;
    const probe = `lswt-${Math.random()}${Math.random()}`;
    globalThis.localStorage.setItem(probe, probe);
    globalThis.localStorage.removeItem(probe);
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
const isSeconds = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max;

function parseSession(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) && typeof value.access_token === "string" && typeof value.refresh_token === "string" ? value : null;
  } catch {
    return null;
  }
}

export function createAuthTransport(supabaseUrl: string, options: AuthTransportOptions = {}): { fetch: typeof fetch; storage: AuthStorage } {
  const { random = Math.random, monotonic = () => performance.now(), restart = () => window.location.reload() } = options;
  const authPrefix = new URL("/auth/v1/", supabaseUrl).href;
  const isRefresh = (url: string) => {
    const { pathname, searchParams } = new URL(url);
    return pathname === "/auth/v1/token" && searchParams.get("grant_type") === "refresh_token";
  };
  const timed = withAuthRequestTimeout(supabaseUrl, AUTH_REQUEST_TIMEOUT_MS, options.base);

  // The client reads its stored session before every refresh, so this says
  // whose session the next refresh request is for.
  let guestStored = false;
  // How far this phone's clock was ahead of Auth's when this page last received
  // a guest session, and when that was on both of the page's clocks.
  let clock: { aheadS: number; wallMs: number; monotonicMs: number } | null = null;
  const aheadNowS = (measured: NonNullable<typeof clock>) =>
    measured.aheadS + ((Date.now() - measured.wallMs) - (monotonic() - measured.monotonicMs)) / 1000;
  // Where the page's monotonic clock stops while the phone sleeps, a clock
  // corrected by as long as the sleep leaves both clocks in step. So once the
  // page has come back to the front, nothing measured before vouches for a
  // rewritten expiry: one refresh measures the clock again.
  let wokeSinceMeasured = false;
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") wokeSinceMeasured = true; });
  }

  let rateLimitedInARow = 0;
  let delayMs = 0;
  let retryAt = 0;
  // When a guest's refresh last failed, on the phone's clock; 0 once it worked.
  let failedAt = 0;
  let restarting = false;
  // A reload offline shows the browser's own error page, and a reload while she
  // types loses her text: both make the restart wait for a later read.
  const canRestart = () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
    const field = typeof document === "undefined" ? null : document.activeElement as (Element & { value?: unknown; isContentEditable?: boolean }) | null;
    const typed = typeof field?.value === "string" ? field.value : field?.isContentEditable ? field.textContent : "";
    return !typed;
  };
  const failed = <T>(error: T) => { failedAt = Date.now(); return error; };
  // The client turns a rejected fetch into its retryable network error.
  const rateLimited = () => failed(new DOMException("Token refresh rate limited; retrying later", "NetworkError"));

  // What the client is shown of a stored value. Only a guest's session can
  // differ from what is stored, and only by looking expired.
  function shown(raw: string | null): string | null {
    const session = parseSession(raw);
    if (!session) return raw;
    guestStored = isGuest(session);
    if (!guestStored) return raw;
    // A smaller step back only makes the client's minute that much longer.
    if (failedAt && Date.now() < failedAt - CLOCK_TOLERANCE_S * 1000 && !restarting && canRestart()) {
      restarting = true;
      setTimeout(restart, 0);
    }
    const storedAheadS = session.clock_ahead_s;
    const marked = typeof storedAheadS === "number";
    // A session stored as Auth sent it is judged by the phone's clock, as
    // before, unless this page saw that clock step back.
    const trusted = clock === null ? !marked
      : marked ? !wokeSinceMeasured && Math.abs(aheadNowS(clock) - storedAheadS) <= CLOCK_TOLERANCE_S
      : aheadNowS(clock) - clock.aheadS >= -CLOCK_TOLERANCE_S;
    return trusted ? raw : JSON.stringify({ ...session, expires_at: 1 });
  }

  // A guest session as Auth just sent it: measure the phone's clock against it.
  async function received(response: Response): Promise<Response> {
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return response;
    const body: unknown = await response.clone().json().catch(() => null);
    if (!isRecord(body) || typeof body.access_token !== "string" || !isGuest(body)) return response;
    const lifetime = body.expires_in;
    const expiresAt = body.expires_at;
    if (!isSeconds(lifetime, MAX_TOKEN_LIFETIME_S) || !isSeconds(expiresAt, Number.MAX_SAFE_INTEGER)) return response;
    const nowS = Math.round(Date.now() / 1000);
    const aheadS = nowS - (expiresAt - lifetime);
    clock = { aheadS, wallMs: Date.now(), monotonicMs: monotonic() };
    wokeSinceMeasured = false;
    if (Math.abs(aheadS) <= CLOCK_TOLERANCE_S) return response;
    const headers = new Headers(response.headers);
    // They describe the bytes Auth sent, not the body rebuilt here.
    headers.delete("content-length");
    headers.delete("content-encoding");
    return new Response(JSON.stringify({ ...body, expires_at: nowS + lifetime, clock_ahead_s: aheadS }),
      { status: response.status, statusText: response.statusText, headers });
  }

  const authFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(authPrefix)) return timed(input, init);
    if (!isRefresh(url) || !guestStored) return received(await timed(input, init));

    // A wait longer than the delay that was drawn means the phone's clock moved
    // back: it must not hold the refresh off any longer.
    const waitMs = retryAt - Date.now();
    if (waitMs > 0 && waitMs <= delayMs) throw rateLimited();
    const response = await timed(input, init).catch((error: unknown) => { throw failed(error); });
    if (response.status !== 429) {
      rateLimitedInARow = 0;
      failedAt = response.status >= 500 ? Date.now() : 0;
      return received(response);
    }
    void response.body?.cancel().catch(() => {});
    delayMs = Math.min(REFRESH_RETRY_MAX_MS, REFRESH_RETRY_BASE_MS * 2 ** rateLimitedInARow) * (0.5 + random() / 2);
    rateLimitedInARow++;
    retryAt = Date.now() + delayMs;
    throw rateLimited();
  };

  // The client's own storage, and its own failures: a write, a read or a
  // removal the browser refuses throws to the client as it always did. One
  // write is treated differently, a guest's refreshed session refused over her
  // own older one. Thrown, the client would refresh again on every read while
  // Auth has already replaced her refresh token. So the page holds it and reads
  // it back, until the browser takes it (tried at each read) or holds something
  // else (another tab). Held is not saved: a reload starts from the browser.
  const browser = browserStorage();
  const memory = new Map<string, string>();
  const held = new Map<string, { value: string; over: string | null }>();
  const guestId = (raw: string | null) => {
    const session = parseSession(raw);
    return session && isGuest(session) && isRecord(session.user) && typeof session.user.id === "string" ? session.user.id : null;
  };
  const noted = (value: string) => { const session = parseSession(value); if (session) guestStored = isGuest(session); };
  function stored(local: Storage, key: string): string | null {
    const now = local.getItem(key);
    const kept = held.get(key);
    if (!kept) return now;
    if (now !== kept.over) { held.delete(key); return now; }
    try { local.setItem(key, kept.value); held.delete(key); } catch { /* Still refused. */ }
    return kept.value;
  }
  const storage: AuthStorage = browser ? {
    getItem: key => shown(stored(browser, key)),
    setItem(key, value) {
      try {
        browser.setItem(key, value);
        held.delete(key);
      } catch (refused) {
        const guest = guestId(value);
        let sameGuest = false;
        try { sameGuest = guest !== null && guestId(stored(browser, key)) === guest; } catch { /* Unreadable: not known to be hers. */ }
        if (!sameGuest) throw refused;
        held.set(key, { value, over: browser.getItem(key) });
      }
      noted(value);
    },
    removeItem(key) {
      browser.removeItem(key);
      held.delete(key);
    },
  } : {
    getItem: key => shown(memory.get(key) || null),
    setItem(key, value) { memory.set(key, value); noted(value); },
    removeItem(key) { memory.delete(key); },
  };

  return { fetch: authFetch, storage };
}
