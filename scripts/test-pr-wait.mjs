// Verdicts of `npm run pr:wait`, offline: each terminal state is reached once,
// nothing waits on a run that never started or past the time limit, and a
// `Review trace` run decides only when it is proven to judge the current card.
// Every scenario runs even after a failure, so one run lists all the wrong verdicts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { judge, lastChange, main, requiredChecks, snapshot } from './pr-wait.mjs';

// The checks the `Required PR tests` ruleset required on GitHub when read on
// 2026-12-20. Written out here on purpose: a test that takes its names from the
// helper cannot see the helper forget one.
const lint = 'Lint, logic and build';
const browser = 'Playwright Chromium mobile';
const trace = 'Review trace';
const webkit = 'Safari WebKit iPhone, non-blocking';

const number = 700;
const head = 'a'.repeat(40);
const limits = { timeout: 40, start: 3 };
const early = { waited: 1, sinceHead: 1, sinceTrace: 1 };
const late = { waited: 40, sinceHead: 40, sinceTrace: 40 };
// The pull request was promoted at 20:05:00; a run "at 10" started at 20:10:00.
const promoted = '2026-12-20T20:05:00Z';
const at = minute => `2026-12-20T20:${String(minute).padStart(2, '0')}:00Z`;
const check = (name, conclusion, id = 1, status = conclusion ? 'completed' : 'in_progress') =>
  ({ id, name, status, conclusion, startedAt: at(1), pulls: [number] });
const traced = (conclusion, minute, id = minute, extra = {}) =>
  ({ ...check(trace, conclusion, id), startedAt: minute === null ? null : at(minute), ...extra });
const ci = [check(lint, 'success'), check(browser, 'success')];
const draft = { number, state: 'OPEN', mergeable: 'MERGEABLE', draft: true, changedAt: at(0), head, runs: 1, checks: [] };
const ready = { ...draft, draft: false, changedAt: promoted };
// What a verdict claims: [stopped, exit 0, "the three required checks are green"].
const claims = verdict => [verdict.done, verdict.ok === true, verdict.allRequired === true];
const waiting = [false, false, false];
const mergeable = [true, true, true];
const refused = [true, false, false];

const failures = [];
let count = 0;
async function scenario(name, body) {
  count += 1;
  try {
    await body();
  } catch (error) {
    failures.push(`${name}\n    ${error.message.split('\n').slice(0, 12).join('\n    ')}`);
  }
}

await scenario('the helper tracks the three required checks of the ruleset', () => {
  assert.deepEqual([...requiredChecks].sort(), [lint, browser, trace].sort());
});

// --- Verdicts that do not depend on the trace -------------------------------

// A conflict fails at once: GitHub starts no pull_request run on it (#529 waited 50 minutes).
await scenario('conflict with main fails at once', () => {
  const verdict = judge({ ...ready, mergeable: 'CONFLICTING', runs: 0 }, early, limits);
  assert.deepEqual(claims(verdict), refused);
  assert.match(verdict.message, /Conflict with main/);
});

await scenario('mergeability not computed yet is not a conflict', () => {
  assert.equal(judge({ ...ready, mergeable: 'UNKNOWN', runs: 0 }, early, limits).done, false);
});

await scenario('no CI run on the head commit: wait a little, then stop and say so', () => {
  for (const pull of [draft, ready]) {
    assert.equal(judge({ ...pull, runs: 0 }, early, limits).done, false);
    const verdict = judge({ ...pull, runs: 0 }, { waited: 3, sinceHead: 3, sinceTrace: 0 }, limits);
    assert.deepEqual(claims(verdict), refused);
    assert.match(verdict.message, /No CI run started on aaaaaaa after 3 min/);
  }
});

