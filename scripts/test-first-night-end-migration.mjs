// Rehearsal of 20261210000001_first_night_closes_at_midnight.sql, the one-off
// change of the first night's end (docs/decisions/2026-12-10-first-night-closes-at-midnight.md).
// The file's own statements run here, with only its three literals (night id,
// previous end, new end) replaced by those of a test night built in the state of
// the real one: bookings open, a paid deposit, the night not opened yet.
//
// It proves the change (closes_at only, the participant state follows, the
// booking schedule guard is still on), every case where the file must do
// nothing or is refused without failing the release, and a whole night lived on
// the real clock with the new end, next to an untouched night that ends at the
// previous time. Built from the whole migrations directory, as production is.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { moddatetime } from '@electric-sql/pglite/contrib/moddatetime';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const MIGRATION = '20261210000001_first_night_closes_at_midnight.sql';
const REAL = { id: 'b42a5746-aae3-4526-8d89-28ebe4379212', previous: '2026-12-10T22:00:00Z', next: '2026-12-10T23:00:00Z' };

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const db = new PGlite({ extensions: { btree_gist, moddatetime, pgcrypto, uuid_ossp } });
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const iso = value => new Date(value).toISOString();
let checks = 0;
async function check(name, fn) { await fn(); checks++; console.log(`PASS ${name}`); }

// The migration with the test night's values. Each literal must be in the file
// exactly once, so a rewrite of the file cannot leave this rehearsal on stale text.
const source = read(`supabase/migrations/${MIGRATION}`);
function migrationFor({ id, previous, next }) {
  let sql = source;
  for (const [from, to] of [[REAL.id, id], [REAL.previous, previous], [REAL.next, next]]) {
    assert.equal(sql.split(from).length - 1, 1, `${from} appears exactly once in the migration`);
    sql = sql.replace(from, to);
  }
  return sql;
}
// Runs it and returns what it reported. It must never raise.
async function apply(values) {
  const messages = [];
  await db.exec(migrationFor(values), { onNotice: notice => messages.push(notice.message) });
  return messages.join('\n');
}

const nights = () => db.query('select * from public.venue_nights order by id').then(result => JSON.stringify(result.rows));
const night = id => one('select * from public.venue_nights where id=$1', [id]);
const publicEnd = async id => iso((await one('select closes_at from public.venue_night_public_state where venue_night_id=$1', [id])).closes_at);
const triggers = async () => (await db.query(`select tgname, tgenabled from pg_trigger
  where tgrelid='public.venue_nights'::regclass and not tgisinternal order by tgname`)).rows.map(row => `${row.tgname}:${row.tgenabled}`);
const ALL_ON = ['aaa_like_eligibility_lock:O', 'launch_night_cancelled:O', 'launch_night_guard:O', 'venue_nights_insert_public_state:O',
  'venue_nights_set_updated_at:O', 'venue_nights_update_public_state:O', 'zzz_like_eligibility_invalidate:O'];
const frozen = id => assert.rejects(db.query("update public.venue_nights set closes_at=closes_at+interval '1 minute' where id=$1", [id]),
  /booking schedule is frozen/, 'an ordinary schedule change is refused');

