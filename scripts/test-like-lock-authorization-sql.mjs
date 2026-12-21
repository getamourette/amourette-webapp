// SEC-006 (#369): a caller who is not allowed to run a founder or reviewer
// command is refused before it asks for the database-wide like-eligibility lock,
// which every like depends on. Runs on the real migration directory, replayed on
// an isolated PGlite database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { moddatetime } from '@electric-sql/pglite/contrib/moddatetime';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const db = new PGlite({ extensions: { btree_gist, moddatetime, pgcrypto, uuid_ossp } });
await db.exec(read('tests/helpers/supabase-platform.sql'));
for (const file of readdirSync(new URL('../supabase/migrations', import.meta.url)).filter(file => file.endsWith('.sql')).sort()) {
  await db.exec(read(`supabase/migrations/${file}`).replace(/create extension if not exists (pg_cron|pg_net)[^;]*;/gi, ''));
}

let checks = 0;
const failed = [];
// Every check runs, so one run shows each command still out of order.
async function check(name, fn) {
  try { await fn(); checks++; console.log(`PASS ${name}`); }
  catch (error) { failed.push(name); console.log(`FAIL ${name}\n${error.message}`); }
}

// The helper is the only place that takes the exclusive lock (231, 0); triggers
// call it too. A sequence is not rolled back with the refused call, so it counts
// every attempt, including one made just before an exception.
await db.exec(`
  create sequence public.like_lock_attempts;
  create or replace function private.lock_like_eligibility() returns void
  language plpgsql volatile security definer set search_path = '' as $$
  begin
    perform pg_catalog.nextval('public.like_lock_attempts');
    perform pg_catalog.pg_advisory_xact_lock(231, 0);
  end $$;`);
const attempts = async () => Number((await db.query("select last_value + (case when is_called then 0 else -1 end) n from public.like_lock_attempts")).rows[0].n);
async function as(user, sql, args = []) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec('set role authenticated');
  try { return (await db.query(sql, args)).rows; } finally { await db.exec('reset role'); }
}

const [founder, stranger, guest] = [randomUUID(), randomUUID(), randomUUID()];
for (const id of [founder, stranger, guest]) await db.query('insert into auth.users(id) values($1)', [id]);
await db.query('insert into public.admins(user_id) values($1)', [founder]);
for (const [id, name] of [[stranger, 'Stranger'], [guest, 'Guest']]) await db.query('insert into public.profiles(id,first_name) values($1,$2)', [id, name]);
const venue = randomUUID(), night = randomUUID();
await db.query("insert into public.venues(id,slug,name,city,timezone,is_live) values($1,$2,'Lock bar','Paris','Europe/Paris',true)", [venue, `lock-${venue}`]);
await db.query(`insert into public.venue_nights(id,venue_id,waiting_opens_at,guaranteed_launch_at,closes_at,status,opened_at,launched_at,launch_reason)
  values($1,$2,now()-interval '2 hours',now()-interval '1 hour',now()+interval '3 hours','live',now()-interval '2 hours',now()-interval '1 hour','threshold')`, [night, venue]);
for (const id of [stranger, guest]) await db.query('insert into public.presence(profile_id,venue_id,venue_night_id) values($1,$2,$3)', [id, venue, night]);
await as(stranger, "select public.submit_report($1,$2,'harassment',null)", [guest, night]);
const [{ id: caseId }] = (await db.query('select id from public.moderation_cases where reported_id=$1', [guest])).rows;
const later = n => `now()+interval '${n} days'`;

// One realistic call per command a participant session can reach. Each would
// succeed for a founder; for a checked-in participant it must be refused.
const commands = {
  eject_from_venue: ["select public.eject_from_venue($1,$2,'harassment',null)", [guest, venue]],
  moderate_case: ["select public.moderate_case($1,'remove_for_night')", [caseId]],
  require_profile_text_correction: ["select public.require_profile_text_correction($1,'bio',gen_random_uuid(),'other',$2,null)", [guest, night]],
  decide_profile_photo: ["select public.decide_profile_photo($1,gen_random_uuid(),0,'rejected','face_unclear')", [guest]],
  delete_venue_configuration: ['select public.delete_venue_configuration($1)', [venue]],
  save_venue_configuration: [`select public.save_venue_configuration(null,null,'New bar','new-bar','Paris','Europe/Paris',${later(1)},${later(1)}+interval '1 hour',${later(1)}+interval '5 hours',10)`, []],
  update_venue_night_schedule: [`select public.update_venue_night_schedule($1,${later(2)},${later(2)}+interval '1 hour',${later(2)}+interval '5 hours',10)`, [night]],
};