// Right after a push the pull request can still show the previous head: its green
// checks prove nothing, so wait for the pushed commit, then give up and say so.
await scenario('stale head: green checks of the previous commit are not a verdict', () => {
  const pushed = 'b'.repeat(40);
  const green = [...ci, traced('success', 10)];
  let verdict = judge({ ...ready, checks: green }, early, { ...limits, expected: pushed });
  assert.equal(verdict.done, false);
  assert.match(verdict.message, /still shows aaaaaaa; waiting for the pushed bbbbbbb/);
  verdict = judge({ ...ready, checks: green }, { waited: 3, sinceHead: 3, sinceTrace: 3 }, { ...limits, expected: pushed });
  assert.deepEqual(claims(verdict), refused);
  assert.deepEqual(claims(judge({ ...ready, checks: green }, early, { ...limits, expected: head })), mergeable);
});

await scenario('a closed or merged pull request is not waited on', () => {
  assert.deepEqual(claims(judge({ ...ready, state: 'MERGED' }, early, limits)), refused);
});

await scenario('one CI check green, the other running: keep waiting', () => {
  for (const pull of [draft, ready]) {
    assert.equal(judge({ ...pull, checks: [ci[0], check(browser, null), traced('success', 10)] }, early, limits).done, false);
  }
});

await scenario('a failed CI check ends the wait at once', () => {
  for (const pull of [draft, ready]) {
    const verdict = judge({ ...pull, checks: [check(lint, null), check(browser, 'failure'), traced('success', 10)] }, early, limits);
    assert.deepEqual(claims(verdict), refused);
    assert.match(verdict.message, /Playwright Chromium mobile \(failure\)/);
  }
});

await scenario('a CI rerun replaces the earlier attempt, in both directions', () => {
  const green = [...ci, traced('success', 10)];
  assert.deepEqual(claims(judge({ ...ready, checks: [...green, check(browser, 'failure', 0)] }, early, limits)), mergeable);
  assert.equal(judge({ ...ready, checks: [...green, check(browser, null, 2)] }, early, limits).done, false);
});

await scenario('the time limit always ends the wait, naming what is still pending', () => {
  const verdict = judge({ ...ready, checks: [ci[0], traced('success', 10)] }, late, limits);
  assert.deepEqual(claims(verdict), refused);
  assert.match(verdict.message, /Time limit of 40 min .*still pending: Playwright Chromium mobile \(not started\)\./);
});

// --- Draft: the trace only reports -----------------------------------------

await scenario('draft, CI green and Review trace green: CI verdict only, not mergeable', () => {
  const verdict = judge({ ...draft, checks: [...ci, traced('success', 10)] }, early, limits);
  assert.deepEqual(claims(verdict), [true, true, false]);
  assert.equal(verdict.status, 'ci-passed');
  assert.match(verdict.message, /^CI checks passed on aaaaaaa: Lint, logic and build, Playwright Chromium mobile\./);
  assert.match(verdict.message, /Not a merge verdict: the pull request is a draft, where Review trace \(success\) only reports/);
  assert.doesNotMatch(verdict.message, /required checks passed/);
});

await scenario('draft, CI green: a missing, running or red Review trace is named, not waited on', () => {
  for (const [checks, named] of [[ci, 'not started'], [[...ci, traced(null, 10)], 'in_progress'], [[...ci, traced('failure', 10)], 'failure']]) {
    const verdict = judge({ ...draft, checks }, late, limits);
    assert.deepEqual(claims(verdict), [true, true, false]);
    assert.ok(verdict.message.includes(`Review trace (${named})`), verdict.message);
  }
});

// --- Ready: only a fresh trace of this pull request decides -----------------

await scenario('Ready, CI green and a green trace started after the promotion: mergeable', () => {
  const verdict = judge({ ...ready, checks: [...ci, traced('success', 10)] }, early, limits);
  assert.deepEqual(claims(verdict), mergeable);
  assert.equal(verdict.status, 'mergeable');
  assert.match(verdict.message, /All 3 required checks passed on aaaaaaa/);
  assert.match(verdict.message, /Review trace run started 2026-12-20T20:10:00Z, after the last promotion or description edit of 2026-12-20T20:05:00Z/);
});

await scenario('Ready, a red or running non-blocking WebKit job does not block', () => {
  const verdict = judge({ ...ready, checks: [...ci, traced('success', 10), check(`${webkit} (1/4)`, null), check(`${webkit} (2/4)`, 'failure')] }, early, limits);
  assert.deepEqual(claims(verdict), mergeable);
});