// A night in the state of the real one: scheduled, bookings open since days,
// one paid deposit, not opened.
async function bookedNight({ opens, launch, end }) {
  const venue = randomUUID(), id = randomUUID();
  await db.query("insert into public.venues(id,slug,name,city,timezone) values($1,$2,'Rehearsal bar','Paris','Europe/Paris')", [venue, `rehearsal-${venue}`]);
  await db.query('insert into public.venue_nights(id,venue_id,waiting_opens_at,guaranteed_launch_at,closes_at,launch_threshold) values($1,$2,$3,$4,$5,8)',
    [id, venue, opens, launch, end]);
  await db.query(`insert into private.launch_events(night_id,registration_opens_at,capacity,deposit_minor,currency,policy_version)
    values($1,clock_timestamp()-interval '10 days',20,1000,'eur','launch-v1')`, [id]);
  const reservation = randomUUID();
  await db.query(`insert into private.launch_reservations(id,night_id,email,first_name,locale,policy_version,late_cancellation_acknowledged,hold_until,state,confirmed_at,created_at,accepted_at)
    values($1,$2,$3,'Guest','en','launch-v1',true,now()+interval '1 hour','confirmed',now(),now()-interval '1 day',now()-interval '1 day')`,
    [reservation, id, `guest-${reservation.slice(0, 8)}@example.com`]);
  await db.query("insert into private.launch_payments(reservation_id,amount_minor,currency,state,payment_id,paid_at) values($1,1000,'eur','paid',$2,now())",
    [reservation, `pi_${reservation.slice(0, 8)}`]);
  return { id, venue };
}
async function person() {
  const id = randomUUID();
  await db.query('insert into auth.users(id) values($1)', [id]);
  // Gender needs matching consent; its foreign key is deferred to the commit.
  await db.exec(`begin;
    select private.record_matching_consent('${id}',gen_random_uuid(),'matching-v1-draft','en');
    insert into public.profiles(id,first_name,photo_url,gender,interested_in) values('${id}','Test','${id}/photo.jpg','woman',array['woman']);
    commit;`);
  await db.query('insert into public.profile_private(id,adult_confirmed_at) values($1,now())', [id]);
  return id;
}
const enter = (who, { id, venue }) => db.query('insert into public.presence(profile_id,venue_id,venue_night_id) values($1,$2,$3)', [who, venue, id]);
// Through the like guard, which copies the night's end into expires_at.
const like = async (a, b, { id, venue }) => iso((await one(
  'insert into public.likes(liker_id,liked_id,venue_id,venue_night_id) values($1,$2,$3,$4) returning expires_at', [a, b, venue, id])).expires_at);
