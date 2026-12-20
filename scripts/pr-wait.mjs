// Waits for the two CI checks of a pull request's latest commit, then, on a Ready
// pull request, for a fresh run of the third required check, `Review trace`.
// Non-blocking jobs (WebKit) are never waited on: read them afterwards. It fails
// at once on a conflict with main (GitHub starts no pull_request run then), fails
// when no CI run has started on the head commit after a few minutes, and never
// waits past its time limit.
// Usage: npm run pr:wait -- <number> [--timeout <minutes>] [--start <minutes>]
// Rule: docs/workflow.md, "Waiting for CI".
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// The checks the `Required PR tests` ruleset requires. Changing that list is a
// founder decision; keep these constants in step with it. The first two validate
// the code and come from ci.yml; `Review trace` judges the review and reruns on
// every pull request event (push, edit, promotion), seconds each time.
export const ciChecks = ['Lint, logic and build', 'Playwright Chromium mobile'];
export const traceCheck = 'Review trace';
export const requiredChecks = [...ciChecks, traceCheck];

const afterwards = 'Non-blocking jobs may still run: read them afterwards.';

// When the pull request last changed in a way `Review trace` judges: its creation,
// its last promotion to Ready or the last edit of its description, whichever is
// latest. Null when GitHub gave no usable creation date: nothing is proven then.
export function lastChange({ createdAt, lastEditedAt, readyAt }) {
  if (!Number.isFinite(Date.parse(createdAt))) return null;
  return [createdAt, lastEditedAt, readyAt].filter(date => Number.isFinite(Date.parse(date))).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

// Only a trace for this PR that started after the last change proves a result.
// An undated run cannot prove success or failure, but it can contradict either.
function readTrace({ number, changedAt, checks }) {
  const all = checks.filter(check => check.name === traceCheck);
  const mine = all.filter(check => check.pulls?.includes(number));
  const at = Date.parse(changedAt);
  const current = mine.filter(check => Date.parse(check.startedAt) > at);
  const undated = mine.filter(check => !Number.isFinite(Date.parse(check.startedAt)));
  const running = current.filter(check => check.status !== 'completed');
  const fresh = current.filter(check => check.status === 'completed');
  const pendingDate = undated.some(check => check.status !== 'completed');
  const why = !Number.isFinite(at) ? 'GitHub gave no date for the last change of this pull request'
    : !all.length ? 'no run is listed on this commit'
      : !mine.length ? `the ${all.length} listed are not attached to #${number}`
        : pendingDate ? 'a pending run has no confirmed start time'
          : `no confirmed start after the change among ${mine.length} listed runs`;
  if (running.length) return { state: 'running', running, fresh };
  if (!fresh.length || pendingDate) return { state: 'unproven', fresh, why, pendingDate };

  const passed = check => check.conclusion === 'success';
  const success = passed(fresh[0]);
  if (fresh.some(check => passed(check) !== success)) {
    return { state: 'mixed', fresh, why: `fresh runs disagree (${fresh.map(check => check.conclusion).join(', ')})` };
  }
  if (undated.some(check => passed(check) !== success)) {
    return { state: 'mixed', fresh, why: 'an undated result contradicts the fresh result' };
  }
  return { state: success ? 'passed' : 'failed', fresh };
}

// One poll of the pull request, its head commit's CI runs and check runs, turned
// into a verdict. `done: false` means keep waiting. `expected` is the commit just
// pushed from this checkout: right after a push the pull request can still show
// the previous head, whose green checks prove nothing. `status` is `waiting`,
// `ci-passed` (a draft: the CI checks passed, nothing more, `Review trace` only
// reports there), `mergeable` (Ready, the two CI checks green and a fresh green
// trace: the only one with `allRequired`), `failed` or `unconfirmed` (no fresh
// trace: neither a success nor a failure of the review). For a CI check the
// newest run decides. Three clocks, in minutes: `waited` since the command
// started (the time limit), `sinceHead` since this head was first seen (no CI
// run), `sinceTrace` since this head, Ready state and last change were first seen
// together (no fresh trace). Pure, so tested offline.
export function judge({ number, state, mergeable, draft = false, changedAt = null, head, runs, checks }, { waited, sinceHead, sinceTrace = sinceHead }, { timeout, start, expected = null }) {
  const short = head.slice(0, 7);
  const stop = (message, status = 'failed') => ({ done: true, ok: false, allRequired: false, status, message });
  const wait = message => ({ done: false, status: 'waiting', message });
  if (state !== 'OPEN') return stop(`The pull request is ${state.toLowerCase()}.`);
  if (expected && head !== expected) {
    if (waited >= start) return stop(`The pull request still shows ${short}, not the local ${expected.slice(0, 7)}, after ${start} min. Check that the push succeeded.`);
    return wait(`The pull request still shows ${short}; waiting for the pushed ${expected.slice(0, 7)}`);
  }
  if (mergeable === 'CONFLICTING') {
    return stop(`Conflict with main: GitHub starts no CI run until it is resolved. Update the branch from main and push.`);
  }
  const latest = name => checks.filter(check => check.name === name).sort((a, b) => b.id - a.id)[0];
  const results = ciChecks.map(name => ({ name, check: latest(name) }));
  const failed = results.filter(({ check }) => check?.status === 'completed' && check.conclusion !== 'success');
  if (failed.length) {
    return stop(`Required check failed on ${short}: ${failed.map(({ name, check }) => `${name} (${check.conclusion})`).join(', ')}.`);
  }
  const pending = results.filter(({ check }) => check?.conclusion !== 'success').map(({ name, check }) => `${name} (${check?.status ?? 'not started'})`);
  const noRun = runs === 0 && sinceHead >= start
    && stop(`No CI run started on ${short} after ${start} min. Check that the push reached GitHub, that the PR targets main and that Actions is not down; do not keep waiting.`);
  const progress = results.map(({ name, check }) => `${name}: ${check?.conclusion ?? check?.status ?? 'not started'}`);
  const prefix = `${short}, ${mergeable === 'UNKNOWN' ? 'mergeability not computed yet, ' : ''}`;

  if (draft) {
    if (!pending.length) {
      const seen = latest(traceCheck);
      return { done: true, ok: true, allRequired: false, status: 'ci-passed', message: `CI checks passed on ${short}: ${ciChecks.join(', ')}. Not a merge verdict: the pull request is a draft, where ${traceCheck} (${seen?.conclusion ?? seen?.status ?? 'not started'}) only reports and attests no review. After the review and the promotion, run this again: it then waits for the trace of that promotion. ${afterwards}` };
    }
    if (noRun) return noRun;
    if (waited >= timeout) return stop(`Time limit of ${timeout} min reached on ${short}; still pending: ${pending.join(', ')}. Diagnose the run (runner queue, stuck job) and report it.`);
    return wait(`${prefix}${runs === 0 ? 'waiting for a CI run to start' : progress.join(', ')}`);
  }

  const trace = readTrace({ number, changedAt, checks });
  const dated = `started ${trace.fresh.map(check => check.startedAt).sort().at(-1)}, after the last promotion or description edit of ${changedAt}`;
  if (trace.state === 'failed') {
    return stop(`Required check failed on ${short}: ${traceCheck} (${[...new Set(trace.fresh.map(check => check.conclusion))].join(', ')}), ${dated}. Run node scripts/review-trace.mjs ${number} to read why.`);
  }
  if (trace.state === 'mixed') {
    return stop(`${traceCheck} not confirmed on ${short}: ${trace.why}. Check the runs on the pull request before reporting a verdict.`, 'unconfirmed');
  }
  if (trace.state === 'passed' && !pending.length) {
    return { done: true, ok: true, allRequired: true, status: 'mergeable', message: `All ${requiredChecks.length} required checks passed on ${short}: ${requiredChecks.join(', ')}. ${traceCheck} run ${dated}. An edit or a return to draft made from now on needs this command again. ${afterwards}` };
  }
  if (noRun) return noRun;
  if (trace.state === 'unproven' && sinceTrace >= start) {
    return stop(`${traceCheck} not confirmed on ${short}: after ${start} min on #${number}, ${trace.why}. Last change: ${changedAt ?? 'unknown'}. Neither a success nor a failure of the review. CI checks: ${progress.join(', ')}. Check the Review trace workflow; do not keep waiting.`, 'unconfirmed');
  }
  const traceNow = trace.state === 'passed' ? 'success'
    : trace.state === 'running' ? trace.running[0].status
      : trace.pendingDate ? trace.why : `no run started after ${changedAt ?? 'an unknown last change'}`;
  const awaited = trace.state === 'passed' ? [] : [`${traceCheck} (${traceNow})`];
  if (waited >= timeout) {
    return stop(`Time limit of ${timeout} min reached on ${short}; still pending: ${[...pending, ...awaited].join(', ')}. Diagnose the run (runner queue, stuck job) and report it.`, pending.length || trace.state === 'running' ? 'failed' : 'unconfirmed');
  }
  return wait(`${prefix}${runs === 0 && pending.length ? 'waiting for a CI run to start' : progress.join(', ')}, ${traceCheck}: ${traceNow}`);
}

function gh(args) {
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));
}

