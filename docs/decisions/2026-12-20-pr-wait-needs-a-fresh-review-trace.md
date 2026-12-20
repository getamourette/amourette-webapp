# `pr:wait` announces a mergeable pull request only on a fresh `Review trace`

**Date:** 2026-12-20 · **Issue:** #424

## Decision

1. `npm run pr:wait -- <N>` knows the three checks the `Required PR tests` ruleset
   requires: the two CI checks and `Review trace`. On a draft it waits for the two
   CI checks and says `CI checks passed`; the trace is named, never counted.
2. On a Ready pull request it says `All 3 required checks passed` only when a
   `Review trace` run attached to that pull request started strictly after its
   last change: the latest of its creation, its last promotion to Ready and the
   last edit of its description, all read from GitHub.
3. Ignore earlier runs, runs in the same second as the change and runs for
   another pull request. An undated result cannot establish a verdict. If it
   contradicts a fresh result, report `Review trace not confirmed` (exit 1).
   A pending trace without a start time also prevents a verdict. Give it the
   same start window as a missing trace (5 minutes by default). The command
   checks every 30 seconds.
4. Agents run the command again after `gh pr ready` and after any later edit of
   the description, and tell the founder a pull request can be merged only on the
   `All 3 required checks passed` line.

This completes, and does not replace, point 4 of
`2026-11-25-webkit-after-required-checks.md`, written when two checks were
required.

## Why

`Review trace` became a required check on 2026-11-27, but the command still
waited for two checks and announced "Both required checks passed". An agent could
hand a pull request to the founder while the third check was missing, running or
red.

Counting the newest listed run is not enough. The check reruns on every push,
edit, promotion and return to draft, and a draft always passes. Right after
`gh pr ready` the only run listed is the draft's green one: reading it announces
a review nobody checked. Right after a corrected card the only run listed is the
earlier refusal: reading it reports a failure already fixed. Run ids do not help,
because the workflow lets runs coexist and each reads the pull request live.

The start date does: a run reads the pull request after it starts, so a run that
started after the last change read the current card and state, whatever event
triggered it. The dates come from the requests the command already made, so the
proof costs no extra polling and no new loop.

## Not changed

The ruleset, the workflows, the hosted reviewer and its 15 minute limit, the
`--as-ready` pre-checks before promotion, and the approval needed for any long
rerun.

## Limits

- A read-only sample from #694 on 2026-12-20 showed the last edit and
  promotion times. All five trace runs named that PR. Replaying those fields
  offline confirmed that only one run started after promotion. This does not
  establish that every edit updates `lastEditedAt` or that every check lists
  its pull request. An unrecorded edit could leave an older result eligible.
- A run that starts in the same second as the change stays unconfirmed.
- A review or comment added or deleted after the last run does not rerun the
  check, as before.
