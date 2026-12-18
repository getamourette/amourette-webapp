// Venue-night load runner (#262). Plays real participants against a disposable
// local Supabase stack and the locally started application: each participant
// signs in anonymously with its own session, onboards with a photo through the
// application's photo routes, enters the room, follows the app's own timers
// (5 s night poll, 30 s participant revision poll, 120 s heartbeat), likes,
// matches and chats. Every HTTP request and Realtime event is timed.
//
// The service-role key is used only to create and remove the test venue and
// night (what a founder does in /admin) and to read database statistics. Every
// measured participant operation uses that participant's own session, so RLS
// applies exactly as on a phone.
//
// Refuses any target but the local stack: Supabase at http://127.0.0.1:54321
// and the application on 127.0.0.1. See docs/reports/venue-night-load-test.md.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { assertLocalAppTarget, assertLocalStackTarget } from './development-target.mjs';

const POLL_MS = 5_000; // VENUE_NIGHT_POLL_MS, app/v/[venueSlug]/_room/entry/useNightWatch.ts
const REVISION_POLL_MS = 30_000; // PARTICIPANT_POLL_MS, lib/participant-refresh.ts
const HEARTBEAT_MS = 120_000; // HEARTBEAT_MS, app/v/[venueSlug]/_room/entry/useHeartbeat.ts
const CHAT_POLL_MS = 15_000; // chat partner state poll, app/chat/[matchId]/page.tsx
const COALESCE_MS = 200; // PARTICIPANT_COALESCE_MS
const LAUNCH_SPREAD_MS = 1_500; // re-entry spread when a waiting night goes live
const CONSENT_VERSION = 'matching-v2-draft'; // MATCHING_CONSENT_VERSION, lib/matching-consent.ts
const NIGHT_COLUMNS = 'venue_night_id, status, participant_count, launch_threshold, guaranteed_launch_at, closes_at, terminal_reason, updated_at';

// Inputs: integers in fixed bounds, refused before any effect.
export function parseLoadOptions(argv) {
  const { values } = parseArgs({ args: argv, strict: true, options: {
    participants: { type: 'string', default: '25' },
    'arrival-seconds': { type: 'string', default: '600' },
    'onboarding-seconds': { type: 'string', default: '45' },
    'steady-seconds': { type: 'string', default: '180' },
    'launch-threshold': { type: 'string', default: '4' },
    'like-probability': { type: 'string', default: '0.35' },
    'app-url': { type: 'string', default: 'http://127.0.0.1:3100' },
    label: { type: 'string', default: 'run' },
    out: { type: 'string' },
  } });
  const int = (name, min, max) => {
    const raw = values[name];
    if (!/^\d{1,5}$/.test(raw) || Number(raw) < min || Number(raw) > max) throw new Error(`--${name} must be an integer from ${min} to ${max}`);
    return Number(raw);
  };
  const probability = values['like-probability'];
  if (!/^(0(\.\d{1,3})?|1(\.0{1,3})?)$/.test(probability)) throw new Error('--like-probability must be a decimal from 0 to 1');
  if (!/^[a-z0-9-]{1,40}$/.test(values.label)) throw new Error('--label must be 1 to 40 lowercase letters, digits or dashes');
  if (values.out !== undefined && !/^[\w./-]{1,200}\.json$/.test(values.out)) throw new Error('--out must be a relative .json path');
  return {
    participants: int('participants', 2, 200),
    arrivalSeconds: int('arrival-seconds', 1, 3600),
    onboardingSeconds: int('onboarding-seconds', 0, 600),
    steadySeconds: int('steady-seconds', 0, 3600),
    launchThreshold: int('launch-threshold', 1, 200),
    likeProbability: Number(probability),
    appUrl: values['app-url'],
    label: values.label,
    out: values.out,
  };
}

// Checked before any Supabase client exists: the local stack and a local app only.
export function assertTargets(env, options) {
  assertLocalStackTarget(env.url);
  assertLocalAppTarget(options.appUrl);
}

// --- Measurement -----------------------------------------------------------

