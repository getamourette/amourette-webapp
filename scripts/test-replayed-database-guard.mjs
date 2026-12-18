// The PostgreSQL concurrency suite creates roles and databases and writes as a
// superuser. Where it may connect is decided offline, before any client exists
// (scripts/replayed-test-database.mjs). This test opens no connection: every
// input is inert, and a socket that opens anyway fails the run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { assertDisposableServer, createReplayedDatabase, localTestServer, replayedClient } from './replayed-test-database.mjs';
import { runLockOrderScenarios } from './test-lock-order-concurrency.mjs';

const sockets = [];
net.Socket.prototype.connect = function connect(...args) { sockets.push(args); throw new Error('This test opens no connection'); };

let checks = 0;
const failed = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log(`PASS ${name}`); }
  catch (error) { failed.push(name); console.log(`FAIL ${name}\n${error.message}`); }
}

const local = 'postgres://postgres:test@127.0.0.1:55431/like_test';
// Reserved names (RFC 2606, RFC 6761): they resolve nowhere.
const elsewhere = 'db.example.invalid';

await check('a plain loopback URL becomes explicit connection fields', () => {
  assert.deepEqual({ ...localTestServer(local) }, { host: '127.0.0.1', port: 55431, user: 'postgres', password: 'test', database: 'like_test', ssl: false });
  assert.equal(Object.getPrototypeOf(localTestServer(local)), null, 'nothing to inherit an option from');
  assert.equal(localTestServer('postgresql://postgres:p%40ss@localhost:5432/like_test').password, 'p@ss');
  assert.equal(localTestServer('postgres://postgres:test@[::1]:5432/like_test').host, '::1');
  assert.ok(Object.isFrozen(localTestServer(local)));
});

await check('the reason for the guard: the driver follows a URL parameter away from the address it was given', () => {
  // Building a client connects nowhere; it only shows where the URL would lead.
  const url = `${local}?host=${elsewhere}&port=6543`;
  const redirected = new pg.Client({ connectionString: url });
  assert.deepEqual([new URL(url).hostname, redirected.host, redirected.port], ['127.0.0.1', elsewhere, 6543]);
});

const refusedUrls = {
  'a host parameter': `${local}?host=${elsewhere}`,
  'a host address parameter': `${local}?hostaddr=192.0.2.1`,
  'a port parameter': `${local}?port=6543`,
  'a database parameter': `${local}?dbname=production`,
  'a user parameter': `${local}?user=owner`,
  'an options parameter': `${local}?options=-c%20search_path%3Dother`,
  'a TLS parameter': `${local}?sslmode=require`,
  'an empty query': `${local}?`,
  'a fragment': `${local}#host=${elsewhere}`,
  'a socket directory as a parameter': 'postgres:///like_test?host=/var/run/postgresql',
  'a socket directory as the host': 'postgres://postgres:test@%2Fvar%2Frun%2Fpostgresql:5432/like_test',
  'a socket URL': 'socket:/var/run/postgresql?db=like_test',
  'another host': `postgres://postgres:test@${elsewhere}:5432/like_test`,
  'loopback as the user of another host': `postgres://127.0.0.1:5432@${elsewhere}:5432/like_test`,
  'loopback as a label of another host': `postgres://postgres:test@127.0.0.1.${elsewhere}:5432/like_test`,
  'every interface': 'postgres://postgres:test@0.0.0.0:5432/like_test',
  'a short form of loopback': 'postgres://postgres:test@127.1:5432/like_test',
  'another spelling of localhost': 'postgres://postgres:test@LOCALHOST:5432/like_test',
  'another protocol': 'http://postgres:test@127.0.0.1:5432/like_test',
  'another database protocol': 'mysql://postgres:test@127.0.0.1:5432/like_test',
  'no port': 'postgres://postgres:test@127.0.0.1/like_test',
  'no user': 'postgres://127.0.0.1:5432/like_test',
  'no database': 'postgres://postgres:test@127.0.0.1:5432/',
  'a nested database path': 'postgres://postgres:test@127.0.0.1:5432/like_test/other',
  'an encoded database name': 'postgres://postgres:test@127.0.0.1:5432/like%5Ftest',
  'a backslash': 'postgres://postgres:test@127.0.0.1:5432\\@db.example.invalid/like_test',
  'a space': `${local} host=${elsewhere}`,
  'a line break': `${local}\nhost=${elsewhere}`,
  'a keyword string': `host=${elsewhere} dbname=like_test`,
  'an empty string': '',
};

await check('every URL that could lead elsewhere is refused before a client exists', () => {
  const accepted = Object.entries(refusedUrls).filter(([, url]) => {
    try { localTestServer(url); return true; } catch (error) { assert.match(error.message, /^Refusing this test database URL/); return false; }
  }).map(([name]) => name);
  assert.deepEqual(accepted, []);
  for (const value of [undefined, null, 5432, new URL(local), { connectionString: local }, [local]]) assert.throws(() => localTestServer(value), /Refusing this test database URL/);
});

