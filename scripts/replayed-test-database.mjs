// A scratch database holding every migration, replayed in filename order on a
// disposable local PostgreSQL 17 server. Concurrency tests that must run the
// functions and triggers exactly as production has them use it instead of the
// hand-assembled like schema. The Supabase platform objects are the stand-in of
// scripts/test-migration-replay.mjs; hosted Auth, Realtime and pg_cron are not here.
//
// These tests create roles and databases and write as a superuser, so where they
// connect is decided here, before any client exists:
//   - localTestServer() reads the URL offline and returns explicit connection
//     fields. No client is ever given the URL itself: the driver lets a URL
//     parameter (`?host=`, `?port=`...) replace what the address says. Only the
//     very objects it returned are accepted afterwards: the driver also reads
//     options an object inherits, so matching fields prove nothing.
//   - assertDisposableServer() refuses a server that holds a database nobody
//     expects, which a throwaway server never does.
//   - the scratch database is reached only through the handle this module
//     returns; there is no way to point the cases at another database.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
export const migrationFiles = () => readdirSync(new URL('../supabase/migrations', import.meta.url)).filter(file => file.endsWith('.sql')).sort();

const LOOPBACK = { localhost: 'localhost', '127.0.0.1': '127.0.0.1', '[::1]': '::1' };
const SCRATCH = /^replay_[0-9a-f]{32}$/;
const refuse = reason => { throw new Error(`Refusing this test database URL: ${reason}. Expected postgres://user:password@127.0.0.1:port/database, on a disposable local server.`); };

// The objects localTestServer() returned in this process.
const guarded = new WeakSet();

// Offline: no connection, no lookup. Returns the only fields a client is built from.
export function localTestServer(value) {
  if (typeof value !== 'string' || value === '') refuse('it is not a string');
  // Before any parsing: nothing that could carry a connection parameter.
  if (/[?#\\\s]/.test(value)) refuse('it carries a parameter, a fragment, a backslash or a space');
  let url;
  try { url = new URL(value); } catch { refuse('it is not a URL'); }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') refuse('its protocol is not postgres');
  if (!Object.hasOwn(LOOPBACK, url.hostname)) refuse('its host is not the loopback address');
  if (!/^[1-9][0-9]{0,4}$/.test(url.port) || Number(url.port) > 65535) refuse('it names no port');
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(url.username)) refuse('it names no plain user');
  if (!/^\/[a-z_][a-z0-9_]{0,62}$/.test(url.pathname)) refuse('it names no plain database');
  let password;
  try { password = decodeURIComponent(url.password); } catch { refuse('its password is not readable'); }
  // No prototype to inherit an option from, and nothing can be added later.
  const server = Object.freeze(Object.assign(Object.create(null),
    { host: LOOPBACK[url.hostname], port: Number(url.port), user: url.username, password, database: url.pathname.slice(1), ssl: false }));
  guarded.add(server);
  return server;
}

// A disposable server holds its maintenance database, the one the URL names and
// scratch databases an interrupted run left behind. Anything else is somebody's.
export async function assertDisposableServer(client, server) {
  const { rows } = await client.query('select datname from pg_database where not datistemplate order by datname');
  const unexpected = rows.map(row => row.datname).filter(name => name !== 'postgres' && name !== server.database && !SCRATCH.test(name));
  assert.deepEqual(unexpected, [], `Only a disposable local PostgreSQL server is allowed: this one also holds ${unexpected.join(', ')}`);
}

// Scratch databases this module created in this process, and where they are.
const created = new WeakMap();

// A client on a scratch database. Accepts nothing but a handle returned by
// createReplayedDatabase: no URL, no connection fields, no look-alike object.
export function replayedClient(database) {
  const target = created.get(database);
  if (!target) throw new Error('Only a scratch database created by createReplayedDatabase can be used');
  return new pg.Client(target);
}

// `server` comes from localTestServer(); only its address and credentials are
// reused. `upTo` stops the replay after that file (inclusive), to rebuild the
// schema as it was before a later migration.
export async function createReplayedDatabase(server, { upTo = null } = {}) {
  // Identity, not shape: an object with the same fields may inherit others.
  assert.ok(server !== null && typeof server === 'object' && guarded.has(server), 'createReplayedDatabase takes the result of localTestServer()');
  const name = `replay_${crypto.randomUUID().replaceAll('-', '')}`;
  const target = Object.freeze(Object.assign(Object.create(null), server, { database: name }));
  const admin = new pg.Client(server);
  await admin.connect();
  let db;
  // Removes the scratch database, whatever is still connected to it.
  const drop = async () => {
    if (db) await db.end().catch(() => {});
    const cleaner = new pg.Client(server);
    await cleaner.connect();
    try { await cleaner.query(`drop database if exists ${name} with (force)`); }
    finally { await cleaner.end(); }
  };
  let createdDatabase = false;
  try {
    assert.equal(Math.floor(Number((await admin.query('show server_version_num')).rows[0].server_version_num) / 10000), 17);
    await assertDisposableServer(admin, server);
    await admin.query(`create database ${name}`);
    createdDatabase = true;
    db = new pg.Client(target);
    await db.connect();
    // Roles belong to the server, not to one database: keep the ones already there.
    const roles = new Set((await db.query('select rolname from pg_roles')).rows.map(row => row.rolname));
    const platform = read('tests/helpers/supabase-platform.sql')
      .replace(/^create role (\w+)[^;]*;\n/gm, (statement, role) => (roles.has(role) ? '' : statement))
      .replace('alter database postgres set', `alter database ${name} set`);
    await db.query(platform);
    const files = migrationFiles();
    assert.ok(!upTo || files.includes(upTo), `unknown migration ${upTo}`);
    for (const file of files) {
      // pg_cron and pg_net cannot load here; the stand-in provides what they expose.
      const sql = read(`supabase/migrations/${file}`).replace(/create extension if not exists (pg_cron|pg_net)[^;]*;/gi, '');
      try { await db.query(sql); }
      catch (error) { throw new Error(`${file} does not replay on PostgreSQL 17: ${error.message}`, { cause: error }); }
      if (file === upTo) break;
    }
    await db.end();
    db = null;
  } catch (error) {
    await admin.end().catch(() => {});
    // Nothing to remove when the server was refused before the scratch database existed.
    if (createdDatabase) await drop().catch(() => {});
    throw error;
  }
  await admin.end();
  const database = Object.freeze({ name, drop });
  created.set(database, target);
  return database;
}