const samples = new Map(); // label -> { ms: number[], status: Map<string, number> }
const events = new Map(); // realtime event kind -> count
const deliveries = { match: [], message: [] };
const readRoomReasons = new Map();
const errors = new Map();
let inFlight = 0;
let maxInFlight = 0;

function count(map, key, by = 1) { map.set(key, (map.get(key) ?? 0) + by); }
function record(label, ms, status) {
  let entry = samples.get(label);
  if (!entry) samples.set(label, entry = { ms: [], status: new Map() });
  entry.ms.push(ms);
  count(entry.status, String(status));
}
function requestLabel(url, method) {
  const { pathname } = new URL(url);
  if (pathname.startsWith('/auth/v1/')) return `auth ${method} ${pathname.slice(9)}`;
  if (pathname.startsWith('/rest/v1/rpc/')) return `rpc ${pathname.slice(13)}`;
  if (pathname.startsWith('/rest/v1/')) return `rest ${method} ${pathname.slice(9)}`;
  if (pathname.startsWith('/storage/v1/object/upload/sign/')) return 'storage upload';
  if (pathname.startsWith('/storage/v1/')) return `storage ${method}`;
  if (pathname.startsWith('/api/')) return `app ${method} ${pathname}`;
  return `other ${method} ${pathname}`;
}
function percentile(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}
function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const round = value => value === null ? null : Math.round(value);
  return { n: sorted.length, p50: round(percentile(sorted, 50)), p95: round(percentile(sorted, 95)), p99: round(percentile(sorted, 99)), max: round(sorted.at(-1) ?? null) };
}

function participantFetch(participant) {
  return async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init.method ?? (typeof input === 'string' ? 'GET' : input.method) ?? 'GET').toUpperCase();
    const label = requestLabel(url, method);
    const started = performance.now();
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    participant.requests++;
    try {
      const response = await fetch(input, init);
      record(label, performance.now() - started, response.status);
      if (response.status >= 400) count(errors, `${label} -> ${response.status}`);
      return response;
    } catch (error) {
      record(label, performance.now() - started, 'network');
      count(errors, `${label} -> ${error.name}`);
      throw error;
    } finally { inFlight--; }
  };
}

// --- Participants ----------------------------------------------------------

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// The app throws on a failed read at these steps; so does the runner.
function must(result, step) {
  if (result.error) throw Object.assign(new Error(`${step}: ${result.error.message}`), { code: result.error.code });
  return result.data;
}
const jitter = (base, spread = 0.5) => base * (1 - spread + Math.random() * 2 * spread);