// One request for the pull request: its state and the dates of its last
// promotion and description edit, which `gh pr view` does not expose.
const pullQuery = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      state mergeable isDraft headRefOid headRefName createdAt lastEditedAt
      timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) { nodes { ... on ReadyForReviewEvent { createdAt } } }
    }
  }
}`;

export function snapshot(repository, number, read = gh) {
  const [owner, name] = repository.split('/');
  const pr = read(['api', 'graphql', '-f', `query=${pullQuery}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `number=${number}`]).data.repository.pullRequest;
  const head = pr.headRefOid;
  const runs = read(['api', `repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${head}&event=pull_request&per_page=1`]).total_count;
  const checks = read(['api', `repos/${repository}/commits/${head}/check-runs?per_page=100`]).check_runs
    .map(({ id, name, status, conclusion, started_at, pull_requests }) => ({ id, name, status, conclusion, startedAt: started_at, pulls: (pull_requests ?? []).map(pull => pull.number) }));
  const changedAt = lastChange({ createdAt: pr.createdAt, lastEditedAt: pr.lastEditedAt, readyAt: pr.timelineItems?.nodes?.[0]?.createdAt });
  return { number, state: pr.state, mergeable: pr.mergeable, draft: pr.isDraft, changedAt, head, branch: pr.headRefName, runs, checks };
}