const lifecycle = () => db.query('select public.run_venue_night_lifecycle()');
const offset = (base, seconds) => new Date(base + seconds * 1000).toISOString();
async function waitUntil(instant) {
  for (;;) {
    if ((await one('select clock_timestamp() >= $1::timestamptz as reached', [instant])).reached) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

try {
  await db.exec(read('tests/helpers/supabase-platform.sql'));
  for (const file of readdirSync(new URL('../supabase/migrations', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) {
    const messages = [];
    await db.exec(read(`supabase/migrations/${file}`).replace(/create extension if not exists (pg_cron|pg_net)[^;]*;/gi, ''),
      { onNotice: notice => messages.push(notice.message) });
    // The real file on a database that does not hold the night (an empty one, or development).
    if (file === MIGRATION) assert.match(messages.join('\n'), /nothing to change here/, 'the file itself replays as a no-op');
  }
  await db.exec("set timezone='UTC'");
  assert.deepEqual(await triggers(), ALL_ON, 'the replay leaves every trigger of venue_nights on');

  // A far night for the cases that need no clock: 20:00, 20:30, 23:00 -> 00:00.
  const far = { opens: '2030-01-10T19:00:00.000Z', launch: '2030-01-10T19:30:00.000Z', previous: '2030-01-10T22:00:00.000Z', next: '2030-01-10T23:00:00.000Z' };
  const scheduled = () => bookedNight({ opens: far.opens, launch: far.launch, end: far.previous });

  await check('an unknown night changes nothing and raises nothing', async () => {
    await scheduled();
    const before = await nights();
    assert.match(await apply({ id: randomUUID(), previous: far.previous, next: far.next }), /nothing to change here/);
    assert.equal(await nights(), before);
    assert.deepEqual(await triggers(), ALL_ON);
  });

  await check('a night that already opened is left alone', async () => {
    const subject = await scheduled();
    // Fixture only: the row as the minute job leaves it at opening time.
    await db.exec('alter table public.venue_nights disable trigger launch_night_guard');
    await db.query("update public.venue_nights set status='waiting', opened_at=now() where id=$1", [subject.id]);
    await db.exec('alter table public.venue_nights enable trigger launch_night_guard');
    const before = await nights();
    assert.match(await apply({ id: subject.id, previous: far.previous, next: far.next }), /nothing to change here/);
    assert.equal(await nights(), before);
    await db.query("update public.venue_nights set terminal_at=now(), terminal_reason='cancelled', status='closed' where id=$1", [subject.id]);
    assert.match(await apply({ id: subject.id, previous: far.previous, next: far.next }), /nothing to change here/, 'nor a night that ended');
  });

  await check('a night whose end is not the expected previous one is left alone', async () => {
    const venue = await bookedNight({ opens: far.opens, launch: far.launch, end: '2030-01-10T21:59:00.000Z' });
    const before = await nights();
    assert.match(await apply({ id: venue.id, previous: far.previous, next: far.next }), /nothing to change here/);
    assert.equal(await nights(), before);
  });

  await check('a change the database refuses leaves the night and the guard as they were, without failing', async () => {
    const subject = await scheduled();
    // Another night of the same venue from 23:30: the new end would overlap it.
    await db.query(`insert into public.venue_nights(venue_id,waiting_opens_at,guaranteed_launch_at,closes_at)
      values($1,'2030-01-10T22:30:00Z','2030-01-10T22:45:00Z','2030-01-11T01:00:00Z')`, [subject.venue]);
    const before = await nights();
    const report = await apply({ id: subject.id, previous: far.previous, next: far.next });
    assert.match(report, /left as it was: .*venue_nights_no_overlapping_nonterminal/);
    assert.match(report, /0 row changed/);
    assert.equal(await nights(), before);
    assert.deepEqual(await triggers(), ALL_ON, 'the guard switched off inside the failed block is back on');
    await frozen(subject.id);
  });

  await check('a role that does not own the table is refused without failing, and changes nothing', async () => {
    const subject = await scheduled();
    await db.exec(`create role rehearsal_not_owner bypassrls;
      grant usage on schema private to rehearsal_not_owner;
      grant select, update on public.venue_nights to rehearsal_not_owner;
      grant execute on function private.lock_like_eligibility() to rehearsal_not_owner;`);
    const before = await nights();
    await db.exec('set role rehearsal_not_owner');
    let report;
    try { report = await apply({ id: subject.id, previous: far.previous, next: far.next }); } finally { await db.exec('reset role'); }
    assert.match(report, /left as it was: must be owner of table venue_nights/);
    assert.equal(await nights(), before);
    assert.deepEqual(await triggers(), ALL_ON);
  });

  await check('the expected night gets the new end and nothing else moves', async () => {
    const subject = await scheduled();
    const other = await scheduled();
    await frozen(subject.id);
    const [before, others] = [await night(subject.id), await night(other.id)];
    assert.equal(await publicEnd(subject.id), far.previous);
    assert.match(await apply({ id: subject.id, previous: far.previous, next: far.next }), /1 row changed/);
    const after = await night(subject.id);
    assert.equal(iso(after.closes_at), far.next, 'closes_at is the new end');
    assert.deepEqual({ ...after, closes_at: null, updated_at: null }, { ...before, closes_at: null, updated_at: null }, 'no other column of the night moved');
    assert.deepEqual([iso(after.waiting_opens_at), iso(after.guaranteed_launch_at)], [far.opens, far.launch]);
    assert.equal(await publicEnd(subject.id), far.next, 'the state participants read follows');
    assert.deepEqual(await night(other.id), others, 'a night in the same state with another id is untouched');
    const page = (await one('select public.launch_event_availability($1) as payload', [subject.id])).payload;
    assert.deepEqual([iso(page.starts_at), iso(page.ends_at), page.status, page.registration_open], [far.opens, far.next, 'open', true], 'the booking page payload carries the new end');
    assert.deepEqual(await triggers(), ALL_ON, 'the guard is back on');
    await frozen(subject.id);
    assert.equal(iso((await night(subject.id)).closes_at), far.next);
    const again = await nights();
    assert.match(await apply({ id: subject.id, previous: far.previous, next: far.next }), /nothing to change here/, 'a second run finds nothing to do');
    assert.equal(await nights(), again);
  });

  await check('a night lived with the new end: opens, launches, likes and matches carry it, it outlives the previous end and ends at the new one', async () => {
    // Real clock: opening in 3 s, launch at 5 s, previous end at 11 s, new end at 19 s.
    const base = Date.now();
    const times = { opens: offset(base, 3), launch: offset(base, 5), previous: offset(base, 11), next: offset(base, 19) };
    const target = await bookedNight({ opens: times.opens, launch: times.launch, end: times.previous });
    // Same schedule, not named by the migration: what the night does without it.
    const control = await bookedNight({ opens: times.opens, launch: times.launch, end: times.previous });
    const [ana, ben, cam, dan, eve, fay] = [await person(), await person(), await person(), await person(), await person(), await person()];
    assert.match(await apply({ id: target.id, previous: times.previous, next: times.next }), /1 row changed/);
    assert.ok(Date.now() < base + 3000, 'the change landed before the opening, as it must tonight');

    await waitUntil(times.opens); await lifecycle();
    for (const subject of [target, control]) {
      const row = await night(subject.id);
      assert.deepEqual([row.status, row.opened_at !== null, row.terminal_at], ['waiting', true, null], 'opened at the scheduled time');
    }
    await waitUntil(times.launch); await lifecycle();
    for (const subject of [target, control]) {
      const row = await night(subject.id);
      assert.deepEqual([row.status, row.launch_reason, row.terminal_at], ['live', 'guaranteed', null], 'launched at the guaranteed time');
    }

    for (const who of [ana, ben, eve, fay]) await enter(who, target);
    for (const who of [cam, dan]) await enter(who, control);
    assert.equal(await like(ana, ben, target), times.next, 'a like of the changed night ends at the new end');
    assert.equal(await like(ben, ana, target), times.next);
    const match = await one('select expires_at from public.matches where venue_night_id=$1', [target.id]);
    assert.equal(iso(match.expires_at), times.next, 'the match ends at the new end');
    assert.equal(await like(cam, dan, control), times.previous, 'without the migration a like ends at the previous end');
    assert.equal(await like(dan, cam, control), times.previous);

    await waitUntil(times.previous); await lifecycle();
    const ended = await night(control.id);
    assert.deepEqual([ended.status, ended.terminal_reason], ['closed', 'scheduled_end'], 'the untouched night ends at the previous time');
    assert.equal((await one('select count(*)::int n from public.matches where venue_night_id=$1', [control.id])).n, 0);
    const alive = await night(target.id);
    assert.deepEqual([alive.status, alive.terminal_at], ['live', null], 'the changed night is still live after the previous end');
    assert.equal((await one('select count(*)::int n from public.matches where venue_night_id=$1', [target.id])).n, 1, 'its match is kept');
    assert.equal((await one('select count(*)::int n from public.presence where venue_night_id=$1 and left_at is null', [target.id])).n, 4, 'its guests are still checked in');
    assert.equal(await like(eve, fay, target), times.next, 'a like is still accepted after the previous end');
    assert.ok((await one('select clock_timestamp() < $1::timestamptz as early', [times.next])).early, 'these checks ran before the new end');

    await waitUntil(times.next); await lifecycle();
    const done = await night(target.id);
    assert.deepEqual([done.status, done.terminal_reason], ['closed', 'scheduled_end'], 'the changed night ends at the new end');
    assert.ok(done.terminal_at >= new Date(times.next), 'not before it');
    for (const table of ['public.likes', 'public.matches']) {
      assert.equal((await one(`select count(*)::int n from ${table} where venue_night_id=$1`, [target.id])).n, 0, `${table} cleaned at the end`);
    }
    assert.equal((await one('select count(*)::int n from public.presence where venue_night_id=$1 and left_at is null', [target.id])).n, 0);
  });

  console.log(`First night end migration: ${checks} checks passed.`);
} finally {
  await db.close();
}