class Participant {
  constructor(index, env, venue, options, photo, registry) {
    Object.assign(this, { index, env, venue, options, photo, registry });
    this.gender = index % 2 === 0 ? 'woman' : 'man';
    this.requests = 0;
    this.timers = [];
    this.channels = [];
    this.likes = new Set();
    this.matches = new Map();
    this.stopped = false;
    this.queues = [];
    this.roomEpoch = 0;
    this.client = createClient(env.url, env.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: participantFetch(this) },
    });
    this.fetchApp = participantFetch(this);
  }

  async rpc(name, args) {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw Object.assign(new Error(`${name}: ${error.message}`), { code: error.code });
    return data;
  }

  // QR scan, first visit: session, venue, night, no profile yet.
  async scan() {
    const { data, error } = await this.client.auth.signInAnonymously();
    if (error) { this.signInStatus = error.status ?? 'error'; throw Object.assign(new Error(`sign-in: ${error.message}`), { status: error.status }); }
    this.userId = data.user.id;
    this.token = data.session.access_token;
    await this.rpc('venue_by_slug', { p_slug: this.venue.slug });
    await this.rpc('record_venue_scan', { p_venue_id: this.venue.id });
    await this.rpc('venue_night_state', { p_venue_id: this.venue.id });
    await this.client.from('profiles').select('id, first_name, photo_url, bio').eq('id', this.userId).maybeSingle();
  }

  // Onboarding page: PhotoSync starts with the revision RPC and the private
  // participant channel; the form reads the venue and the owner profile.
  async onboard() {
    this.startParticipantSync();
    await this.rpc('venue_by_slug', { p_slug: this.venue.slug });
    await this.rpc('get_my_profile', {});
    await this.client.from('profile_private').select('adult_confirmed_at').eq('id', this.userId).maybeSingle();
    await sleep(jitter(this.options.onboardingSeconds * 1000));
    const submitStarted = performance.now();
    const headers = { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' };
    const profile = {
      first_name: `Load${this.index}`, bio: 'Here for the music and a good conversation.',
      gender: this.gender, interested_in: [this.gender === 'woman' ? 'man' : 'woman'], adult_confirmed: true,
      matching_consent: true, matching_consent_version: CONSENT_VERSION, matching_consent_locale: 'fr',
    };
    const permission = await this.fetchApp(`${this.options.appUrl}/api/profile-photo/upload`, {
      method: 'POST', headers, body: JSON.stringify({ type: 'image/jpeg', size: this.photo.length, revision: 0, profile }),
    });
    if (!permission.ok) throw new Error(`photo permission ${permission.status}`);
    const upload = await permission.json();
    const { error } = await this.client.storage.from('profile-photo-staging').uploadToSignedUrl(upload.path, upload.token,
      new Blob([this.photo], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
    if (error) throw new Error(`photo upload: ${error.message}`);
    const published = await this.fetchApp(`${this.options.appUrl}/api/profile-photo`, { method: 'POST', headers, body: JSON.stringify({ ticket: upload.ticket }) });
    if (!published.ok) throw new Error(`photo publish ${published.status}`);
    this.submitMs = performance.now() - submitStarted;
  }

  // Room entry after onboarding, or on return from a chat or a launch.
  async enter() {
    const startRequests = this.requests;
    await this.rpc('venue_by_slug', { p_slug: this.venue.slug });
    await this.rpc('record_venue_scan', { p_venue_id: this.venue.id });
    await this.rpc('venue_night_state', { p_venue_id: this.venue.id });
    must(await this.client.from('profiles').select('id, first_name, photo_url, bio').eq('id', this.userId).maybeSingle(), 'own profile');
    must(await this.client.from('profile_private').select('adult_confirmed_at').eq('id', this.userId).maybeSingle(), 'age confirmation');
    const history = must(await this.client.from('presence').select('id, left_at, is_visible').eq('profile_id', this.userId)
      .eq('venue_night_id', this.venue.nightId).order('checked_in_at', { ascending: false }), 'presence history');
    // resolveEntryCycle: an open presence resumes without a new check-in.
    if (history?.[0] && !history[0].left_at) this.presenceId = history[0].id;
    else this.presenceId = (await this.rpc('check_in', { p_venue_id: this.venue.id })).id;
    const night = must(await this.client.from('venue_night_public_state').select(NIGHT_COLUMNS).eq('venue_night_id', this.venue.nightId).maybeSingle(), 'night projection');
    this.nightRevision = night?.updated_at;
    this.nightStatus = night?.status;
    if (night?.status === 'live') {
      const [candidates] = await Promise.all([
        this.rpc('room_candidates', { p_venue_id: this.venue.id }),
        this.client.from('likes').select('liked_id').eq('venue_id', this.venue.id).gt('expires_at', new Date().toISOString()).then(result => must(result, 'likes')),
        this.loadMatches(),
      ]);
      this.considerCandidates(candidates);
      if (!this.arrivalRecorded) {
        this.arrivalRecorded = true;
        await this.rpc('record_room_arrival', { p_venue_night_id: this.venue.nightId, p_visible_count: candidates.length });
      }
    }
    return this.requests - startRequests;
  }

  // A failed entry shows the room's error screen, which retries on its own
  // with a 2 s to 30 s backoff (entryRetryDelay); the guest does not tap.
  async enterWithRetries() {
    for (let attempt = 0; ; attempt++) {
      try { return { requests: await this.enter(), retries: attempt }; } catch (error) {
        count(errors, `entry attempt: ${String(error.message).slice(0, 80)}`);
        if (attempt >= 5 || this.stopped) throw error;
        this.registry.entryRetries++;
        await sleep(Math.min(30_000, 2_000 * 2 ** attempt));
      }
    }
  }

  async loadMatches() {
    const matches = must(await this.client.from('matches').select('id, profile_a, profile_b, expires_at, created_at')
      .eq('venue_id', this.venue.id).gt('expires_at', new Date().toISOString()), 'matches') ?? [];
    await Promise.all(matches.map(async match => must(await this.client.from('profiles').select('id, first_name, photo_url, bio')
      .eq('id', match.profile_a === this.userId ? match.profile_b : match.profile_a).maybeSingle(), 'match profile')));
    if (matches.length) must(await this.client.from('messages').select('match_id, sender_id, created_at').in('match_id', matches.map(match => match.id)), 'messages');
    return matches;
  }

  // readRoom in app/v/[venueSlug]/_room/live/useRoomReads.ts: six reads plus one per match.
  async readRoom(reason) {
    count(readRoomReasons, reason);
    const [candidates] = await Promise.all([
      this.rpc('room_candidates', { p_venue_id: this.venue.id }),
      this.client.from('venue_night_public_state').select('participant_count').eq('venue_id', this.venue.id).eq('venue_night_id', this.venue.nightId).maybeSingle(),
      this.loadMatches(),
      this.client.from('likes').select('liked_id').eq('venue_id', this.venue.id).eq('liker_id', this.userId).then(result => must(result, 'likes')),
      this.client.from('profiles').select('id, first_name, photo_url, bio').eq('id', this.userId).maybeSingle(),
      this.client.from('presence').select('id,left_at,is_visible').eq('id', this.presenceId).eq('profile_id', this.userId).maybeSingle().then(result => must(result, 'presence')),
    ]);
    this.considerCandidates(candidates);
  }

  // One queue per participant, like createParticipantRefresh: bursts coalesce.
  requestReadRoom(reason, immediate = false) {
    if (this.stopped || this.inChat || this.nightStatus !== 'live') return;
    this.pendingReason ??= reason;
    if (this.roomTimer || this.roomRunning) { this.roomPending = true; return; }
    this.roomTimer = setTimeout(() => this.runReadRoom(), immediate ? 0 : COALESCE_MS);
  }
  async runReadRoom() {
    this.roomTimer = null;
    if (this.stopped) return;
    this.roomRunning = true; this.roomPending = false;
    const reason = this.pendingReason ?? 'other'; this.pendingReason = null;
    try { await this.readRoom(reason); } catch (error) { count(errors, `readRoom: ${error.message.slice(0, 80)}`); }
    this.roomRunning = false;
    if (this.roomPending && !this.stopped) this.roomTimer = setTimeout(() => this.runReadRoom(), COALESCE_MS);
  }

  // Likes: each newly seen candidate is liked with a fixed probability after a
  // human pause; reciprocal likes become matches through write_like.
  considerCandidates(candidates) {
    for (const candidate of candidates ?? []) {
      if (this.likes.has(candidate.id)) continue;
      this.likes.add(candidate.id);
      if (Math.random() >= this.options.likeProbability) continue;
      this.later(jitter(20_000, 0.8), () => this.like(candidate));
    }
  }
  async like(candidate) {
    if (this.stopped || this.inChat) return;
    this.registry.likeSent.set([this.userId, candidate.id].sort().join(':'), { at: performance.now(), liker: this.userId });
    const receipt = await this.rpc('write_like', {
      p_venue_night_id: candidate.venue_night_id, p_target_id: candidate.id, p_action: 'like',
      p_request_id: randomUUID(), p_token: candidate.like_token,
    }).then(rows => rows?.[0] ?? rows).catch(error => { count(errors, `write_like: ${error.message.slice(0, 80)}`); return null; });
    if (receipt?.match_id) void this.openChat(receipt.match_id, true);
    this.requestReadRoom('like', true);
  }

  // Private participant channel and the 30 s revision poll (components/PhotoSync.tsx).
  startParticipantSync() {
    // Signals mark the read forced and go through one serial, coalescing
    // queue (createParticipantRefresh); the 30 s poll only starts an idle read.
    let forced = true;
    const revisions = this.queue(async () => {
      const wasForced = forced; forced = false;
      try {
        const revision = await this.rpc('my_participant_revision', {});
        if (wasForced || revision !== this.knownRevision) this.invalidate(wasForced ? 'participant-signal' : 'revision-poll');
        this.knownRevision = revision;
      } catch (error) { forced ||= wasForced; count(errors, `my_participant_revision: ${error.message.slice(0, 80)}`); }
    });
    revisions.request(true);
    const channel = this.client.channel(`participant:${this.userId}`, { config: { private: true } })
      .on('broadcast', { event: 'state_changed' }, () => { count(events, 'participant broadcast'); forced = true; revisions.request(); });
    this.subscribe(channel, 'participant');
    this.every(REVISION_POLL_MS, () => revisions.poll());
  }

  // A participant invalidation rereads the room, or the chat while one is open.
  invalidate(reason) {
    if (this.inChat) this.chatRefresh?.request();
    else this.requestReadRoom(reason);
  }

  // One read at a time; requests during a read coalesce into one trailing read.
  queue(run) {
    let running = false; let pending = false; let timer = null;
    const go = async () => {
      timer = null;
      if (this.stopped || running) return;
      running = true; pending = false;
      try { await run(); } catch (error) { count(errors, `queue: ${error.message.slice(0, 80)}`); }
      running = false;
      if (pending && !this.stopped) timer = setTimeout(go, COALESCE_MS);
    };
    const queue = {
      request(immediate = false) { pending = true; if (!running && !timer) timer = setTimeout(go, immediate ? 0 : COALESCE_MS); },
      poll() { if (!running && !timer) queue.request(); },
      stop() { clearTimeout(timer); timer = null; pending = false; },
    };
    this.queues.push(queue);
    return queue;
  }

  // Room subscriptions and timers (app/v/[venueSlug]/_room/).
  startRoom() {
    this.roomChannels = [];
    const epoch = ++this.roomEpoch;
    const active = () => !this.stopped && epoch === this.roomEpoch;
    // coalesceVenueChecks (lib/venue-session.ts): one check at a time, and
    // triggers during a check collapse into one trailing check.
    let running = false; let pending = false;
    const loadState = async () => {
      if (!active()) return;
      pending = true;
      if (running) return;
      running = true;
      try { while (pending && active()) { pending = false; await checkNight(); } } finally { running = false; }
    };
    const checkNight = async () => {
      try {
        const night = must(await this.client.from('venue_night_public_state').select(NIGHT_COLUMNS)
          .eq('venue_id', this.venue.id).eq('venue_night_id', this.venue.nightId).maybeSingle(), 'night poll');
        if (!night) return;
        // The revision is verified only after the presence read succeeds, so a
        // failed read is retried on the next poll, as in the app.
        if (night.updated_at !== this.nightRevision) {
          must(await this.client.from('presence').select('id, left_at').eq('id', this.presenceId).eq('profile_id', this.userId).maybeSingle(), 'presence check');
        }
        this.nightRevision = night.updated_at;
        if (this.nightStatus === 'waiting' && night.status === 'live') {
          // Every waiting phone re-enters, spread over 1.5 s, and the room remounts.
          this.nightStatus = 'live';
          await sleep(Math.random() * LAUNCH_SPREAD_MS);
          this.registry.launchReentries++;
          this.stopRoom();
          await this.enterWithRetries();
          this.startRoom();
        }
      } catch (error) { count(errors, `loadState: ${error.message.slice(0, 80)}`); }
    };
    const room = (name, table, event, filter, handler) => {
      const channel = this.client.channel(`${name}-${this.venue.id}-${randomUUID()}`)
        .on('postgres_changes', { event, schema: 'public', table, ...(filter ? { filter } : {}) }, payload => { count(events, `${table} ${payload.eventType}`); handler(payload); });
      this.roomChannels.push(this.subscribe(channel, name));
    };
    room('venue-night', 'venue_night_public_state', 'UPDATE', `venue_id=eq.${this.venue.id}`, () => void loadState());
    // Ignored by the app while participant sync works, but still delivered.
    room('presence', 'presence', '*', `venue_id=eq.${this.venue.id}`, () => {});
    room('matches', 'matches', 'INSERT', `venue_id=eq.${this.venue.id}`, payload => {
      // Reveal latency: from the reciprocal like being sent to the other
      // participant receiving the match event.
      const pair = [payload.new.profile_a, payload.new.profile_b];
      const sent = this.registry.likeSent.get([...pair].sort().join(':'));
      if (pair.includes(this.userId) && sent && sent.liker !== this.userId && !this.matches.has(payload.new.id)) {
        deliveries.match.push(performance.now() - sent.at);
        void this.openChat(payload.new.id, false);
      }
      this.requestReadRoom('match', true);
    });
    // Unfiltered in the app: every message of the night reaches every room.
    room('room-messages', 'messages', 'INSERT', null, () => {});
    this.roomTimers = [this.every(POLL_MS, loadState), this.every(HEARTBEAT_MS, () =>
      this.client.from('presence').update({ last_seen_at: new Date().toISOString() }).eq('id', this.presenceId).is('left_at', null))];
  }
  stopRoom() {
    this.roomEpoch++;
    for (const channel of this.roomChannels ?? []) void this.client.removeChannel(channel);
    for (const timer of this.roomTimers ?? []) clearInterval(timer);
    this.roomChannels = []; this.roomTimers = [];
  }

  // A chat is another page: the room unmounts while it is open, then the
  // participant returns and the room mounts again (full entry).
  async openChat(matchId, initiator) {
    if (this.matches.has(matchId) || this.stopped) return;
    this.matches.set(matchId, true);
    while (this.inChat && !this.stopped) await sleep(1_000);
    if (this.stopped) return;
    this.inChat = true;
    this.stopRoom();
    try {
      await this.client.from('profiles').select('id, first_name, photo_url, bio').eq('id', this.userId).maybeSingle();
      await this.client.from('matches').select('id, profile_a, profile_b, venue_id, venue_night_id, expires_at, venues!inner(name, city, slug, timezone)').eq('id', matchId).maybeSingle();
      await Promise.all([
        this.rpc('chat_partner_state', { p_match_id: matchId }),
        this.client.from('messages').select('id, match_id, sender_id, body, created_at').eq('match_id', matchId).order('created_at').order('id'),
        this.rpc('match_presence_state', { p_match_id: matchId }),
      ]);
      // Chat presence refresh: partner state then match presence, coalesced,
      // on load, night updates, participant invalidations and a 15 s poll.
      this.chatRefresh = this.queue(async () => {
        const partner = await this.rpc('chat_partner_state', { p_match_id: matchId });
        if (Array.isArray(partner) ? partner.length : partner) await this.rpc('match_presence_state', { p_match_id: matchId });
      });
      this.chatRefresh.request();
      const presence = this.client.channel(`chat-presence-${matchId}-${randomUUID()}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'venue_night_public_state', filter: `venue_id=eq.${this.venue.id}` }, () => { count(events, 'chat night update'); this.chatRefresh?.request(); });
      const messages = this.client.channel(`messages-${matchId}-${randomUUID()}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `match_id=eq.${matchId}` }, payload => {
          count(events, 'chat message');
          const sent = this.registry.messageSent.get(payload.new.id);
          if (sent && payload.new.sender_id !== this.userId) deliveries.message.push(performance.now() - sent);
        });
      const chatChannels = [this.subscribe(presence, 'chat-presence'), this.subscribe(messages, 'chat-messages')];
      const poll = this.every(CHAT_POLL_MS, () => this.chatRefresh?.poll());
      await this.rpc('record_chat_started', { p_match_id: matchId }).catch(() => {});
      await sleep(initiator ? 3_000 : 6_000);
      for (let i = 0; i < 3 && !this.stopped; i++) {
        const id = randomUUID();
        this.registry.messageSent.set(id, performance.now());
        const { error } = await this.client.from('messages').insert({ id, match_id: matchId, sender_id: this.userId, body: `Hello ${i}` }).select('id, match_id, sender_id, body, created_at').single();
        if (error) count(errors, `message insert: ${error.message.slice(0, 80)}`);
        else this.registry.messagesSent++;
        await sleep(jitter(8_000));
      }
      await sleep(5_000);
      clearInterval(poll);
      this.chatRefresh.stop(); this.chatRefresh = null;
      for (const channel of chatChannels) void this.client.removeChannel(channel);
    } catch (error) { count(errors, `chat: ${error.message.slice(0, 80)}`); }
    this.inChat = false;
    if (this.stopped) return;
    await this.enterWithRetries().catch(error => count(errors, `re-entry: ${error.message.slice(0, 80)}`));
    this.startRoom();
  }

  subscribe(channel, kind) {
    const started = performance.now();
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') { record(`realtime join ${kind}`, performance.now() - started, 'ok'); this.registry.channelsJoined++; }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { record(`realtime join ${kind}`, performance.now() - started, status); count(errors, `realtime ${kind} ${status} ${error?.message ?? ''}`.trim()); }
    });
    this.channels.push(channel);
    return channel;
  }
  every(ms, fn) { const id = setInterval(() => { if (!this.stopped) void fn(); }, ms); this.timers.push(id); return id; }
  later(ms, fn) { const id = setTimeout(() => { if (!this.stopped) void fn(); }, ms); this.timers.push(id); return id; }

  async stop() {
    this.stopped = true;
    for (const id of this.timers) { clearInterval(id); clearTimeout(id); }
    clearTimeout(this.roomTimer);
    for (const queue of this.queues) queue.stop();
    await this.client.removeAllChannels().catch(() => {});
  }
}