await check('every founder or reviewer command refuses a participant without asking for the like lock', async () => {
  const early = [];
  for (const [name, [sql, args]] of Object.entries(commands)) {
    const before = await attempts();
    await assert.rejects(as(stranger, sql, args), /not authorized/, name);
    if (await attempts() !== before) early.push(name);
  }
  assert.deepEqual(early, [], 'these commands asked for the like-eligibility lock before refusing');
});

await check('the counter sees a founder command take the lock (the probe works)', async () => {
  const before = await attempts();
  await as(founder, commands.eject_from_venue[0], commands.eject_from_venue[1]);
  assert.ok(await attempts() > before);
});

await check('a founder removal asks for the like lock before any other write or row lock', async () => {
  // Statement-level triggers would take it too, but only after the night row is
  // locked; the night lifecycle takes the like lock first, then that row.
  for (const name of ['eject_from_venue', 'moderate_case']) {
    const [{ body }] = (await db.query("select prosrc body from pg_proc where oid=$1::regprocedure", [`public.${name}(${name === 'eject_from_venue' ? 'uuid,uuid,text,text' : 'uuid,text'})`])).rows;
    const auth = body.indexOf('private.is_admin()'), lock = body.indexOf('private.lock_like_eligibility()');
    assert.ok(auth >= 0 && lock > auth, `${name}: authorization, then the like lock`);
    assert.ok(!/\b(select|insert|update|delete)\b/i.test(body.slice(auth, lock).replace(/raise exception[^;]*;/i, '')), `${name}: nothing between authorization and the lock`);
  }
});

