// #674: arrivals, likes and profile completion must not abort each other.
// Imported by test-like-concurrency. Unlike the other modules of that suite, it
// runs on every migration replayed in a scratch database of the same disposable
// PostgreSQL 17 server: the defect lived in the functions as production has them
// (public.check_in rewritten without the eligibility barrier, and
// private.lock_stats_night taking the night row FOR UPDATE), not in the
// hand-assembled like schema.
//
// Lock order pinned here: like-eligibility barrier (231), then the night row,
// then the conversation lock of one match, then the guests' statistics rows in
// person order. A function takes only the locks it needs, never an earlier one
// after a later one. Statistics collection shares the night row; every other
// function that locks it keeps it exclusive.
//
// Every participant call runs on its own connection, with a bounded statement
// time. Simultaneous cases count exactly what was lost; deterministic cases hold
// a real lock in another session instead of sleeping. These are local SQL
// observations: they say nothing about the capacity of a hosted project.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { setImmediate } from 'node:timers/promises';
import { createReplayedDatabase, replayedClient } from './replayed-test-database.mjs';

const STATEMENT_TIMEOUT = '20s';
const DEADLOCK = '40P01';

// Runs every case against a scratch database that already holds the schema to
// judge: `database` is the handle createReplayedDatabase returned, and nothing
// else is accepted, so the cases cannot write anywhere else.
// Returns the exact figures of each simultaneous scenario and the failed cases.
// `only` keeps the cases whose name matches, for a focused run.
export async function runLockOrderScenarios(database, { log = console.log, only = null } = {}) {
  const clients = [];
  const connect = async () => {
    const client = replayedClient(database);
    await client.connect();
    await client.query(`set statement_timeout='${STATEMENT_TIMEOUT}'`);
    clients.push(client);
    return client;
  };
  // `reader` prepares fixtures as a participant, so that no measured connection
  // changes identity after its call is prepared.
  const admin = await connect(), observer = await connect(), holder = await connect(), reader = await connect();
  const pool = [];
  const session = async index => (pool[index] ??= await connect());
  const figures = {}, failed = [];
  let cases = 0;
  // Every case runs, so one run shows everything that is still out of order.
  async function check(name, fn) {
    if (only && !only.test(name)) return;
    try { await fn(); cases++; log(`PASS ${name}`); }
    catch (error) {
      failed.push(name); log(`FAIL ${name}\n  ${String(error.message).split('\n').join('\n  ')}`);
      // A failed case may leave a helper transaction open: release it for the next one.
      await Promise.allSettled(clients.map(client => client.query('rollback')));
      await Promise.allSettled(clients.map(client => client.query('reset role')));
    }
  }

  const one = async (sql, args = []) => (await admin.query(sql, args)).rows[0];
  const count = async (sql, args = []) => (await one(`select count(*)::int n from ${sql}`, args)).n;
  const outcome = promise => promise.then(result => ({ rows: result.rows }), error => ({ code: error.code ?? 'unknown', message: error.message }));
  const tally = results => {
    const errors = {};
    for (const { code } of results) if (code) errors[code] = (errors[code] ?? 0) + 1;
    return errors;
  };
  const as = async (client, role, user = null) => {
    await client.query("select set_config('request.jwt.claim.sub',$1,false)", [user ?? '']);
    await client.query(`set role ${role}`);
  };
  const release = client => client.query('reset role');
  async function waitFor(predicate, label) {
    const deadline = performance.now() + 8000;
    while (!(await predicate())) {
      if (performance.now() > deadline) throw new Error(`Barrier timed out: ${label}`);
      await setImmediate();
    }
  }
  const isBlocked = async client => (await observer.query('select cardinality(pg_blocking_pids($1))>0 blocked', [client.processID])).rows[0].blocked;
  const blocked = (client, label = 'the call waits on a lock') => waitFor(() => isBlocked(client), label);
  // A call either finishes or ends up waiting on a lock; nothing in between lasts.
  async function settledOrBlocked(client, pending) {
    let settled = false;
    pending.then(() => { settled = true; });
    await waitFor(async () => settled || await isBlocked(client), 'the call finishes or waits on a lock');
    return settled ? 'settled' : 'blocked';
  }
  // Whether any other transaction holds a lock, of any strength, on the night row.
  async function nightRowIsFree(night) {
    await observer.query('begin');
    try { await observer.query('select 1 from public.venue_nights where id=$1 for update nowait', [night]); return true; }
    catch (error) { if (error.code === '55P03') return false; throw error; }
    finally { await observer.query('rollback'); }
  }

  // --- fixtures -----------------------------------------------------------
  const founder = crypto.randomUUID();
  await admin.query('insert into auth.users(id) values($1)', [founder]);
  await admin.query('insert into public.admins(user_id) values($1)', [founder]);
  // A complete, consenting profile with an approved photo: someone the room shows.
  async function person({ gender = 'woman', interested = ['man'], consent = true } = {}) {
    const id = crypto.randomUUID();
    await admin.query('insert into auth.users(id) values($1)', [id]);
    await admin.query('begin');
    if (consent) await admin.query("select private.record_matching_consent($1,gen_random_uuid(),'matching-v1-draft','en')", [id]);
    // Gender and preferences exist only with matching consent.
    if (consent) await admin.query("insert into public.profiles(id,first_name,photo_url,gender,interested_in) values($1,'Test',$2,$3,$4)", [id, `${id}/photo.jpg`, gender, interested]);
    else await admin.query("insert into public.profiles(id,first_name,photo_url) values($1,'Test',$2)", [id, `${id}/photo.jpg`]);
    await admin.query('commit');
    await admin.query('insert into public.profile_private(id,adult_confirmed_at) values($1,now())', [id]);
    return id;
  }
  const people = async (amount, options) => { const ids = []; for (let i = 0; i < amount; i++) ids.push(await person(options)); return ids; };
  // One cast for every case: opening a night removes the previous one, so the
  // same guests arrive fresh each time.
  const cast = { women: await people(60), men: await people(60, { gender: 'man', interested: ['woman'] }) };
  // Someone who scanned the door code and has not finished a profile yet.
  async function scanner(venue) {
    const id = crypto.randomUUID();
    await admin.query('insert into auth.users(id) values($1)', [id]);
    await as(reader, 'authenticated', id);
    try { await reader.query('select public.record_venue_scan($1)', [venue]); } finally { await release(reader); }
    const path = `${id}/${crypto.randomUUID()}.jpg`;
    await admin.query(`insert into storage.objects(bucket_id,name,metadata) values('profile-photos',$1,'{"size":1000,"mimetype":"image/jpeg"}')`, [path]);
    return { id, path };
  }
  const newProfile = JSON.stringify({ first_name: 'Test', gender: 'woman', interested_in: ['man'], adult_confirmed: true,
    matching_consent: true, matching_consent_version: 'matching-v1-draft', matching_consent_locale: 'en' });
  // A live night that collects statistics from its start, so its report is complete.
  let previousVenue = null;
  async function liveNight() {
    // With its nights, presences, interactions, reports and collection rows.
    if (previousVenue) await admin.query('delete from public.venues where id=$1', [previousVenue]);
    const venue = previousVenue = crypto.randomUUID(), night = crypto.randomUUID();
    await admin.query("insert into public.venues(id,slug,name,city,timezone,is_live) values($1,$2,'Lock order bar','Paris','Europe/Paris',true)", [venue, `lock-order-${venue}`]);
    await admin.query(`insert into public.venue_nights(id,venue_id,waiting_opens_at,guaranteed_launch_at,closes_at,status,opened_at,launched_at,launch_reason,stats_started_at)
      values($1,$2,now()-interval '2 hours',now()-interval '1 hour',now()+interval '3 hours','live',now()-interval '2 hours',now()-interval '1 hour','threshold',now()-interval '3 hours')`, [night, venue]);
    return { venue, night };
  }
  // Guests already in the room when the case starts. A guest belongs to one room
  // at a time, also when an earlier case failed before its night was removed.
  const enter = async ({ venue, night }, ids) => {
    await admin.query('update public.presence set left_at=now() where left_at is null and profile_id=any($1::uuid[])', [ids]);
    await admin.query('insert into public.presence(profile_id,venue_id,venue_night_id) select unnest($1::uuid[]),$2,$3', [ids, venue, night]);
  };
  // The like token the room hands the actor for that candidate.
  async function tokenFor(venue, actor, target) {
    await as(reader, 'authenticated', actor);
    try { return (await reader.query('select like_token from public.room_candidates($1) where id=$2', [venue, target])).rows[0]?.like_token ?? null; }
    finally { await release(reader); }
  }
  const candidatesOf = async (venue, actor) => {
    await as(reader, 'authenticated', actor);
    try { return (await reader.query('select id from public.room_candidates($1)', [venue])).rows.map(row => row.id); } finally { await release(reader); }
  };
  // Calls, each bound to its own connection, prepared so that only the measured
  // statement is left to send.
  const likeCall = async (index, { night, venue }, actor, target) => {
    const client = await session(index), token = await tokenFor(venue, actor, target);
    await as(client, 'authenticated', actor);
    return { client, kind: 'like', run: () => client.query("select accepted,liked,match_id from public.write_like($1,$2,'like',$3,$4)", [night, target, crypto.randomUUID(), token]) };
  };
  // Prepared one after the other: the token reads share one connection.
  const likeCalls = async (room, pairs, offset = 0) => {
    const calls = [];
    for (const [index, [actor, target]] of pairs.entries()) calls.push(await likeCall(offset + index, room, actor, target));
    return calls;
  };
  const arrivalCall = async (index, { venue }, actor) => {
    const client = await session(index);
    await as(client, 'authenticated', actor);
    return { client, kind: 'arrival', run: () => client.query('select id,is_visible from public.check_in($1)', [venue]) };
  };
  const profileCall = async (index, { id, path }) => {
    const client = await session(index);
    await as(client, 'service_role');
    return { client, kind: 'profile', run: () => client.query('select public.submit_profile_photo($1,$2,0,$3::jsonb)', [id, path, newProfile]) };
  };
  // Sends every call in the same turn and waits for all of them.
  async function together(calls) {
    const started = performance.now();
    const results = await Promise.all(calls.map(call => outcome(call.run())));
    await Promise.all(calls.map(call => release(call.client)));
    results.forEach((result, index) => { result.kind = calls[index].kind; });
    return { results, ms: Math.round(performance.now() - started) };
  }
  const of = (results, kind) => results.filter(result => result.kind === kind);
  const accepted = results => results.filter(result => result.rows?.[0]?.accepted === true).length;
  const succeeded = results => results.filter(result => result.rows).length;
  const nightTotals = async night => one(`select
    (select count(*)::int from public.likes where venue_night_id=$1) likes,
    (select count(*)::int from public.matches where venue_night_id=$1) matches,
    (select count(*)::int from public.venue_match_events where venue_night_id=$1) match_events,
    (select count(*)::int from public.presence where venue_night_id=$1 and left_at is null) present,
    (select coalesce(sum(likes_sent),0)::int from private.night_people where venue_night_id=$1) sent,
    (select coalesce(sum(likes_received),0)::int from private.night_people where venue_night_id=$1) received,
    (select coalesce(sum(matches),0)::int from private.night_people where venue_night_id=$1) matched,
    (select count(*)::int from private.night_people where venue_night_id=$1 and entered_at is not null) entered`, [night]);

  try {
    // --- the three simultaneous scenarios of #674 -------------------------
    await check('60 simultaneous likes between 120 unrelated guests all land, and no match appears without a like back', async () => {
      const room = await liveNight();
      const { women, men } = cast;
      await enter(room, [...women, ...men]);
      const first = await together(await likeCalls(room, women.map((woman, i) => [woman, men[i]])));
      const afterFirst = await nightTotals(room.night);
      // Discretion: a liked guest reads no like and no match about it.
      await as(reader, 'authenticated', men[0]);
      const seen = (await reader.query('select (select count(*)::int from public.likes) likes,(select count(*)::int from public.matches) matches')).rows[0];
      await release(reader);
      const second = await together(await likeCalls(room, men.map((man, i) => [man, women[i]])));
      const afterSecond = await nightTotals(room.night);
      figures.unrelatedLikes = { calls: 60, accepted: accepted(first.results), lost: 60 - accepted(first.results), errors: tally(first.results), ms: first.ms,
        rows: afterFirst.likes, matchesWithoutLikeBack: afterFirst.matches };
      figures.likesBack = { calls: 60, accepted: accepted(second.results), lost: 60 - accepted(second.results), errors: tally(second.results), ms: second.ms,
        matches: afterSecond.matches, matchEvents: afterSecond.match_events };
      assert.deepEqual(figures.unrelatedLikes.errors, {}, 'no like is aborted');
      assert.equal(figures.unrelatedLikes.accepted, 60);
      assert.deepEqual({ likes: afterFirst.likes, matches: afterFirst.matches, sent: afterFirst.sent, received: afterFirst.received },
        { likes: 60, matches: 0, sent: 60, received: 60 }, 'one row and one count per like, no match from a one-way like');
      assert.deepEqual(seen, { likes: 0, matches: 0 }, 'the liked guest learns nothing');
      assert.deepEqual(figures.likesBack.errors, {}, 'no like back is aborted');
      assert.ok(second.results.every(result => result.rows?.[0]?.accepted && result.rows[0].match_id), 'every like back returns its match');
      assert.deepEqual({ likes: afterSecond.likes, matches: afterSecond.matches, events: afterSecond.match_events, sent: afterSecond.sent, received: afterSecond.received, matched: afterSecond.matched },
        { likes: 120, matches: 60, events: 60, sent: 120, received: 120, matched: 120 }, 'exactly one match per mutual pair, every aggregate kept');
    });

    await check('20 simultaneous arrivals, each with 2 unrelated likes: every guest gets in and every like lands', async () => {
      const room = await liveNight();
      const women = cast.women.slice(0, 40), men = cast.men.slice(0, 40), newcomers = cast.women.slice(40);
      await enter(room, [...women, ...men]);
      const likes = await likeCalls(room, women.map((woman, i) => [woman, men[i]]));
      // Sent as a door would see them: an arrival, then two likes from the room.
      const calls = [];
      for (let i = 0; i < 20; i++) calls.push(await arrivalCall(40 + i, room, newcomers[i]), likes[2 * i], likes[2 * i + 1]);
      const { results, ms } = await together(calls);
      const totals = await nightTotals(room.night);
      figures.arrivalsWithLikes = { arrivals: 20, arrivalsLost: 20 - succeeded(of(results, 'arrival')), likes: 40, likesLost: 40 - accepted(of(results, 'like')),
        errors: tally(results), ms, present: totals.present, likeRows: totals.likes };
      assert.deepEqual(figures.arrivalsWithLikes.errors, {}, 'nothing is aborted');
      assert.deepEqual({ arrivalsLost: figures.arrivalsWithLikes.arrivalsLost, likesLost: figures.arrivalsWithLikes.likesLost }, { arrivalsLost: 0, likesLost: 0 });
      assert.deepEqual({ present: totals.present, entered: totals.entered, likes: totals.likes, sent: totals.sent }, { present: 100, entered: 100, likes: 40, sent: 40 });
    });

    await check('20 simultaneous arrivals, each while another guest finishes a profile: every guest gets in and every profile is saved', async () => {
      const room = await liveNight();
      const newcomers = cast.women.slice(0, 20), finishing = [];
      for (let i = 0; i < 20; i++) finishing.push(await scanner(room.venue));
      const calls = [];
      for (let i = 0; i < 20; i++) calls.push(await arrivalCall(i, room, newcomers[i]), await profileCall(20 + i, finishing[i]));
      const { results, ms } = await together(calls);
      const completed = await count('private.night_people where venue_night_id=$1 and completed_during', [room.night]);
      figures.arrivalsWithProfiles = { arrivals: 20, arrivalsLost: 20 - succeeded(of(results, 'arrival')), profiles: 20, profilesLost: 20 - succeeded(of(results, 'profile')),
        errors: tally(results), ms, completedDuringNight: completed };
      assert.deepEqual(figures.arrivalsWithProfiles.errors, {}, 'nothing is aborted');
      assert.deepEqual({ arrivalsLost: figures.arrivalsWithProfiles.arrivalsLost, profilesLost: figures.arrivalsWithProfiles.profilesLost }, { arrivalsLost: 0, profilesLost: 0 });
      assert.equal((await nightTotals(room.night)).present, 20);
      assert.equal(completed, 20, 'each profile finished during the night is counted once');
    });

    // --- the end of a night stays exclusive -------------------------------
    await check('a night ended while 20 likes and 10 arrivals are sent: nothing is aborted, nothing lands after the end, the report counts what landed', async () => {
      const room = await liveNight();
      const women = cast.women.slice(0, 20), men = cast.men.slice(0, 20), newcomers = cast.women.slice(20, 30);
      await enter(room, [...women, ...men]);
      const calls = await likeCalls(room, women.map((woman, i) => [woman, men[i]]));
      for (let i = 0; i < 10; i++) calls.push(await arrivalCall(20 + i, room, newcomers[i]));
      // A like prepared while the night is live, sent only after its end.
      const late = await likeCall(31, room, women[0], men[1]);
      const ending = await session(30);
      await as(ending, 'authenticated', founder);
      calls.push({ client: ending, kind: 'end', run: () => ending.query('select terminal_at from public.end_venue_night_now($1)', [room.night]) });
      const { results, ms } = await together(calls);
      const arrivals = of(results, 'arrival'), likes = of(results, 'like');
      const refusedArrivals = arrivals.filter(result => /venue not open/.test(result.message ?? '')).length;
      const report = await one('select likes,participants,matches from public.venue_night_reports where venue_night_id=$1', [room.night]);
      const left = await nightTotals(room.night);
      figures.nightEnd = { likes: 20, likesAccepted: accepted(likes), likesRefused: likes.filter(result => result.rows?.[0]?.accepted === false).length,
        arrivals: 10, arrivalsIn: succeeded(arrivals), arrivalsRefused: refusedArrivals, deadlocks: results.filter(result => result.code === DEADLOCK).length,
        otherErrors: tally(results.filter(result => result.code && !/venue not open/.test(result.message))), ms, report };
      assert.deepEqual(figures.nightEnd.otherErrors, {}, 'only "venue not open" may refuse a call');
      assert.equal(succeeded(of(results, 'end')), 1, 'the night ends');
      assert.equal(figures.nightEnd.likesAccepted + figures.nightEnd.likesRefused, 20, 'every like is answered: accepted before the end, refused after');
      assert.equal(figures.nightEnd.arrivalsIn + refusedArrivals, 10, 'every arrival is answered: in before the end, refused after');
      assert.deepEqual({ likes: left.likes, matches: left.matches, present: left.present, entered: left.entered }, { likes: 0, matches: 0, present: 0, entered: 0 },
        'the end removes the interactions, closes every presence and cleans the collection rows');
      assert.deepEqual(report, { likes: figures.nightEnd.likesAccepted, participants: 40 + figures.nightEnd.arrivalsIn, matches: 0 },
        'the report holds exactly the likes and arrivals accepted before the end');
      // After the end every door is closed.
      const after = await together([late, await arrivalCall(1, room, cast.women[59])]);
      assert.equal(after.results[0].rows?.[0]?.accepted, false, `a like after the end is refused: ${after.results[0].message}`);
      assert.match(after.results[1].message ?? '', /venue not open/, 'an arrival after the end is refused');
      assert.deepEqual(await nightTotals(room.night).then(totals => [totals.likes, totals.present, totals.entered]), [0, 0, 0]);
    });

    await check('likes and arrivals sent while a night is ending wait for it, then are all refused', async () => {
      const room = await liveNight();
      const women = cast.women.slice(0, 5), men = cast.men.slice(0, 5), newcomers = cast.women.slice(5, 10);
      await enter(room, [...women, ...men]);
      const calls = await likeCalls(room, women.map((woman, i) => [woman, men[i]]));
      for (let i = 0; i < 5; i++) calls.push(await arrivalCall(5 + i, room, newcomers[i]));
      const ending = await session(10);
      await as(ending, 'authenticated', founder);
      await ending.query('begin');
      await ending.query('select public.end_venue_night_now($1)', [room.night]);
      const pending = calls.map(call => outcome(call.run()));
      for (const call of calls) await blocked(call.client, 'the call waits for the end of the night');
      await ending.query('commit');
      const results = await Promise.all(pending);
      await Promise.all([...calls.map(call => release(call.client)), release(ending)]);
      results.forEach((result, index) => { result.kind = calls[index].kind; });
      assert.ok(of(results, 'like').every(result => result.rows?.[0]?.accepted === false), 'every like is refused, none is aborted');
      assert.ok(of(results, 'arrival').every(result => /venue not open/.test(result.message ?? '')), 'every arrival is refused as the venue is not open');
      assert.deepEqual(await nightTotals(room.night).then(totals => [totals.likes, totals.present, totals.entered]), [0, 0, 0]);
      assert.deepEqual(await one('select likes,participants from public.venue_night_reports where venue_night_id=$1', [room.night]), { likes: 0, participants: 10 });
    });

    await check('a message being sent holds the end of the night back, and a message sent during the end is refused', async () => {
      for (const endFirst of [false, true]) {
        const room = await liveNight();
        const [woman] = cast.women, [man] = cast.men;
        await enter(room, [woman, man]);
        const pair = await together([await likeCall(0, room, woman, man)]);
        const back = await together([await likeCall(0, room, man, woman)]);
        const match = back.results[0].rows?.[0]?.match_id;
        assert.ok(pair.results[0].rows?.[0]?.accepted && match, 'fixture: a mutual match');
        const sender = await session(1), ending = await session(2);
        await as(sender, 'authenticated', woman);
        await as(ending, 'authenticated', founder);
        const send = () => sender.query("insert into public.messages(match_id,sender_id,body) values($1,$2,'hello')", [match, woman]);
        const end = () => ending.query('select terminal_at from public.end_venue_night_now($1)', [room.night]);
        const [first, firstClient, second, secondClient] = endFirst ? [end, ending, send, sender] : [send, sender, end, ending];
        await firstClient.query('begin');
        await first();
        const pending = outcome(second());
        await blocked(secondClient, endFirst ? 'the message waits for the end of the night' : 'the end of the night waits for the message');
        await firstClient.query('commit');
        const result = await pending;
        await release(sender); await release(ending);
        const report = await one('select likes,matches,conversations from public.venue_night_reports where venue_night_id=$1', [room.night]);
        if (endFirst) {
          assert.equal(result.code, '42501', `the late message is refused as the night ended, got ${result.code}: ${result.message}`);
          assert.match(result.message, /venue night ended/);
          assert.deepEqual(report, { likes: 2, matches: 1, conversations: 0 });
        } else {
          assert.ok(result.rows, `the end of the night then succeeds: ${result.message}`);
          assert.deepEqual(report, { likes: 2, matches: 1, conversations: 1 }, 'the message sent before the end is counted');
        }
        assert.equal(await count('public.messages where match_id=$1', [match]), 0, 'no message outlives the night');
        assert.equal(await count('private.night_conversations where venue_night_id=$1', [room.night]), 0, 'no collection row is recreated after the end');
      }
    });

    // The night row is shared, so the two guests of a match can write at once.
    // What is counted about their conversation must not depend on who commits first.
    await check('two first messages sent at once by both guests of a match are both counted, and another match does not wait for them', async () => {
      const room = await liveNight();
      const [woman, otherWoman] = cast.women, [man, otherMan] = cast.men;
      await enter(room, [woman, otherWoman, man, otherMan]);
      const matchOf = async (a, b) => {
        await together([await likeCall(0, room, a, b)]);
        return (await together([await likeCall(0, room, b, a)])).results[0].rows?.[0]?.match_id;
      };
      const match = await matchOf(woman, man), other = await matchOf(otherWoman, otherMan);
      assert.ok(match && other, 'fixture: two mutual matches');
      const [first, second, elsewhere] = [await session(1), await session(2), await session(3)];
      await as(first, 'authenticated', woman); await as(second, 'authenticated', man); await as(elsewhere, 'authenticated', otherWoman);
      const send = (client, id, sender) => outcome(client.query("insert into public.messages(match_id,sender_id,body) values($1,$2,'hello')", [id, sender]));
      // The first message is stopped at the last row it writes: its count is
      // already written, and nothing of it is committed.
      await holder.query('begin');
      await holder.query('select 1 from private.night_conversations where match_id=$1 for update', [match]);
      const sentFirst = send(first, match, woman);
      await blocked(first, 'the first message waits at its conversation row');
      const sentSecond = send(second, match, man);
      await blocked(second, 'the second message of the match waits for the first');
      // A message of another match of the same night is held by neither.
      const sentElsewhere = send(elsewhere, other, otherWoman);
      const otherMatch = await settledOrBlocked(elsewhere, sentElsewhere);
      await holder.query('commit');
      const results = [await sentFirst, await sentSecond, await sentElsewhere];
      await release(first); await release(second); await release(elsewhere);
      const event = id => one(`select message_count messages, participant_count senders, replied_at is not null replied, reciprocal_at is not null reciprocal
        from public.venue_conversation_events where match_id=$1`, [id]);
      figures.simultaneousFirstMessages = { errors: tally(results), otherMatch, stored: await count('public.messages where match_id=$1', [match]),
        event: await event(match), collected: await one('select started,replied from private.night_conversations where match_id=$1', [match]),
        otherEvent: await event(other) };
      assert.deepEqual(figures.simultaneousFirstMessages, { errors: {}, otherMatch: 'settled', stored: 2,
        event: { messages: 2, senders: 2, replied: true, reciprocal: true }, collected: { started: true, replied: true },
        otherEvent: { messages: 1, senders: 1, replied: false, reciprocal: false } });
    });

    await check('10 matches whose two guests all send a first message at once: every conversation counts both messages and its reply', async () => {
      const room = await liveNight();
      const women = cast.women.slice(0, 10), men = cast.men.slice(0, 10);
      await enter(room, [...women, ...men]);
      await together(await likeCalls(room, women.map((woman, i) => [woman, men[i]])));
      const back = await together(await likeCalls(room, men.map((man, i) => [man, women[i]])));
      const matches = back.results.map(result => result.rows?.[0]?.match_id);
      assert.ok(matches.every(Boolean), 'fixture: 10 mutual matches');
      const calls = [];
      for (const [i, match] of matches.entries()) for (const [offset, sender] of [women[i], men[i]].entries()) {
        const client = await session(2 * i + offset);
        await as(client, 'authenticated', sender);
        calls.push({ client, kind: 'message', run: () => client.query("insert into public.messages(match_id,sender_id,body) values($1,$2,'hello')", [match, sender]) });
      }
      const sent = await together(calls);
      const events = (await admin.query(`select message_count messages, participant_count senders, replied_at is not null replied
        from public.venue_conversation_events where match_id=any($1::uuid[])`, [matches])).rows;
      const complete = events.filter(event => event.messages === 2 && event.senders === 2 && event.replied).length;
      const collected = await count('private.night_conversations where venue_night_id=$1 and started and replied', [room.night]);
      await admin.query("select private.transition_venue_night($1,'ended','scheduled_end',null)", [room.night]);
      const report = await one('select conversations,replies from public.venue_night_reports where venue_night_id=$1', [room.night]);
      figures.simultaneousConversations = { messages: 20, sent: succeeded(sent.results), errors: tally(sent.results), ms: sent.ms,
        conversations: events.length, countedInFull: complete, collectedWithReply: collected, report };
      assert.deepEqual({ ...figures.simultaneousConversations, ms: 0 }, { messages: 20, sent: 20, errors: {}, ms: 0,
        conversations: 10, countedInFull: 10, collectedWithReply: 10, report: { conversations: 10, replies: 10 } });
    });

    // A guest may send several messages in one statement, to several matches: the
    // insert policy allows it. Two such statements that name the same matches in
    // opposite orders must not each hold one match and wait for the other.
    await check('two multi-row sends by one guest to the same two matches, in opposite orders, both land', async () => {
      const room = await liveNight();
      const [guest] = cast.women, [one, other, stranger] = cast.men, [outsider] = cast.women.slice(1);
      await enter(room, [guest, one, other, stranger, outsider]);
      const matchWith = async (a, b) => {
        await together([await likeCall(0, room, a, b)]);
        return (await together([await likeCall(0, room, b, a)])).results[0].rows?.[0]?.match_id;
      };
      const matches = [await matchWith(guest, one), await matchWith(guest, other)], foreign = await matchWith(outsider, stranger);
      assert.ok(matches.every(Boolean) && foreign, 'fixture: two matches of one guest, and a match she is not part of');
      const sendBoth = (client, [first, second]) => outcome(client.query(
        "insert into public.messages(match_id,sender_id,body) values($1,$3,'hello'),($2,$3,'hello')", [first, second, guest]));
      const [forward, backward] = [await session(1), await session(2)];
      await as(forward, 'authenticated', guest); await as(backward, 'authenticated', guest);
      // The first statement is stopped while it writes about its first match, the
      // second then reaches its own first match: each is where a cycle would close.
      await holder.query('begin');
      await holder.query('select 1 from private.night_conversations where match_id=$1 for update', [matches[0]]);
      const sentForward = sendBoth(forward, matches);
      await blocked(forward, 'the first statement waits at the conversation row of its first match');
      const sentBackward = sendBoth(backward, [matches[1], matches[0]]);
      await blocked(backward, 'the second statement waits for the first');
      await holder.query('commit');
      const results = [await sentForward, await sentBackward];
      await release(forward); await release(backward);
      const events = async () => (await admin.query(`select message_count messages, participant_count senders, replied_at is not null replied
        from public.venue_conversation_events where match_id=any($1::uuid[]) order by match_id`, [matches])).rows;
      const stored = () => count('public.messages where match_id=any($1::uuid[])', [matches]);
      const held = { errors: tally(results), stored: await stored(), events: await events(),
        collected: await count('private.night_conversations where match_id=any($1::uuid[]) and started and not replied', [matches]) };
      // The same two statements, five times each, with nothing holding them.
      const calls = [];
      for (let i = 0; i < 10; i++) {
        const client = await session(i);
        await as(client, 'authenticated', guest);
        const order = i % 2 ? [matches[1], matches[0]] : matches;
        calls.push({ client, kind: 'message', run: () => client.query("insert into public.messages(match_id,sender_id,body) values($1,$3,'hello'),($2,$3,'hello')", [...order, guest]) });
      }
      const burst = await together(calls);
      // Discretion and access are where they were: a statement that also names a
      // match the guest is not part of is refused whole.
      await as(forward, 'authenticated', guest);
      const intruding = await sendBoth(forward, [matches[0], foreign]);
      await release(forward);
      figures.multiRowSends = { held, burst: { statements: 10, sent: succeeded(burst.results), errors: tally(burst.results), ms: burst.ms, stored: await stored(), events: await events() },
        foreignMatch: { code: intruding.code ?? null, stored: await count('public.messages where match_id=$1', [foreign]) } };
      const twoEach = n => [{ messages: n, senders: 1, replied: false }, { messages: n, senders: 1, replied: false }];
      assert.deepEqual({ ...figures.multiRowSends, burst: { ...figures.multiRowSends.burst, ms: 0 } }, {
        held: { errors: {}, stored: 4, events: twoEach(2), collected: 2 },
        burst: { statements: 10, sent: 10, errors: {}, ms: 0, stored: 24, events: twoEach(12) },
        foreignMatch: { code: '42501', stored: 0 } });
    });

    // A message is judged on the time it is once it has stopped waiting, as on the
    // exclusive night row before: waiting for the other guest's message is a wait too.
    await check('a message that waited for the other guest\'s message past the end of the night is refused and changes nothing', async () => {
      figures.messageAfterWaiting = {};
      const problems = [];
      for (const pastTheEnd of [false, true]) {
        const label = `released ${pastTheEnd ? 'after' : 'before'} the end`;
        const room = await liveNight();
        const [woman] = cast.women, [man] = cast.men;
        await enter(room, [woman, man]);
        await together([await likeCall(0, room, woman, man)]);
        const match = (await together([await likeCall(0, room, man, woman)])).results[0].rows?.[0]?.match_id;
        assert.ok(match, 'fixture: a mutual match');
        const [first, second] = [await session(1), await session(2)];
        await as(first, 'authenticated', woman); await as(second, 'authenticated', man);
        if (pastTheEnd) await admin.query("update public.venue_nights set closes_at=clock_timestamp()+interval '2500 milliseconds' where id=$1", [room.night]);
        // The first message is written and not committed: it holds what the second needs.
        await first.query('begin');
        await first.query("insert into public.messages(match_id,sender_id,body) values($1,$2,'hello')", [match, woman]);
        const pending = outcome(second.query("insert into public.messages(match_id,sender_id,body) values($1,$2,'hello back')", [match, man]));
        await blocked(second, 'the second message waits for the first');
        const waiting = (await observer.query('select cardinality(pg_blocking_pids($1))>0 blocked, clock_timestamp()<closes_at open from public.venue_nights where id=$2',
          [second.processID, room.night])).rows[0];
        if (pastTheEnd) await waitFor(async () => (await observer.query('select clock_timestamp()>=closes_at ended from public.venue_nights where id=$1', [room.night])).rows[0].ended, 'the end of the night, on the database clock');
        await first.query('commit');
        const result = await pending;
        await release(first); await release(second);
        const event = await one(`select message_count messages, participant_count senders, replied_at is not null replied
          from public.venue_conversation_events where match_id=$1`, [match]);
        const collected = await one('select started,replied from private.night_conversations where match_id=$1', [match]);
        const stored = await count('public.messages where match_id=$1', [match]);
        if (pastTheEnd) await admin.query('select public.run_venue_night_lifecycle()');
        else await admin.query("select private.transition_venue_night($1,'ended','scheduled_end',null)", [room.night]);
        const report = await one('select conversations,replies from public.venue_night_reports where venue_night_id=$1', [room.night]);
        const seen = { waitedWhileOpen: waiting.blocked && waiting.open, secondCode: result.code ?? null, stored, event, collected, report };
        figures.messageAfterWaiting[label] = seen;
        const expected = pastTheEnd
          ? { waitedWhileOpen: true, secondCode: '42501', stored: 1, event: { messages: 1, senders: 1, replied: false }, collected: { started: true, replied: false }, report: { conversations: 1, replies: 0 } }
          : { waitedWhileOpen: true, secondCode: null, stored: 2, event: { messages: 2, senders: 2, replied: true }, collected: { started: true, replied: true }, report: { conversations: 1, replies: 1 } };
        try { assert.deepEqual(seen, expected); } catch { problems.push(`${label}: got ${JSON.stringify(seen)}, expected ${JSON.stringify(expected)}`); }
      }
      assert.deepEqual(problems, []);
    });

    // --- deterministic lock order -----------------------------------------
    await check('two unrelated likes need no exclusive lock on the night row', async () => {
      const room = await liveNight();
      const women = cast.women.slice(0, 2), men = cast.men.slice(0, 2);
      await enter(room, [...women, ...men]);
      const calls = [await likeCall(0, room, women[0], men[0]), await likeCall(1, room, women[1], men[1])];
      // What every other interaction of the night holds while it is in flight.
      await holder.query('begin');
      await holder.query('select 1 from public.venue_nights where id=$1 for share', [room.night]);
      const pending = calls.map(call => outcome(call.run()));
      const states = await Promise.all(calls.map((call, index) => settledOrBlocked(call.client, pending[index])));
      await holder.query('commit');
      const results = await Promise.all(pending);
      await Promise.all(calls.map(call => release(call.client)));
      figures.sharedNightRow = { waitedForTheNightRow: states.filter(state => state === 'blocked').length, errors: tally(results) };
      assert.deepEqual(figures.sharedNightRow, { waitedForTheNightRow: 0, errors: {} }, 'both likes finish while another interaction shares the night row');
      assert.equal((await nightTotals(room.night)).likes, 2);
    });

    await check('an arrival that meets a like in flight waits for it and both succeed', async () => {
      const room = await liveNight();
      const [woman, newcomer] = cast.women, [man] = cast.men;
      await enter(room, [woman, man]);
      const like = await likeCall(0, room, woman, man), arrival = await arrivalCall(1, room, newcomer);
      // Stop the like where every like stops for an instant: at its pair lock,
      // already holding its share of the eligibility barrier.
      await holder.query('begin');
      await holder.query('select pg_advisory_xact_lock(233,hashtext(least($1::uuid,$2::uuid)::text||greatest($1::uuid,$2::uuid)::text||$3::uuid::text))', [woman, man, room.night]);
      const pendingLike = outcome(like.run());
      await blocked(like.client, 'the like waits at its pair lock');
      const pendingArrival = outcome(arrival.run());
      await blocked(arrival.client, 'the arrival waits for the like');
      const free = await nightRowIsFree(room.night);
      await holder.query('commit');
      const results = [await pendingLike, await pendingArrival];
      await release(like.client); await release(arrival.client);
      figures.arrivalMeetsLike = { arrivalHeldTheNightRowWhileWaiting: !free, errors: tally(results) };
      assert.deepEqual(figures.arrivalMeetsLike, { arrivalHeldTheNightRowWhileWaiting: false, errors: {} });
      assert.equal(results[0].rows[0].accepted, true);
      assert.deepEqual(await nightTotals(room.night).then(totals => [totals.likes, totals.present]), [1, 3]);
    });

    // An arrival is judged on the time it is once it holds its locks, not on the
    // time its transaction started: now() does not move while a call waits, and a
    // condition of the night query is read before the wait on the row.
    await check('an arrival that waited past the end of the night is refused and writes nothing, whichever lock it waited for', async () => {
      const locks = {
        'the eligibility barrier': () => holder.query('select pg_catalog.pg_advisory_xact_lock(231,0)'),
        'the night row': night => holder.query('select 1 from public.venue_nights where id=$1 for share', [night]),
      };
      const written = () => one(`select (select count(*)::int from public.presence) presences,
        (select count(*)::int from private.night_people) people,(select count(*)::int from private.night_intervals) intervals`);
      figures.arrivalAfterWaiting = {};
      // Every combination runs, so one run shows each lock that lets a late arrival in.
      const problems = [];
      for (const [lock, take] of Object.entries(locks)) for (const pastTheEnd of [false, true]) {
        const label = `${lock}, released ${pastTheEnd ? 'after' : 'before'} the end`;
        const room = await liveNight();
        const inside = cast.women.slice(0, 3), newcomer = cast.women[3];
        await enter(room, inside);
        const before = await written();
        if (pastTheEnd) await admin.query("update public.venue_nights set closes_at=clock_timestamp()+interval '2500 milliseconds' where id=$1", [room.night]);
        const arrival = await arrivalCall(0, room, newcomer);
        await holder.query('begin');
        await take(room.night);
        const pending = outcome(arrival.run());
        await blocked(arrival.client, `the arrival waits for ${lock}`);
        // One reading of the database: still waiting, and the night not over yet.
        const waiting = (await observer.query('select cardinality(pg_blocking_pids($1))>0 blocked, clock_timestamp()<closes_at open from public.venue_nights where id=$2',
          [arrival.client.processID, room.night])).rows[0];
        if (pastTheEnd) await waitFor(async () => (await observer.query('select clock_timestamp()>=closes_at ended from public.venue_nights where id=$1', [room.night])).rows[0].ended, 'the end of the night, on the database clock');
        await holder.query('commit');
        const result = await pending;
        await release(arrival.client);
        const after = await written();
        // The night then ends: on schedule when its time has passed, by hand otherwise.
        if (pastTheEnd) await admin.query('select public.run_venue_night_lifecycle()');
        else await admin.query("select private.transition_venue_night($1,'ended','scheduled_end',null)", [room.night]);
        const report = await one('select participants from public.venue_night_reports where venue_night_id=$1', [room.night]);
        const guests = await count('(select distinct profile_id from public.presence where venue_night_id=$1) guests', [room.night]);
        const seen = { waitedWhileOpen: waiting.blocked && waiting.open, entered: Boolean(result.rows), error: result.message ?? null,
          presencesWritten: after.presences - before.presences, collectionRowsWritten: after.people - before.people + after.intervals - before.intervals,
          guestsWithAPresence: guests, guestsInTheReport: report?.participants ?? null };
        figures.arrivalAfterWaiting[label] = seen;
        const expected = pastTheEnd
          ? { waitedWhileOpen: true, entered: false, error: 'venue not open', presencesWritten: 0, collectionRowsWritten: 0, guestsWithAPresence: 3, guestsInTheReport: 3 }
          : { waitedWhileOpen: true, entered: true, error: null, presencesWritten: 1, collectionRowsWritten: 2, guestsWithAPresence: 4, guestsInTheReport: 4 };
        try { assert.deepEqual(seen, expected); } catch { problems.push(`${label}: got ${JSON.stringify(seen)}, expected ${JSON.stringify(expected)}`); }
      }
      assert.deepEqual(problems, []);
    });

    // Coming from another venue, an arrival closes its presence there, which
    // waits for that venue's night row: one more wait, after the test under the locks.
    await check('a guest who changes venue and waited at the venue she leaves past the end of the new night stays where she was', async () => {
      figures.venueChangeAfterWaiting = {};
      const problems = [];
      for (const pastTheEnd of [false, true]) {
        const label = `released ${pastTheEnd ? 'after' : 'before'} the end`;
        // Both venues stay for the readings below; their nights end at the end.
        const left = await liveNight();
        previousVenue = null;
        const joined = await liveNight();
        previousVenue = null;
        const [mover, ...inside] = cast.women.slice(0, 3);
        await enter(left, [mover]);
        await enter(joined, inside);
        const presences = () => one(`select (select count(*)::int from public.presence where profile_id=$1 and venue_night_id=$2 and left_at is null) "stillInTheVenueSheLeaves",
          (select count(*)::int from public.presence where profile_id=$1 and venue_night_id=$3) "presencesInTheNewVenue"`, [mover, left.night, joined.night]);
        if (pastTheEnd) await admin.query("update public.venue_nights set closes_at=clock_timestamp()+interval '2500 milliseconds' where id=$1", [joined.night]);
        const arrival = await arrivalCall(0, joined, mover);
        // A founder reads the report of the venue she leaves: its night row is held.
        await as(holder, 'authenticated', founder);
        await holder.query('begin');
        await holder.query('select participants from public.admin_venue_night_report($1)', [left.night]);
        const pending = outcome(arrival.run());
        const state = await settledOrBlocked(arrival.client, pending);
        const open = (await observer.query('select clock_timestamp()<closes_at open from public.venue_nights where id=$1', [joined.night])).rows[0].open;
        if (pastTheEnd) await waitFor(async () => (await observer.query('select clock_timestamp()>=closes_at ended from public.venue_nights where id=$1', [joined.night])).rows[0].ended, 'the end of the new night, on the database clock');
        await holder.query('commit');
        await release(holder);
        const result = await pending;
        await release(arrival.client);
        const after = await presences();
        if (pastTheEnd) await admin.query('select public.run_venue_night_lifecycle()');
        else await admin.query("select private.transition_venue_night($1,'ended','scheduled_end',null)", [joined.night]);
        const report = await one('select participants from public.venue_night_reports where venue_night_id=$1', [joined.night]);
        const guests = await count('(select distinct profile_id from public.presence where venue_night_id=$1) guests', [joined.night]);
        await admin.query("select private.transition_venue_night($1,'ended','scheduled_end',null)", [left.night]);
        const seen = { waitedWhileOpen: state === 'blocked' && open, entered: Boolean(result.rows), error: result.message ?? null, ...after, guestsWithAPresence: guests, guestsInTheReport: report?.participants ?? null };
        figures.venueChangeAfterWaiting[label] = seen;
        const expected = pastTheEnd
          ? { waitedWhileOpen: true, entered: false, error: 'venue not open', stillInTheVenueSheLeaves: 1, presencesInTheNewVenue: 0, guestsWithAPresence: 2, guestsInTheReport: 2 }
          : { waitedWhileOpen: true, entered: true, error: null, stillInTheVenueSheLeaves: 0, presencesInTheNewVenue: 1, guestsWithAPresence: 3, guestsInTheReport: 3 };
        try { assert.deepEqual(seen, expected); } catch { problems.push(`${label}: got ${JSON.stringify(seen)}, expected ${JSON.stringify(expected)}`); }
      }
      assert.deepEqual(problems, []);
    });

    // An arrival holds the barrier, exclusively, while it waits for its night row.
    // One that cannot succeed must be refused before it queues there: a founder
    // reading a report holds that row, and likes in every venue need the barrier.
    await check('an arrival that cannot succeed is refused without queueing, so a night row held in its venue stops no like elsewhere', async () => {
      // Both rooms stay: a removal outlives its night. Their nights end below.
      const busy = await liveNight();
      previousVenue = null;
      const quiet = await liveNight();
      previousVenue = null;
      const [newcomer, ...women] = cast.women.slice(0, 4), men = cast.men.slice(0, 3);
      // Neither of these two may enter: no profile, and removed for the night.
      const withoutProfile = crypto.randomUUID(), [removed] = await people(1);
      await admin.query('insert into auth.users(id) values($1)', [withoutProfile]);
      await enter(busy, [removed]);
      await enter(quiet, [...women, ...men]);
      await as(reader, 'authenticated', founder);
      try { await reader.query("select public.eject_from_venue($1,$2,'other',null)", [removed, busy.venue]); } finally { await release(reader); }
      const refusals = { 'no profile': [withoutProfile, 'complete adult-confirmed profile required'], 'removed for the night': [removed, 'ejected from venue'] };
      figures.arrivalThatCannotSucceed = {};
      const problems = [];
      for (const [index, [who, [guest, message]]] of Object.entries(refusals).entries()) {
        // Prepared first: reading a like token asks for the barrier too.
        const like = await likeCall(1, quiet, women[index], men[index]);
        const arrival = await arrivalCall(0, busy, guest);
        // The founder reads the provisional report: the night row is held until the read commits.
        await as(holder, 'authenticated', founder);
        await holder.query('begin');
        await holder.query('select participants from public.admin_venue_night_report($1)', [busy.night]);
        const arriving = outcome(arrival.run());
        const arrivalState = await settledOrBlocked(arrival.client, arriving);
        const liking = outcome(like.run());
        const likeState = await settledOrBlocked(like.client, liking);
        await holder.query('commit');
        await release(holder);
        const [arrived, liked] = [await arriving, await liking];
        await release(arrival.client); await release(like.client);
        const seen = { arrival: arrivalState, refusal: arrived.message ?? null, likeInAnotherVenue: likeState, likeAccepted: liked.rows?.[0]?.accepted ?? liked.message };
        figures.arrivalThatCannotSucceed[who] = seen;
        const expected = { arrival: 'settled', refusal: message, likeInAnotherVenue: 'settled', likeAccepted: true };
        try { assert.deepEqual(seen, expected); } catch { problems.push(`${who}: got ${JSON.stringify(seen)}, expected ${JSON.stringify(expected)}`); }
      }
      // Measured, not required: an arrival that can succeed still waits for the
      // row with the barrier in hand, and a like elsewhere waits behind it. On
      // e601691 that like did not wait: a regression left open for the founder
      // (docs/decisions/2026-12-18-night-lock-order.md), not an accepted limit.
      const like = await likeCall(1, quiet, women[2], men[2]);
      const arrival = await arrivalCall(0, busy, newcomer);
      await as(holder, 'authenticated', founder);
      await holder.query('begin');
      await holder.query('select participants from public.admin_venue_night_report($1)', [busy.night]);
      const arriving = outcome(arrival.run());
      await blocked(arrival.client, 'the arrival that can succeed waits for the night row');
      const liking = outcome(like.run());
      const likeState = await settledOrBlocked(like.client, liking);
      await holder.query('commit');
      await release(holder);
      const [arrived, liked] = [await arriving, await liking];
      await release(arrival.client); await release(like.client);
      figures.arrivalThatCanSucceed = { likeInAnotherVenueWhileItWaits: likeState, entered: Boolean(arrived.rows), likeAccepted: liked.rows?.[0]?.accepted ?? liked.message };
      for (const room of [busy, quiet]) await admin.query("select private.transition_venue_night($1,'ended','scheduled_end',null)", [room.night]);
      assert.deepEqual(problems, []);
      assert.deepEqual({ entered: figures.arrivalThatCanSucceed.entered, likeAccepted: figures.arrivalThatCanSucceed.likeAccepted }, { entered: true, likeAccepted: true });
    });

    // Whatever can wait for the eligibility barrier must reach it before it locks
    // the night row: a call found waiting behind the barrier owns nothing on that row.
    await check('no entry point waits for the eligibility barrier while it holds the night row', async () => {
      const room = await liveNight();
      // This venue stays: its report keeps a moderation case that a plain venue
      // deletion cannot remove. The last probe ends the night, which frees the cast.
      previousVenue = null;
      const [woman, returning, leaving, hiding, newcomer] = cast.women, [man] = cast.men;
      // A report and a removal outlive the night: not the shared cast.
      const [reporter] = await people(1), [removed] = await people(1, { gender: 'man', interested: ['woman'] });
      await enter(room, [woman, man, returning, leaving, hiding, reporter, removed]);
      const finishing = await scanner(room.venue);
      const scanning = crypto.randomUUID();
      await admin.query('insert into auth.users(id) values($1)', [scanning]);
      const token = await tokenFor(room.venue, woman, man);
      const probes = [
        ['check_in, first arrival', 'authenticated', newcomer, 'select public.check_in($1)', [room.venue]],
        ['check_in, guest already in the room', 'authenticated', returning, 'select public.check_in($1)', [room.venue]],
        ['write_like', 'authenticated', woman, "select public.write_like($1,$2,'like',$3,$4)", [room.night, man, crypto.randomUUID(), token]],
        ['room_candidates', 'authenticated', woman, 'select public.room_candidates($1)', [room.venue]],
        ['submit_profile_photo, a profile finished during the night', 'service_role', null, 'select public.submit_profile_photo($1,$2,0,$3::jsonb)', [finishing.id, finishing.path, newProfile]],
        ['leaving the room', 'authenticated', leaving, 'update public.presence set left_at=now() where profile_id=$1 and venue_night_id=$2', [leaving, room.night]],
        ['hiding a profile', 'authenticated', hiding, 'update public.presence set is_visible=false where profile_id=$1 and venue_night_id=$2', [hiding, room.night]],
        ['submit_report', 'authenticated', reporter, "select public.submit_report($1,$2,'harassment',null)", [removed, room.night]],
        ['record_venue_scan', 'authenticated', scanning, 'select public.record_venue_scan($1)', [room.venue]],
        ['record_room_arrival', 'authenticated', woman, 'select public.record_room_arrival($1,3)', [room.night]],
        ['eject_from_venue', 'authenticated', founder, "select public.eject_from_venue($1,$2,'harassment',null)", [removed, room.venue]],
        ['run_venue_night_lifecycle', 'service_role', null, 'select public.run_venue_night_lifecycle()', []],
        ['end_venue_night_now', 'authenticated', founder, 'select public.end_venue_night_now($1)', [room.night]],
      ];
      const wrong = [], broken = [], waited = [];
      const client = await session(0);
      for (const [name, role, user, sql, args] of probes) {
        await holder.query('begin');
        await holder.query('select pg_catalog.pg_advisory_xact_lock(231,0)');
        await as(client, role, user);
        const pending = outcome(client.query(sql, args));
        const state = await settledOrBlocked(client, pending);
        if (state === 'blocked') { waited.push(name); if (!(await nightRowIsFree(room.night))) wrong.push(name); }
        await holder.query('commit');
        const result = await pending;
        await release(client);
        if (result.code) broken.push(`${name}: ${result.code} ${result.message}`);
      }
      figures.barrierFirst = { probed: probes.length, waitedForTheBarrier: waited.length, heldTheNightRowWhileWaiting: wrong };
      assert.deepEqual(broken, [], 'every probed call succeeds once the barrier is released');
      assert.ok(waited.includes('check_in, first arrival') && waited.includes('write_like'), 'the probe sees calls wait for the barrier');
      assert.deepEqual(wrong, [], 'these calls locked the night row before asking for the eligibility barrier');
    });

    await check('three likes in a ring cannot deadlock on the statistics rows they share', async () => {
      const room = await liveNight();
      const ring = await people(3, { gender: 'nonbinary', interested: ['nonbinary'] });
      await enter(room, ring);
      // Test-only pause: a like stops right after it locked the first statistics
      // row it writes, so the three likes hold one row each before asking for a second.
      await admin.query(`create function public.test_pause_like_statistics() returns trigger language plpgsql as $$
        begin
          if new.likes_sent is distinct from old.likes_sent or new.likes_received is distinct from old.likes_received then
            perform pg_catalog.pg_advisory_xact_lock_shared(674,1);
          end if;
          return new;
        end $$;
        create trigger test_pause_like_statistics before update on private.night_people for each row execute function public.test_pause_like_statistics();`);
      try {
        const calls = await likeCalls(room, ring.map((guest, i) => [guest, ring[(i + 1) % 3]]));
        await holder.query('begin');
        await holder.query('select pg_catalog.pg_advisory_xact_lock(674,1)');
        const pending = calls.map(call => outcome(call.run()));
        for (const call of calls) await blocked(call.client, 'the like holds its first statistics row');
        await holder.query('commit');
        const results = await Promise.all(pending);
        await Promise.all(calls.map(call => release(call.client)));
        figures.likeRing = { accepted: accepted(results), errors: tally(results) };
        assert.deepEqual(figures.likeRing, { accepted: 3, errors: {} });
        assert.deepEqual((await admin.query('select likes_sent,likes_received from private.night_people where venue_night_id=$1', [room.night])).rows,
          Array(3).fill({ likes_sent: 1, likes_received: 1 }), 'each guest sent one like and received one');
      } finally {
        await holder.query('rollback');
        await admin.query('drop trigger test_pause_like_statistics on private.night_people; drop function public.test_pause_like_statistics()');
      }
    });

    // --- what the fix must leave as it was --------------------------------
    await check('a hidden guest who comes back stays hidden, and a guest without matching consent enters without becoming a candidate', async () => {
      const room = await liveNight();
      const women = cast.women.slice(0, 4), men = cast.men.slice(0, 4), hidden = cast.women[4];
      const [silent] = await people(1, { consent: false });
      await enter(room, [...women, ...men, hidden]);
      await admin.query('update public.presence set is_visible=false where profile_id=$1 and venue_night_id=$2', [hidden, room.night]);
      await admin.query('update public.presence set left_at=now() where profile_id=$1 and venue_night_id=$2', [hidden, room.night]);
      const calls = [await arrivalCall(4, room, hidden), await arrivalCall(5, room, silent), ...await likeCalls(room, women.map((woman, i) => [woman, men[i]]))];
      const { results } = await together(calls);
      assert.deepEqual(tally(results), {}, 'nothing is aborted');
      assert.equal(results[0].rows[0].is_visible, false, 'the returning guest is still hidden');
      assert.equal(results[1].rows[0].is_visible, true, 'a first entry is visible');
      assert.equal(accepted(of(results, 'like')), 4);
      const shown = await candidatesOf(room.venue, men[0]);
      assert.ok(!shown.includes(hidden), 'a hidden guest is not shown');
      assert.ok(!shown.includes(silent), 'a guest without matching consent is not shown');
      assert.deepEqual(await candidatesOf(room.venue, silent), [], 'and is shown nobody');
      assert.equal((await one('select gender from private.night_people where venue_night_id=$1 and person_id=$2', [room.night, silent])).gender, null, 'no gender is copied without consent');
    });

    await check('a like sent while its target withdraws matching consent is refused', async () => {
      const room = await liveNight();
      const [woman] = cast.women, [man] = await people(1, { gender: 'man', interested: ['woman'] });
      await enter(room, [woman, man]);
      const like = await likeCall(0, room, woman, man);
      const withdrawing = await session(1);
      await as(withdrawing, 'authenticated', man);
      const { revision } = (await withdrawing.query('select revision from public.get_my_matching_consent()')).rows[0];
      await withdrawing.query('begin');
      await withdrawing.query('select public.withdraw_my_matching_consent($1)', [revision]);
      const pending = outcome(like.run());
      await blocked(like.client, 'the like waits for the withdrawal');
      await withdrawing.query('commit');
      const result = await pending;
      await release(like.client); await release(withdrawing);
      assert.equal(result.rows?.[0]?.accepted, false, `refused, not aborted: ${result.message}`);
      assert.equal((await nightTotals(room.night)).likes, 0);
    });
  } finally {
    // Roll back holders first to release any pending waiter after a failed assertion.
    await Promise.allSettled(clients.map(client => client.query('rollback')));
    await Promise.allSettled(clients.map(client => client.end()));
  }
  return { cases, failed, figures };
}

// Replays every migration in a scratch database of the given server (the result
// of localTestServer()), runs the cases and removes the database.
export async function testLockOrderConcurrency(server) {
  const database = await createReplayedDatabase(server);
  try {
    const { cases, failed, figures } = await runLockOrderScenarios(database);
    console.log(`Lock order figures (local PostgreSQL 17, every migration replayed; not a capacity claim): ${JSON.stringify(figures)}`);
    assert.deepEqual(failed, [], `${failed.length} lock order concurrency case(s) failed`);
    console.log(`${cases} lock order PostgreSQL concurrency cases passed.`);
  } finally {
    await database.drop();
  }
}