// --- Run -------------------------------------------------------------------

export async function run(options, env) {
  assertTargets(env, options);
  const service = createClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const runId = randomUUID().slice(0, 8);
  const now = Date.now();
  const slug = `load-${options.label}-${runId}`;
  const { data: venueRow, error: venueError } = await service.from('venues').insert({
    slug, name: `Load ${runId}`, city: 'Paris', timezone: 'Europe/Paris', is_live: true, is_test_venue: true,
  }).select('id').single();
  if (venueError) throw venueError;
  const venue = { id: venueRow.id, slug, nightId: '' };
  const userIds = [];
  try {
    const { data: night, error: nightError } = await service.from('venue_nights').insert({
      venue_id: venue.id, status: 'waiting', launch_threshold: options.launchThreshold,
      waiting_opens_at: new Date(now - 600_000).toISOString(), opened_at: new Date(now - 600_000).toISOString(),
      guaranteed_launch_at: new Date(now + 3 * 3_600_000).toISOString(), closes_at: new Date(now + 4 * 3_600_000).toISOString(),
    }).select('id').single();
    if (nightError) throw nightError;
    venue.nightId = night.id;

    // About the size of a phone photo after the app's own optimization.
    const photo = await sharp({ create: { width: 1080, height: 1350, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 } } })
      .jpeg({ quality: 70 }).toBuffer();
    const registry = { entryRetries: 0, likeSent: new Map(), messageSent: new Map(), messagesSent: 0, launchReentries: 0, channelsJoined: 0 };
    const participants = Array.from({ length: options.participants }, (_, index) => new Participant(index, env, venue, options, photo, registry));

    // Grouped arrivals: groups of one to three walk in together, uniformly
    // spread over the arrival window.
    const offsets = [];
    while (offsets.length < participants.length) {
      const at = Math.random() * options.arrivalSeconds * 1000;
      const size = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < size && offsets.length < participants.length; i++) offsets.push(at + i * 2_000 * Math.random());
    }
    offsets.sort((a, b) => a - b);

    const arrivals = [];
    const started = performance.now();
    const outcomes = await Promise.all(participants.map(async (participant, index) => {
      await sleep(offsets[index]);
      try {
        const scanStarted = performance.now();
        await participant.scan();
        userIds.push(participant.userId);
        const scanMs = performance.now() - scanStarted;
        await participant.onboard();
        const entryStarted = performance.now();
        const { requests: entryRequests, retries } = await participant.enterWithRetries();
        participant.startRoom();
        arrivals.push({ scanMs, submitMs: participant.submitMs, entryMs: performance.now() - entryStarted, requestsToRoom: participant.requests, entryRequests, retries });
        return 'entered';
      } catch (error) {
        count(errors, `arrival: ${String(error.message).slice(0, 100)}`);
        return error.status === 429 ? 'sign-in 429' : 'failed';
      }
    }));
    const arrivedAt = performance.now();
    const steadyRequestsBefore = participants.reduce((sum, p) => sum + p.requests, 0);
    await sleep(options.steadySeconds * 1000);
    const steadyRequests = participants.reduce((sum, p) => sum + p.requests, 0) - steadyRequestsBefore;
    await Promise.all(participants.map(participant => participant.stop()));
    const finished = performance.now();

    const outcome = {};
    for (const value of outcomes) outcome[value] = (outcome[value] ?? 0) + 1;
    const { count: matchCount } = await service.from('matches').select('id', { count: 'exact', head: true }).eq('venue_night_id', venue.nightId);
    const totalRequests = participants.reduce((sum, p) => sum + p.requests, 0);
    const allStatuses = new Map();
    const ok = status => ['200', '201', '204', '206'].includes(status);
    for (const [label, entry] of samples) if (!label.startsWith('realtime ')) for (const [status, n] of entry.status) count(allStatuses, status, n);
    return {
      label: options.label,
      options: { ...options, appUrl: undefined },
      durationSeconds: Math.round((finished - started) / 1000),
      arrivalPhaseSeconds: Math.round((arrivedAt - started) / 1000),
      outcomes: outcome,
      requests: {
        total: totalRequests,
        byStatus: Object.fromEntries(allStatuses),
        errorRate: totalRequests ? Number(([...allStatuses].filter(([status]) => !ok(status)).reduce((sum, [, n]) => sum + n, 0) / totalRequests).toFixed(4)) : 0,
        rate429: totalRequests ? Number(((allStatuses.get('429') ?? 0) / totalRequests).toFixed(4)) : 0,
        latencyMs: summarize([...samples].filter(([label]) => !label.startsWith('realtime ')).flatMap(([, entry]) => entry.ms)),
        maxInFlight,
        steadyPerSecond: options.steadySeconds ? Number((steadyRequests / options.steadySeconds).toFixed(2)) : null,
        steadyPerParticipantPerMinute: options.steadySeconds ? Number((steadyRequests / options.steadySeconds * 60 / Math.max(1, outcome.entered ?? 1)).toFixed(1)) : null,
      },
      arrival: {
        scanMs: summarize(arrivals.map(a => a.scanMs)),
        photoSubmitMs: summarize(arrivals.map(a => a.submitMs)),
        entryMs: summarize(arrivals.map(a => a.entryMs)),
        requestsFromScanToRoom: summarize(arrivals.map(a => a.requestsToRoom)),
        entryRequests: summarize(arrivals.map(a => a.entryRequests)),
        enteredAfterRetry: arrivals.filter(a => a.retries > 0).length,
      },
      latency: Object.fromEntries([...samples.entries()].sort().map(([label, entry]) => [label, { ...summarize(entry.ms), status: Object.fromEntries(entry.status) }])),
      realtime: {
        websocketConnections: participants.filter(p => p.userId).length,
        channelsJoined: registry.channelsJoined,
        events: Object.fromEntries(events),
        matchDeliveryMs: summarize(deliveries.match),
        messageDeliveryMs: summarize(deliveries.message),
      },
      social: { matches: matchCount, messagesSent: registry.messagesSent, launchReentries: registry.launchReentries, entryRetries: registry.entryRetries },
      readRoomByReason: Object.fromEntries(readRoomReasons),
      errors: Object.fromEntries([...errors.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)),
    };
  } finally {
    // Removal, verified by counts: the venue cascades to nights, presence,
    // likes, matches and messages; the users cascade to profiles and photos.
    for (const id of userIds) await service.auth.admin.deleteUser(id).catch(() => {});
    await service.from('venues').delete().eq('id', venue.id);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const options = parseLoadOptions(process.argv.slice(2));
  const env = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  if (!env.publishableKey || !env.serviceKey) throw new Error('Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY from `supabase status -o env`.');
  const report = await run(options, env);
  const text = JSON.stringify(report, null, 2);
  if (options.out) writeFileSync(options.out, `${text}\n`);
  console.log(text);
  process.exit(0);
}