// Guard for future commands: in a function a participant session can execute,
// the founder or reviewer test comes before the first request for the lock.
await check('no participant-callable command asks for the like lock before its founder or reviewer test', async () => {
  const rows = (await db.query(`select p.oid::regprocedure::text fn, p.prosrc body from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and has_function_privilege('authenticated',p.oid,'execute')
      and p.prosrc like '%lock_like_eligibility%'`)).rows;
  const late = rows.filter(({ body }) => {
    const lock = body.indexOf('lock_like_eligibility');
    const auth = body.search(/private\.(is_admin|can_review_\w+)\(/);
    return auth > lock;
  }).map(({ fn }) => fn);
  assert.deepEqual(late, []);
});

// #674: one lock order for a night. The like lock comes before the night row, so
// an arrival and a like can never wait for each other. public.check_in lost that
// order once, when a later migration rewrote it from an older body: this reads the
// catalog after every migration, so the next rewrite that drops it fails here.
// The same order under real concurrent sessions is in test-lock-order-concurrency.
const BARRIER_TABLES = 'presence|profiles|photo_state|blocks|venue_ejections|venue_nights|venues';
// Commands that lock the night row and never ask for the like lock, with the
// reason each one cannot wait for it afterwards.
const NIGHT_ROW_WITHOUT_LIKE_LOCK = {
  'private.lock_stats_night': 'shared lock for collection; its callers either hold the like lock already or never ask for it',
  'public.record_venue_scan': 'writes only the scanning account\'s own collection rows',
  'public.admin_venue_night_report': 'founder read',
  'private.finalize_night_report': 'called by the night transition, which already holds the like lock',
  'private.launch_event_guard': 'booking settings only',
  'private.launch_lock': 'booking rows only',
};
const functions = async () => (await db.query(`select n.nspname||'.'||p.proname fn, p.prosrc body from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.prolang=(select oid from pg_language where lanname='plpgsql')`)).rows
  .map(({ fn, body }) => ({ fn, body: body.replace(/--[^\n]*/g, '') }));
const nightRowLock = /from\s+(?:public\.)?venue_nights\b[^;]*?\bfor\s+(?:no\s+key\s+)?(?:update|share)\b|(?:update|delete\s+from)\s+(?:only\s+)?(?:public\.)?venue_nights\b/i;
const barrierWrite = new RegExp(`(?:insert\\s+into|update|delete\\s+from)\\s+(?:only\\s+)?(?:public\\.)?(?:${BARRIER_TABLES})\\b`, 'i');

await check('every command that locks the night row asks for the like lock first, or is known never to ask for it', async () => {
  const lockers = (await functions()).filter(({ body }) => nightRowLock.test(body));
  const late = lockers.filter(({ fn, body }) => {
    const lock = body.indexOf('lock_like_eligibility'), night = body.search(nightRowLock);
    return !(lock >= 0 && lock < night) && !(fn in NIGHT_ROW_WITHOUT_LIKE_LOCK);
  }).map(({ fn }) => fn).sort();
  assert.deepEqual(late, [], 'these commands lock the night row before, or without, private.lock_like_eligibility()');
  assert.ok(lockers.some(({ fn }) => fn === 'public.check_in'), 'the check reads public.check_in');
  // The exemptions stay honest: each still exists, still locks the night row
  // without the like lock, and writes no table whose trigger asks for it.
  for (const fn of Object.keys(NIGHT_ROW_WITHOUT_LIKE_LOCK)) {
    const found = lockers.find(row => row.fn === fn);
    assert.ok(found, `${fn} no longer locks the night row: remove its exemption`);
    assert.ok(!found.body.includes('lock_like_eligibility'), `${fn} asks for the like lock: remove its exemption`);
    assert.ok(!barrierWrite.test(found.body), `${fn} writes a table that asks for the like lock after it locked the night row`);
  }
});

await check('collection shares the night row; ending and rescheduling a night keep their exclusive lock', async () => {
  const [{ body }] = (await functions()).filter(({ fn }) => fn === 'private.lock_stats_night');
  assert.match(body, /from\s+public\.venue_nights\s+where\s+id=p_id\s+for\s+share\s*;/i, 'private.lock_stats_night takes FOR SHARE');
  assert.doesNotMatch(body, /for\s+(no\s+key\s+)?update/i);
  for (const fn of ['private.transition_venue_night', 'public.end_venue_night_now', 'public.update_venue_night_schedule']) {
    const [{ body: exclusive }] = (await functions()).filter(row => row.fn === fn);
    assert.match(exclusive, /from\s+public\.venue_nights[^;]*\bfor\s+update\b/i, `${fn} keeps its exclusive lock`);
  }
});

await check('like and match counts lock the two guests\' collection rows in person order', async () => {
  const [{ body }] = (await functions()).filter(({ fn }) => fn === 'private.collect_interaction');
  const ordered = /from\s+private\.night_people[^;]*order\s+by\s+person_id\s+for\s+no\s+key\s+update\s*;/gi;
  const locks = [...body.matchAll(ordered)].map(match => match.index);
  const counts = [...body.matchAll(/update\s+private\.night_people\b/gi)].map(match => match.index);
  assert.equal(locks.length, 2, 'one ordered lock for likes, one for matches');
  assert.equal(counts.length, 3);
  assert.ok(locks[0] < counts[0] && counts[1] < locks[1] && locks[1] < counts[2], 'each ordered lock comes before the counts it protects');
});

// #674: an arrival holds the like lock while it waits for its night row, and every
// like in every venue needs that lock. One that cannot succeed must not ask for it.
await check('an arrival that cannot succeed is refused without asking for the like lock, with the refusal it always had', async () => {
  const [adult, removed, nobody] = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of [adult, removed, nobody]) await db.query('insert into auth.users(id) values($1)', [id]);
  for (const id of [adult, removed]) {
    await db.query("insert into public.profiles(id,first_name) values($1,'Adult')", [id]);
    await db.query('insert into public.profile_private(id,adult_confirmed_at) values($1,now())', [id]);
  }
  await as(founder, "select public.eject_from_venue($1,$2,'other',null)", [removed, venue]);
  const closed = randomUUID();
  await db.query("insert into public.venues(id,slug,name,city,timezone,is_live) values($1,$2,'Closed bar','Paris','Europe/Paris',true)", [closed, `closed-${closed}`]);
  const refused = {
    'no open night': [adult, closed, /venue not open/],
    'no profile': [nobody, venue, /complete adult-confirmed profile required/],
    'profile without adult confirmation': [stranger, venue, /complete adult-confirmed profile required/],
    'removed for the night': [removed, venue, /ejected from venue/],
    // The order of the refusals is unchanged: the night first, then the profile.
    'no profile and no open night': [nobody, closed, /venue not open/],
  };
  const early = [];
  for (const [name, [user, place, message]] of Object.entries(refused)) {
    const before = await attempts();
    await assert.rejects(as(user, 'select public.check_in($1)', [place]), message, name);
    if (await attempts() !== before) early.push(name);
  }
  assert.deepEqual(early, [], 'these refused arrivals asked for the like-eligibility lock');
  // The probe works on this command, and an arrival that can succeed still gets in.
  const before = await attempts();
  const [presence] = await as(adult, 'select venue_night_id,is_visible from public.check_in($1)', [venue]);
  assert.deepEqual(presence, { venue_night_id: night, is_visible: true });
  assert.ok(await attempts() > before, 'an arrival that can succeed takes the like lock');
});