// The defect of the first version: the draft's green trace, read before the run
// of the promotion is listed, announced the three required checks.
await scenario('Ready, only the green trace of the draft is listed: never green, waits, then "not confirmed"', () => {
  const checks = [...ci, traced('success', 1)];
  let verdict = judge({ ...ready, checks }, early, limits);
  assert.deepEqual(claims(verdict), waiting);
  assert.match(verdict.message, /Review trace: no run started after 2026-12-20T20:05:00Z/);
  verdict = judge({ ...ready, checks }, { waited: 3, sinceHead: 3, sinceTrace: 3 }, limits);
  assert.deepEqual(claims(verdict), refused);
  assert.equal(verdict.status, 'unconfirmed');
  assert.match(verdict.message, /^Review trace not confirmed on aaaaaaa: after 3 min on #700, .*Last change: 2026-12-20T20:05:00Z/);
  assert.match(verdict.message, /Neither a success nor a failure of the review/);
  assert.doesNotMatch(verdict.message, /Required check failed/);
});

// The other direction: the card was corrected, only the earlier refusal is listed.
await scenario('Ready, only a red trace older than the last edit is listed: never a failure of the review', () => {
  const checks = [...ci, traced('failure', 1)];
  assert.deepEqual(claims(judge({ ...ready, checks }, early, limits)), waiting);
  const verdict = judge({ ...ready, checks }, { waited: 3, sinceHead: 3, sinceTrace: 3 }, limits);
  assert.equal(verdict.status, 'unconfirmed');
  assert.doesNotMatch(verdict.message, /Required check failed/);
  // Once the run of the edit is listed it decides, whatever the earlier one said.
  assert.deepEqual(claims(judge({ ...ready, checks: [...checks, traced('success', 10)] }, early, limits)), mergeable);
  assert.deepEqual(claims(judge({ ...ready, checks: [...ci, traced('cancelled', 1), traced('success', 10)] }, early, limits)), mergeable);
});

await scenario('Ready, a fresh trace failed or was cancelled: stops and names it, even with an older green one', () => {
  for (const conclusion of ['failure', 'cancelled']) {
    const verdict = judge({ ...ready, checks: [...ci, traced('success', 1), traced(conclusion, 10)] }, early, limits);
    assert.deepEqual(claims(verdict), refused);
    assert.equal(verdict.status, 'failed');
    assert.ok(verdict.message.startsWith(`Required check failed on aaaaaaa: Review trace (${conclusion}), started 2026-12-20T20:10:00Z`), verdict.message);
  }
});

// A higher id proves nothing: the two runs of one second can be listed in any order.
await scenario('Ready, freshness comes from the start date, never from the id', () => {
  assert.deepEqual(claims(judge({ ...ready, checks: [...ci, traced('success', 1, 99), traced('failure', 10, 2)] }, early, limits)), refused);
  assert.deepEqual(claims(judge({ ...ready, checks: [...ci, traced('failure', 1, 99), traced('success', 10, 2)] }, early, limits)), mergeable);
  assert.deepEqual(claims(judge({ ...ready, checks: [...ci, traced('success', 1, 99)] }, early, limits)), waiting);
});

await scenario('Ready, ambiguous proof is never a verdict: same second, no date, unknown last change', () => {
  const cases = [
    { ...ready, checks: [...ci, traced('success', 5)] },
    { ...ready, checks: [...ci, traced('failure', 5)] },
    { ...ready, checks: [...ci, traced('success', null)] },
    { ...ready, checks: [...ci, traced('failure', null)] },
    { ...ready, changedAt: null, checks: [...ci, traced('success', 10)] },
    { ...ready, changedAt: 'soon', checks: [...ci, traced('failure', 10)] },
  ];
  for (const pull of cases) {
    assert.deepEqual(claims(judge(pull, early, limits)), waiting);
    const verdict = judge(pull, { waited: 3, sinceHead: 3, sinceTrace: 3 }, limits);
    assert.deepEqual(claims(verdict), refused);
    assert.equal(verdict.status, 'unconfirmed');
    assert.doesNotMatch(verdict.message, /Required check failed/);
  }
  assert.match(judge(cases[4], late, limits).message, /GitHub gave no date for the last change/);
});

// Two edits a few seconds apart: the run of the first one, alone listed, started
// before the second edit. It waits for the run that follows it.
await scenario('Ready, only the run of an intermediate edit is listed: waits for the one after the last edit', () => {
  const edited = { ...ready, changedAt: at(12) };
  assert.deepEqual(claims(judge({ ...edited, checks: [...ci, traced('success', 10)] }, early, limits)), waiting);
  assert.deepEqual(claims(judge({ ...edited, checks: [...ci, traced('success', 10), traced('success', 13)] }, early, limits)), mergeable);
});

await scenario('Ready, fresh runs that disagree are not confirmed, at once', () => {
  const verdict = judge({ ...ready, checks: [...ci, traced('success', 10), traced('cancelled', 11)] }, early, limits);
  assert.deepEqual(claims(verdict), refused);
  assert.equal(verdict.status, 'unconfirmed');
  assert.match(verdict.message, /disagree \(success, cancelled\)/);
});

// Check runs are listed by commit: another pull request on the same commit has its own trace.
await scenario('Ready, a trace of another pull request on the same commit does not count, green or red', () => {
  const other = extra => traced(extra, 10, 10, { pulls: [701] });
  for (const foreign of [other('success'), other('failure'), traced('success', 10, 10, { pulls: [] })]) {
    assert.deepEqual(claims(judge({ ...ready, checks: [...ci, foreign] }, early, limits)), waiting);
    const verdict = judge({ ...ready, checks: [...ci, foreign] }, { waited: 3, sinceHead: 3, sinceTrace: 3 }, limits);
    assert.equal(verdict.status, 'unconfirmed');
    assert.match(verdict.message, /the 1 listed are not attached to #700/);
  }
  assert.deepEqual(claims(judge({ ...ready, checks: [...ci, other('failure'), traced('success', 10, 11)] }, early, limits)), mergeable);
  assert.deepEqual(claims(judge({ ...ready, checks: [...ci, other('success'), traced('failure', 10, 11)] }, early, limits)), refused);
});

await scenario('Ready, an undated result cannot contradict a fresh result silently', () => {
  for (const [known, unknown] of [['success', 'failure'], ['success', 'cancelled'], ['failure', 'success']]) {
    const current = traced(known, 10);
    const undated = traced(unknown, null, 11);
    for (const pair of [[current, undated], [undated, current]]) {
      const result = judge({ ...ready, checks: [...ci, ...pair] }, early, limits);
      assert.equal(result.status, 'unconfirmed');
      assert.deepEqual(claims(result), refused);
      assert.match(result.message, /undated/);
    }
  }
  const success = traced('success', 10);
  for (const ignored of [traced('failure', 1), traced('failure', null, 12, { pulls: [701] }), traced('success', null)]) {
    assert.deepEqual(claims(judge({ ...ready, checks: [...ci, ignored, success] }, early, limits)), mergeable);
  }
});

await scenario('Ready, a pending trace without a start time only gets the start window', () => {
  for (const status of ['queued', 'in_progress']) {
    const pending = traced(null, null, 12, { status });
    for (const other of [[], [traced('success', 10)], [traced('failure', 10)]]) {
      const pull = { ...ready, checks: [...ci, ...other, pending] };
      assert.deepEqual(claims(judge(pull, early, limits)), waiting);
      const result = judge(pull, { waited: 10, sinceHead: 8, sinceTrace: 3 }, limits);
      assert.equal(result.status, 'unconfirmed');
      assert.match(result.message, /start time/);
    }
  }
});

await scenario('Ready, a fresh trace still running: waits, then the time limit names it', () => {
  for (const running of [traced(null, 10), traced(null, 10, 10, { status: 'queued' })]) {
    const checks = [...ci, traced('success', 1), running];
    // A run that really started is under the time limit, not under the absence delay.
    let verdict = judge({ ...ready, checks }, { waited: 30, sinceHead: 30, sinceTrace: 30 }, limits);
    assert.deepEqual(claims(verdict), waiting);
    assert.ok(verdict.message.includes(`Review trace: ${running.status}`), verdict.message);
    verdict = judge({ ...ready, checks }, late, limits);
    assert.deepEqual(claims(verdict), refused);
    assert.ok(verdict.message.includes(`still pending: Review trace (${running.status})`), verdict.message);
  }
});

// The three clocks hold different values on purpose.
await scenario('the absence delay of the trace has its own clock, whatever the CI colour', () => {
  const none = { ...ready, checks: ci };
  // The command is 6 minutes old but this head and Ready state were first seen now.
  assert.deepEqual(claims(judge(none, { waited: 6, sinceHead: 0, sinceTrace: 0 }, { timeout: 40, start: 5 })), waiting);
  assert.deepEqual(claims(judge(none, { waited: 6, sinceHead: 6, sinceTrace: 4.9 }, { timeout: 40, start: 5 })), waiting);
  const verdict = judge(none, { waited: 6, sinceHead: 6, sinceTrace: 5 }, { timeout: 40, start: 5 });
  assert.equal(verdict.status, 'unconfirmed');
  assert.match(verdict.message, /no run is listed on this commit/);
  // Same delay with the CI still queued: the promised 5 minutes do not wait for it.
  const queued = { ...ready, checks: [check(lint, null, 1, 'queued'), check(browser, null, 1, 'queued')] };
  assert.deepEqual(claims(judge(queued, { waited: 6, sinceHead: 6, sinceTrace: 4 }, { timeout: 40, start: 5 })), waiting);
  assert.equal(judge(queued, { waited: 6, sinceHead: 6, sinceTrace: 5 }, { timeout: 40, start: 5 }).status, 'unconfirmed');
  // The time limit is not pushed back by a restart of the absence clock.
  assert.deepEqual(claims(judge(none, { waited: 40, sinceHead: 1, sinceTrace: 0 }, { timeout: 40, start: 5 })), refused);
});

await scenario('the last change is the latest of creation, promotion and description edit', () => {
  assert.equal(lastChange({ createdAt: at(1), lastEditedAt: null, readyAt: undefined }), at(1));
  assert.equal(lastChange({ createdAt: at(1), lastEditedAt: at(7), readyAt: at(5) }), at(7));
  assert.equal(lastChange({ createdAt: at(1), lastEditedAt: at(3), readyAt: at(5) }), at(5));
  assert.equal(lastChange({ createdAt: null, lastEditedAt: at(3), readyAt: at(5) }), null);
  assert.equal(lastChange({ createdAt: 'yesterday', lastEditedAt: at(3) }), null);
});

// --- The command, replayed offline -----------------------------------------
// `gh` answers are synthetic; a poll is one object. The clock is virtual: each
// 30 second pause of the loop advances it, nothing really sleeps.

const answers = ({ sha = head, isDraft = false, readyAt = promoted, lastEditedAt = null, traces = [], ciDone = true, state = 'OPEN' }) => ({
  pull: { state, mergeable: 'MERGEABLE', isDraft, headRefOid: sha, headRefName: 'fix/synthetic', createdAt: at(0), lastEditedAt, timelineItems: { nodes: readyAt ? [{ createdAt: readyAt }] : [] } },
  runs: { total_count: 1 },
  checks: { check_runs: [
    ...[lint, browser].map((name, id) => ({ id, name, status: ciDone ? 'completed' : 'in_progress', conclusion: ciDone ? 'success' : null, started_at: at(1), pull_requests: [{ number }] })),
    ...traces.map(([conclusion, started_at, pull = number], index) => ({ id: 10 + index, name: trace, status: conclusion ? 'completed' : 'in_progress', conclusion, started_at, pull_requests: pull ? [{ number: pull }] : [] })),
  ] },
});
const fakeGh = poll => args => {
  if (args[1] === 'graphql') {
    assert.ok(args.includes(`number=${number}`) && args.includes('owner=getamourette') && args.includes('name=amourette-webapp'));
    return { data: { repository: { pullRequest: poll.pull } } };
  }
  assert.ok(args[1].includes(poll.pull.headRefOid), 'runs and check runs are read on the head just read');
  return args[1].includes('/check-runs') ? poll.checks : poll.runs;
};
// Runs the real loop over a list of polls (the last one repeats). Returns the
// exit code, the lines printed and the number of polls made.
async function replay(polls, args = [String(number)]) {
  let clock = Date.parse('2026-12-20T21:00:00Z');
  let made = 0;
  const lines = [];
  const code = await main(args, {
    read: (repository, pull) => snapshot(repository, pull, fakeGh(polls[Math.min(made++, polls.length - 1)])),
    local: () => null,
    now: () => clock,
    pause: async ms => { assert.equal(ms, 30000, 'poll at most twice a minute'); clock += ms; },
    log: line => lines.push(line),
  });
  return { code, last: lines.at(-1), polls: made, minutes: (clock - Date.parse('2026-12-20T21:00:00Z')) / 60000 };
}
const oldGreen = ['success', at(1)];
const oldRed = ['failure', at(1)];

await scenario('command: an ordinary Ready pull request, trace of its promotion green: exit 0 on the first poll', async () => {
  const run = await replay([answers({ traces: [oldGreen, ['success', at(6)]] })]);
  assert.deepEqual([run.code, run.polls], [0, 1]);
  assert.match(run.last, /All 3 required checks passed/);
});

await scenario('command: promotion on the same commit, the new trace listed two polls later: waits for it, then exit 0', async () => {
  const run = await replay([answers({ traces: [oldGreen] }), answers({ traces: [oldGreen] }), answers({ traces: [oldGreen, [null, at(6)]] }), answers({ traces: [oldGreen, ['success', at(6)]] })]);
  assert.deepEqual([run.code, run.polls], [0, 4]);
});

await scenario('command: same, and the new trace refuses the card: exit 1, a failure of the review', async () => {
  const run = await replay([answers({ traces: [oldGreen] }), answers({ traces: [oldGreen, ['failure', at(6)]] })]);
  assert.deepEqual([run.code, run.polls], [1, 2]);
  assert.match(run.last, /Required check failed on aaaaaaa: Review trace \(failure\)/);
});

await scenario('command: the new trace never comes: exit 1 "not confirmed" after the absence delay, never "all passed"', async () => {
  const run = await replay([answers({ traces: [oldGreen] })], [String(number), '--start', '2']);
  assert.equal(run.code, 1);
  assert.equal(run.minutes, 2);
  assert.match(run.last, /^\[\d\d:\d\d:\d\d\] Review trace not confirmed on aaaaaaa/);
});

await scenario('command: queued without a start time ends at five minutes, not forty', async () => {
  const queued = answers({ traces: [oldGreen, [null, null]] });
  queued.checks.check_runs.at(-1).status = 'queued';
  const run = await replay([queued]);
  assert.deepEqual([run.code, run.minutes], [1, 5]);
  assert.match(run.last, /Review trace not confirmed/);
  const started = answers({ traces: [[null, at(6)]] });
  const finished = answers({ traces: [['success', at(6)]] });
  const recovered = await replay([queued, started, finished]);
  assert.deepEqual([recovered.code, recovered.polls], [0, 3]);
});

await scenario('command: card corrected after a refusal, only the stale failure listed, then the new green run: exit 0', async () => {
  const edited = { lastEditedAt: at(8) };
  const run = await replay([answers({ ...edited, traces: [oldRed, ['failure', at(6)]] }), answers({ ...edited, traces: [oldRed, ['failure', at(6)], ['success', at(9)]] })]);
  assert.deepEqual([run.code, run.polls], [0, 2]);
});

await scenario('command: the green trace of a draft is never a merge verdict', async () => {
  const run = await replay([answers({ isDraft: true, readyAt: null, traces: [['success', at(6)]] })]);
  assert.deepEqual([run.code, run.polls], [0, 1]);
  assert.match(run.last, /CI checks passed on aaaaaaa.*Not a merge verdict/);
  assert.doesNotMatch(run.last, /required checks passed/);
});

await scenario('command: a green trace attached to another pull request number is not this one\'s', async () => {
  const run = await replay([answers({ traces: [['success', at(6), 701]] })], [String(number), '--start', '1']);
  assert.equal(run.code, 1);
  assert.match(run.last, /not confirmed.*not attached to #700/);
});

// The absence clock restarts on the new head, on the promotion and on the edit;
// the time limit keeps running from the start of the command.
await scenario('command: the absence clock restarts at each transition, the time limit does not', async () => {
  const minute = polls => Array(polls * 2).fill(null);
  const pushed = 'b'.repeat(40);
  const stages = [
    ...minute(2).map(() => answers({ ciDone: false, traces: [oldGreen] })),
    ...minute(2).map(() => answers({ sha: pushed, isDraft: true, readyAt: null, ciDone: false })),
    ...minute(2).map(() => answers({ sha: pushed, readyAt: at(20), ciDone: false })),
    ...minute(2).map(() => answers({ sha: pushed, readyAt: at(20), lastEditedAt: at(30), ciDone: false })),
    answers({ sha: pushed, readyAt: at(20), lastEditedAt: at(30), ciDone: false }),
  ];
  // Each stage lasts 2 minutes, under the 3 minute absence delay: without a
  // restart the delay would end the wait at minute 3. It ends 3 minutes after
  // the last transition (minute 6), so at minute 9.
  let run = await replay(stages, [String(number), '--start', '3', '--timeout', '30']);
  assert.equal(run.code, 1);
  assert.match(run.last, /Review trace not confirmed on bbbbbbb/);
  assert.equal(run.minutes, 9);
  // With a 5 minute limit the same waits end at minute 5, whatever restarted since.
  run = await replay(stages, [String(number), '--start', '3', '--timeout', '5']);
  assert.equal(run.code, 1);
  assert.match(run.last, /Time limit of 5 min reached/);
  assert.equal(run.minutes, 5);
});

// The real command line, with a `gh` on the PATH that answers from a file.
await scenario('command line: reads GitHub through gh only, exit 0 on a true success and 1 on a stale green', () => {
  const directory = mkdtempSync(join(tmpdir(), 'pr-wait-'));
  try {
    const run = poll => {
      writeFileSync(join(directory, 'poll.json'), JSON.stringify(poll));
      writeFileSync(join(directory, 'gh'), `#!${process.execPath}\nconst poll = JSON.parse(require('fs').readFileSync(${JSON.stringify(join(directory, 'poll.json'))}, 'utf8'));\nconst [, , command, target] = process.argv;\nif (command !== 'api') process.exit(9);\nconsole.log(JSON.stringify(target === 'graphql' ? { data: { repository: { pullRequest: poll.pull } } } : target.includes('/check-runs') ? poll.checks : poll.runs));\n`);
      chmodSync(join(directory, 'gh'), 0o755);
      try {
        return [0, execFileSync(process.execPath, [fileURLToPath(new URL('./pr-wait.mjs', import.meta.url)), String(number), '--timeout', '0.0001'], { cwd: directory, encoding: 'utf8', env: { PATH: directory } })];
      } catch (error) {
        return [error.status, error.stdout];
      }
    };
    let [code, output] = run(answers({ traces: [oldGreen, ['success', at(6)]] }));
    assert.equal(code, 0, output);
    assert.match(output, /All 3 required checks passed on aaaaaaa/);
    [code, output] = run(answers({ traces: [oldGreen] }));
    assert.equal(code, 1, output);
    assert.match(output, /still pending: Review trace \(no run started after 2026-12-20T20:05:00Z\)/);
    assert.doesNotMatch(output, /required checks passed/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

if (failures.length) {
  console.error(`PR wait: ${failures.length} of ${count} scenarios failed.\n\n- ${failures.join('\n\n- ')}`);
  process.exit(1);
}
console.log(`PR wait: ${count} scenarios passed (conflict, missing run, stale head, CI failure, rerun, time limit, draft, fresh, stale, ambiguous and foreign Review trace, the three clocks, and the command replayed offline).`);