// The local HEAD, when this checkout is on the pull request's branch.
function localHead(branch) {
  try {
    const git = args => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return git(['rev-parse', '--abbrev-ref', 'HEAD']) === branch ? git(['rev-parse', 'HEAD']) : null;
  } catch {
    return null;
  }
}

function option(args, name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  const value = Number(args[index + 1]);
  if (!(value > 0 && value <= 120)) throw new Error(`${name} takes a number of minutes between 0 and 120`);
  return value;
}

// The one polling loop. Its clock, pause and reads are parameters so that the
// test replays whole waits offline; the command line uses the real ones.
export async function main(args, { read = snapshot, local = localHead, now = Date.now, pause = ms => new Promise(resolve => setTimeout(resolve, ms)), log = console.log } = {}) {
  const number = Number(args[0]);
  if (!Number.isInteger(number) || number < 1) throw new Error('Usage: npm run pr:wait -- <number> [--timeout <minutes>] [--start <minutes>]');
  const limits = { timeout: option(args, '--timeout', 40), start: option(args, '--start', 5) };
  const repository = process.env.GITHUB_REPOSITORY ?? 'getamourette/amourette-webapp';
  const began = now();
  let head = null;
  let headSeen = began;
  let subject = null;
  let subjectSeen = began;
  for (;;) {
    const seen = read(repository, number);
    limits.expected ??= local(seen.branch);
    if (seen.head !== head) { head = seen.head; headSeen = now(); }
    // The absence clock of the trace restarts when what it must judge changes;
    // the time limit, counted from the start of the command, never does.
    const judged = `${seen.head} ${seen.draft} ${seen.changedAt}`;
    if (judged !== subject) { subject = judged; subjectSeen = now(); }
    const minutes = since => (now() - since) / 60000;
    const verdict = judge(seen, { waited: minutes(began), sinceHead: minutes(headSeen), sinceTrace: minutes(subjectSeen) }, limits);
    log(`[${new Date(now()).toISOString().slice(11, 19)}] ${verdict.message}`);
    if (verdict.done) return verdict.ok ? 0 : 1;
    await pause(30000);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(code => process.exit(code), error => { console.error(error.message); process.exit(2); });
}