await check('an arrival is judged again under its locks, on the clock and not on the time its transaction started', async () => {
  const [{ body }] = (await functions()).filter(({ fn }) => fn === 'public.check_in');
  const barrier = body.indexOf('private.lock_like_eligibility()'), row = body.search(nightRowLock), firstWrite = body.search(/\b(?:insert\s+into|update)\s+public\.presence\b/i);
  assert.ok(barrier >= 0 && barrier < row && row < firstWrite, 'the like lock, then the night row, then the first write');
  // now() does not move while the call waits; a condition of the night query is read before the wait on the row.
  const recheck = body.indexOf('clock_timestamp()>=night.closes_at');
  assert.ok(recheck > row && recheck < firstWrite, 'the end of the night is tested on the clock after the night row is locked, before any write');
  assert.doesNotMatch(body, /now\(\)\s*<\s*closes_at/i, 'no test of the end of the night on the transaction start time');
  for (const refusal of ['venue not open', 'complete adult-confirmed profile required', 'ejected from venue']) {
    const at = [...body.matchAll(new RegExp(`raise exception '${refusal}'`, 'g'))].map(match => match.index);
    assert.ok(at.length >= 2 && at[0] < barrier && at[1] > row && at[1] < firstWrite, `'${refusal}': once before the like lock, once under the locks and before any write`);
  }
  // The writes wait too (a presence closed in another venue waits for that
  // venue's night row): the last thing an arrival does is test the clock again.
  const lastWrite = Math.max(...[...body.matchAll(/\b(?:insert\s+into|update)\s+public\.presence\b|private\.transition_venue_night\(/gi)].map(match => match.index));
  const lastTest = body.lastIndexOf("if clock_timestamp()>=night.closes_at then raise exception 'venue not open'");
  assert.ok(lastTest > lastWrite, 'the end of the night is tested once more after the last write');
  assert.match(body.slice(lastTest), /^if clock_timestamp\(\)>=night\.closes_at then raise exception 'venue not open'; end if;\s*return result;\s*end;\s*$/, 'nothing but the return follows that test');
});

await check('a conversation is counted under the lock of its match, taken before the messages are read', async () => {
  const [{ body }] = (await functions()).filter(({ fn }) => fn === 'private.upsert_conversation_event');
  const lock = body.search(/pg_advisory_xact_lock\(pg_catalog\.hashtextextended\('conversation-event:'\|\|p_match_id::text,0\)\)/);
  const firstRead = body.search(/\bfrom\s+public\.(?:messages|matches)\b/i), write = body.search(/insert\s+into\s+public\.venue_conversation_events\b/i);
  assert.ok(lock >= 0 && lock < firstRead && firstRead < write, 'the match lock, then the count, then the write');
  // Not the night: messages of other matches must not wait for this one.
  assert.doesNotMatch(body, /venue_nights/i);
});

await check('a statement locks every match it sends messages to before it writes about any, then tests the night again', async () => {
  // The triggers of public.messages, in the order they fire for a row. The
  // conversation locks are taken by the first AFTER trigger, so the statistics
  // trigger that follows writes under them.
  const triggers = (await db.query(`select t.tgname name, (t.tgtype & 2)<>0 before, (t.tgtype & 1)<>0 "row", t.tgfoid::regproc::text fn,
      coalesce(t.tgnewtable::text,'') "rows"
    from pg_trigger t where t.tgrelid='public.messages'::regclass and not t.tgisinternal order by t.tgname`)).rows;
  assert.deepEqual(triggers, [
    { name: 'a00_validate_message_input', before: true, row: true, fn: 'private.normalize_message_input', rows: '' },
    { name: 'messages_record_analytics', before: false, row: true, fn: 'record_message_analytics', rows: 'sent_messages' },
    { name: 'stats_message', before: false, row: true, fn: 'private.collect_interaction', rows: '' },
    { name: 'z_stats_guard', before: true, row: true, fn: 'private.guard_stats_interaction', rows: '' },
  ]);
  const [{ body }] = (await functions()).filter(({ fn }) => fn === 'public.record_message_analytics');
  const ordered = body.search(/select\s+distinct\s+pg_catalog\.hashtextextended\('conversation-event:'\|\|sent\.match_id::text,0\)\s+from\s+sent_messages\s+sent\s+order\s+by\s+1/i);
  const lock = body.indexOf('pg_catalog.pg_advisory_xact_lock(lock_key)'), night = body.indexOf('private.lock_stats_night(night_id)'), write = body.indexOf('private.upsert_conversation_event(new.match_id)');
  assert.ok(ordered >= 0 && ordered < lock && lock < night && night < write, 'every match of the statement in lock key order, then the night, then the count');
  assert.match(body.slice(night, write), /raise exception 'venue night ended' using errcode='42501'/, 'a message that waited past the end is refused as the statistics guard refuses it');
  // The count keeps the same key, so a caller outside the trigger is serialised too.
  const [{ body: count }] = (await functions()).filter(({ fn }) => fn === 'private.upsert_conversation_event');
  assert.ok(count.includes("pg_catalog.hashtextextended('conversation-event:'||p_match_id::text,0)"));
});

await check('a statement that sends no message does nothing, and a multi-row send counts each match once per message', async () => {
  const [sender, first, second] = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of [sender, first, second]) {
    await db.query('insert into auth.users(id) values($1)', [id]);
    await db.query("insert into public.profiles(id,first_name) values($1,'Sender')", [id]);
  }
  const pairs = [[sender, first], [sender, second]].map(pair => [...pair].sort());
  const ids = [];
  for (const [a, b] of pairs) ids.push((await db.query("insert into public.matches(profile_a,profile_b,venue_id,venue_night_id,expires_at) values($1,$2,$3,$4,now()+interval '1 day') returning id", [a, b, venue, night])).rows[0].id);
  const events = async () => (await db.query('select message_count n from public.venue_conversation_events where match_id=any($1::uuid[]) order by 1', [ids])).rows.map(row => row.n);
  await db.query("insert into public.messages(match_id,sender_id,body) select $1::uuid,$2::uuid,'hello' where false", [ids[0], sender]);
  assert.deepEqual(await events(), [], 'no row, no conversation');
  await db.query("insert into public.messages(match_id,sender_id,body) values($1,$3,'hello'),($2,$3,'hello'),($1,$3,'again')", [...ids, sender]);
  assert.deepEqual(await events(), [1, 2]);
});

if (failed.length) { console.log(`${failed.length} like-lock authorization checks failed`); process.exit(1); }
console.log(`${checks} like-lock authorization checks passed`);
