// 20261210000001_first_night_closes_at_midnight.sql against other sessions, on a
// real PostgreSQL 17 server (imported by test-like-concurrency). The migration
// runs as the ledger runs it (one transaction, lock_timeout 10 s) while another
// session writes the table or moves a night, as the minute job does in
// production. Whatever the other session does, the migration never raises, the
// booking schedule guard is on afterwards, and the night ends either at the new
// time or, when the lock was not granted, at the previous one.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture } from './launch-test-database.mjs';

const source = readFileSync('supabase/migrations/20261210000001_first_night_closes_at_midnight.sql', 'utf8');
const REAL = ['b42a5746-aae3-4526-8d89-28ebe4379212', '2026-12-10T22:00:00Z', '2026-12-10T23:00:00Z'];
function migrationFor(values) {
  let sql = source;
  REAL.forEach((from, index) => {
    assert.equal(sql.split(from).length - 1, 1, `${from} appears exactly once in the migration`);
    sql = sql.replace(from, values[index]);
  });
  return sql;
}

export async function testFirstNightEndConcurrency(observer, one, two, blocked) {
  const UTC = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
  // A booked night that has not opened, and the literals the migration needs for it.
  async function bookedNight() {
    const { night } = await fixture(observer);
    const { previous, next } = (await observer.query(`select to_char(closes_at at time zone 'UTC',${UTC}) previous,
      to_char((closes_at+interval '1 hour') at time zone 'UTC',${UTC}) next from venue_nights where id=$1`, [night])).rows[0];
    return { night, previous, next };
  }
  // As scripts/migration-ledger.mjs applies a file. Returns what the file reported.
  async function migrate(client, { night, previous, next }, lockTimeout = '10s') {
    const messages = [];
    const listen = notice => messages.push(notice.message);
    client.on('notice', listen);
    try {
      await client.query('begin');
      await client.query(`set local lock_timeout = '${lockTimeout}'`);
      await client.query(migrationFor([night, previous, next]));
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally {
      client.off('notice', listen);
    }
    return messages.join('\n');
  }
  const end = async night => (await observer.query(`select to_char(closes_at at time zone 'UTC',${UTC}) value from venue_nights where id=$1`, [night])).rows[0].value;
  const status = async night => (await observer.query('select status from venue_nights where id=$1', [night])).rows[0].status;
  async function guardIsOn(night) {
    assert.equal((await observer.query("select tgenabled from pg_trigger where tgrelid='public.venue_nights'::regclass and tgname='launch_night_guard'")).rows[0].tgenabled, 'O');
    await assert.rejects(observer.query("update venue_nights set closes_at=closes_at+interval '1 minute' where id=$1", [night]), /booking schedule is frozen/);
  }
  const open = (client, night) => client.query("select private.transition_venue_night($1,'opened','scheduled',null)", [night]);
  const outcome = promise => promise.then(value => ({ value }), error => ({ error }));
  let cases = 0;

  // An uncommitted write on another night holds the table: the migration waits, then applies.
  {
    const target = await bookedNight(), other = await bookedNight();
    await one.query('begin');
    await one.query('update venue_nights set launch_threshold=launch_threshold+1 where id=$1', [other.night]);
    const pending = migrate(two, target); await blocked(two);
    assert.equal(await end(target.night), target.previous, 'nothing visible while it waits');
    await one.query('commit');
    assert.match(await pending, /1 row changed/);
    assert.equal(await end(target.night), target.next);
    await guardIsOn(target.night); cases++;
  }
  // A night transition in flight, as the minute job runs it, holds the like barrier:
  // the migration waits for it, then applies; the transition is not disturbed.
  {
    const target = await bookedNight(), other = await bookedNight();
    await one.query('begin'); await open(one, other.night);
    const pending = migrate(two, target); await blocked(two);
    await one.query('commit');
    assert.match(await pending, /1 row changed/);
    assert.deepEqual([await end(target.night), await status(other.night)], [target.next, 'waiting']);
    await guardIsOn(target.night); cases++;
  }
  // The other way round: a transition that arrives while the migration is not
  // committed waits for it, then runs with the guard back on. The changed night
  // itself then opens normally.
  {
    const target = await bookedNight(), other = await bookedNight();
    await one.query('begin');
    await one.query("set local lock_timeout = '10s'");
    await one.query(migrationFor([target.night, target.previous, target.next]));
    const pending = open(two, other.night); await blocked(two);
    assert.equal(await end(target.night), target.previous, 'not visible before the commit');
    await one.query('commit'); await pending;
    assert.deepEqual([await end(target.night), await status(other.night)], [target.next, 'waiting']);
    await guardIsOn(target.night);
    await open(observer, target.night);
    assert.deepEqual([await end(target.night), await status(target.night)], [target.next, 'waiting'], 'the changed night opens');
    cases++;
  }
  // The lock is not granted in time: the migration gives up without failing its
  // transaction, the night keeps its previous end and the guard is on.
  {
    const target = await bookedNight(), other = await bookedNight();
    await one.query('begin');
    await one.query('update venue_nights set launch_threshold=launch_threshold+1 where id=$1', [other.night]);
    const report = await migrate(two, target, '1s');
    assert.match(report, /left as it was: .*lock timeout.*55P03/);
    assert.match(report, /0 row changed/);
    await one.query('commit');
    assert.equal(await end(target.night), target.previous);
    await guardIsOn(target.night); cases++;
  }
  // A real deadlock: the writer that holds the table then asks for the like
  // barrier the migration already holds. PostgreSQL aborts one of the two. If it
  // is the migration, the night is left as it was; if it is the writer, the
  // migration applies. Neither outcome fails the migration.
  {
    const target = await bookedNight(), other = await bookedNight();
    await one.query('begin');
    await one.query('update venue_nights set launch_threshold=launch_threshold+1 where id=$1', [other.night]);
    const pending = outcome(migrate(two, target)); await blocked(two);
    const writer = await outcome(one.query('select private.lock_like_eligibility()'));
    await one.query(writer.error ? 'rollback' : 'commit');
    const result = await pending;
    assert.ok(!result.error, 'the migration does not raise');
    if (writer.error) {
      assert.match(writer.error.message, /deadlock detected/);
      assert.match(result.value, /1 row changed/);
      assert.equal(await end(target.night), target.next);
    } else {
      assert.match(result.value, /left as it was: deadlock detected.*40P01/);
      assert.equal(await end(target.night), target.previous);
    }
    await guardIsOn(target.night); cases++;
    console.log(`First night end deadlock: PostgreSQL aborted the ${writer.error ? 'other writer, the migration applied' : 'migration, the night was left as it was'}.`);
  }
  console.log(`${cases} first night end migration PostgreSQL concurrency cases passed.`);
}