await check('a scratch database is created only from the guarded fields', async () => {
  const fields = { host: elsewhere, port: 5432, user: 'postgres', password: 'test', database: 'postgres', ssl: false };
  const refused = [local, `${local}?host=${elsewhere}`, new URL(local), { connectionString: local }, fields, Object.freeze(fields),
    Object.freeze({ ...fields, host: '127.0.0.1', connectionString: `${local}?host=${elsewhere}` }), { ...localTestServer(local) }, null, undefined];
  for (const server of refused) await assert.rejects(createReplayedDatabase(server), /takes the result of localTestServer/);
});

await check('fields that only look guarded are refused, whatever they inherit', async () => {
  // The driver reads its options wherever it finds them, inherited ones included:
  // the right own fields, frozen, say nothing about where a client would connect.
  const own = { ...localTestServer(local) };
  const lookAlikes = {
    'a frozen copy': Object.freeze({ ...own }),
    'an inherited connection string': Object.freeze(Object.assign(Object.create({ connectionString: `postgres://postgres:test@${elsewhere}:5432/production` }), own)),
    'an inherited socket factory': Object.freeze(Object.assign(Object.create({ stream: () => new net.Socket() }), own)),
    'inherited TLS and options': Object.freeze(Object.assign(Object.create({ ssl: { rejectUnauthorized: false }, options: '-c search_path=other' }), own)),
    'a guarded object as prototype': Object.freeze(Object.create(localTestServer(local))),
  };
  const before = sockets.length;
  const accepted = [];
  for (const [name, server] of Object.entries(lookAlikes)) {
    const error = await createReplayedDatabase(server).then(() => null, refusal => refusal);
    if (!/takes the result of localTestServer/.test(error?.message ?? '')) accepted.push(`${name}: ${error?.message ?? 'accepted'}`);
  }
  assert.deepEqual(accepted, []);
  const reached = sockets.splice(before);
  assert.deepEqual(reached, [], 'a look-alike reached a socket');
});

await check('the lock order cases reach nothing but a scratch database this process created', async () => {
  const lookAlikes = [local, `postgres://postgres:test@127.0.0.1:55431/replay_${'0'.repeat(32)}`, localTestServer(local),
    Object.freeze({ name: `replay_${'0'.repeat(32)}`, drop: async () => {} }), { url: local, name: 'like_test', drop: async () => {} }, null, undefined];
  for (const database of lookAlikes) {
    assert.throws(() => replayedClient(database), /Only a scratch database created by createReplayedDatabase/);
    await assert.rejects(runLockOrderScenarios(database, { log: () => {} }), /Only a scratch database created by createReplayedDatabase/);
  }
});

await check('a server that holds a database nobody expects is not taken for a disposable one', async () => {
  const server = localTestServer(local);
  const holding = names => ({ query: async () => ({ rows: names.map(datname => ({ datname })) }) });
  await assertDisposableServer(holding(['postgres', 'like_test']), server);
  await assertDisposableServer(holding(['postgres', 'like_test', `replay_${'a1'.repeat(16)}`]), server);
  for (const name of ['amourette', 'app_development', 'replay_mine', `replay_${'a1'.repeat(16)}_kept`, 'like_test_2']) {
    await assert.rejects(assertDisposableServer(holding(['postgres', 'like_test', name]), server), new RegExp(`this one also holds ${name}`), name);
  }
});

await check('test-like-concurrency stops on a redirected URL before it opens a socket', () => {
  // The same refusal in the real suite, started as CI starts it. A socket opened
  // by the child is reported and ends it: nothing is ever sent.
  const trap = "import net from 'node:net';net.Socket.prototype.connect=function(...a){process.stderr.write('SOCKET '+JSON.stringify(a)+'\\n');process.exit(97);};";
  const suite = fileURLToPath(new URL('./test-like-concurrency.mjs', import.meta.url));
  for (const url of [`${local}?host=${elsewhere}`, `postgres://postgres:test@${elsewhere}:5432/like_test`, `${local}?options=-c%20search_path%3Dother`]) {
    const run = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(trap)}`, suite],
      { env: { ...process.env, LIKE_TEST_DATABASE_URL: url }, encoding: 'utf8', timeout: 60000 });
    assert.doesNotMatch(run.stderr, /SOCKET/, `${url}: the suite opened a socket`);
    assert.equal(run.status, 1, `${url}: ${run.stderr}`);
    assert.match(run.stderr, /Refusing this test database URL/);
  }
});

assert.deepEqual(sockets, [], 'this test opened a connection');
if (failed.length) { console.log(`${failed.length} test database guard checks failed`); process.exit(1); }
console.log(`${checks} test database guard checks passed, no connection opened`);
