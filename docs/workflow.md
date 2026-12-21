# How we work

This is the human guide to how Aymane and Marwane run Amourette day to day: where
work is tracked, how it is labelled, and how a task travels from an idea to merged
code. It is meant to be read once, start to finish, and then kept nearby.

The short version: **the GitHub Project board is the single source of truth for
remaining work, and it is always current.** If a piece of work is not on the board,
it does not exist as far as the team is concerned. Everything below serves that one
rule.

- **Board:** https://github.com/orgs/getamourette/projects/1 (`Amourette`, org
  `getamourette`).
- **The engineering contract** (invariants, stack, conventions) lives in `AGENTS.md`.
  `CLAUDE.md` just imports it, so Claude Code and Codex share the exact same rules.
- **Decisions** get logged one file each in `docs/decisions/`
  (`YYYY-MM-DD-short-slug.md`; `docs/decisions.md` is the frozen archive); the **narrative roadmap** is
  `docs/roadmap.md` and points at the board rather than duplicating its task list.

---

## The board is the source of truth

We are two founders coding across a ~6h Paris/New-York gap, with two different agents
(Claude Code and Codex). The only way that does not fork into two private backlogs is
to have one place that is unambiguously current. That place is the board.

What keeps it current, in practice:

- **New issues auto-add** to the board in `Inbox`, so code work lands there without
  anyone remembering to.
- **The `/task` skill** puts everything else on the board (ideas, questions, ops) in
  one step, so there is no friction excuse to keep a task in your head.
- **`/standup` reads the board** at the start of every session, so you are always
  looking at the live state before you touch anything.
- **`/pick` moves the card** to `In progress` when you start a task: it grabs a `Ready`
  item, cuts the branch, and sets up its worktree, so the board reflects what you are
  actually building.
- **`/ship` moves the card** to `In review` only after the PR is marked Ready for
  review, and merging moves it to `Done` automatically. A preview/checkpoint push or
  draft PR stays `In progress`. The card follows the work instead of needing manual
  bookkeeping.
- **Personal to-do tools stay personal.** Marwane's Todoist (or anyone's) is private
  scratch that *feeds* the board. It is never authoritative for shared work — if it
  matters to the team, it goes on the board.

The board holds **everything shared, not just code**: bugs, features, design, infra,
and non-code ops (marketing, legal, business, venue outreach). A task with nowhere
else to live goes on the board with `Area: ops`. There is deliberately no second
place to look.

---

## The labels

Every item carries five fields. Two of them (`Kind` and `Area`) are fixed vocabularies
so that both founders and both agents label the same thing the same way.

### Status — where the item is in its life

Moves left to right. **Who moves the card matters**, so nobody wonders whether a card
is stale:

| Status | Meaning | Who moves it here |
|---|---|---|
| `Inbox` | Just captured, not triaged yet | GitHub (auto, on issue create) |
| `Ready` | Triaged and ready to be picked up | A human, at triage |
| `In progress` | Someone is actively building it | **`/pick`**, when it cuts the branch to start (not you, by hand) |
| `In review` | A non-draft PR is Ready for review | `/ship`, after GitHub confirms the PR is Ready |
| `Done` | Merged and shipped | GitHub (auto, when the PR's `Closes #N` fires) |
| `Backlog` | Real, but not to be done now — parked | A human, at triage |

Two things to note about the columns:

- **`Backlog` is deliberately the far-right column, out of the daily view.** It is not
  a step *between* `Inbox` and `Ready` — triage routes an item to `Ready` (do it soon)
  *or* `Backlog` (real, but not now). You park things there so they stop competing for
  attention every day; you go looking for them, they don't come to you.
- **You never drag a card to `In progress` yourself.** `/pick` cuts the branch *and*
  moves the card. The card follows the branch, not your memory.
- **A branch push or draft PR does not end active work.** It is a checkpoint for a
  Vercel preview, testing, or early feedback, so the card remains `In progress`.

### Kind — the nature of the work

- **`bug`** — something is broken or regressed.
- **`feature`** — a new user-facing capability.
- **`design`** — visual / DA / UX work.
- **`infra`** — technical work that is not a bug: a migration, CI, realtime plumbing,
  tooling.
- **`question`** — not yet decided, not yet actionable. Lives on the board so it is
  shared, not carried in one head (see below).
- **`chore`** — maintenance: tests, docs, dependency bumps, config, security
  hardening, cleanup.

### Area — where the work lives

- **`landing`** — pre-venue pages (`/`).
- **`onboarding`** — profile creation and editing.
- **`room`** — the live feed and presence.
- **`match-chat`** — the match reveal and chat.
- **`safety`** — user report / block / moderation.
- **`admin`** — founder tooling under `/admin`.
- **`design-system`** — DA, tokens, fonts, brand, shared visual components.
- **`platform`** — infra / devops / Supabase / DB / auth / Vercel / CI / i18n.
- **`ops`** — non-code work: marketing, legal, business, venue outreach.

**`Kind` and `Area` combine.** A broken profile editor is `Kind: bug` + `Area:
onboarding`. A security audit is `Kind: chore` + `Area: platform`. Read `Kind` as
"what sort of work" and `Area` as "which part of the product".

### Assignee — who takes it

The native GitHub **`Assignee`** (`Marwane` or `Aymane`), so each person's avatar shows
on the card and it works on both issues and draft items. Ownership is **per-item, not
per-area** — `Area` is only a filter, it does not assign anyone. An unassigned item is
grabbable; the person who picks it up assigns themselves.

### Priority — how urgent

`P0` (drop everything) / `P1` (soon) / `P2` (eventually). Left unset until someone
decides it matters; not every item needs a priority.

---

## The five skills

You drive the workflow with five shared skills. They work identically
under Claude Code and Codex — say the slash command to either agent.

- **`/task`** — *capture*. Give it a title; it infers `Kind`/`Area`/`Assignee`/`Priority`
  from what you said, decides whether it should be a real issue (actionable, will get a
  branch) or a draft item (a question/idea/op), creates it, and sets the fields. You
  can also hand it the full spec explicitly. This is how anything gets onto the board.
- **`/standup`** — *start of session*. Read-only briefing: what merged into `main`,
  new decisions, active branches, **the other founder's Ready-for-review PRs waiting
  on you**, draft PRs shown separately as active WIP, and the remaining board work
  sorted so yours is on top. It ends by offering to clean up local branches only when
  an exact-head PR is merged and the linked board item is no longer active. Run it
  every time you sit down.
- **`/pick`** — *start of a task*. Give it a task (or let it list your pickable
  `Ready` items). It converts a draft to a real issue if needed, moves the card to
  `In progress`, assigns it to you, and cuts a `feature/…`/`fix/…` branch in its own
  **worktree** (created with `.env.local` and deps, or reused if it exists). It ends by
  handing you a ready-to-run command that launches a fresh agent briefed with the task.
  That agent reads the issue, then waits for you to discuss the approach (or enter plan
  mode) — it does not start building on its own. `/pick` never writes code; it only sets
  the stage.
- **`/ship`** — *end of completed work*. Updates docs if the session produced a
  decision, runs proportionate local checks, then commits and pushes for the scoped hosted gate,
  opens or updates the PR with `Closes #N` and the founder card that opens its
  description, marks it **Ready for review**, then moves
  the card to `In review`. Contextual requests to push for a Vercel preview,
  checkpoint, or draft PR use the same skill's WIP path: they push with proportionate
  checks, optionally create/update a draft PR, and leave the card `In progress`.
  It never merges and never deletes branches — those stay human.
- **`/qa`** — *repeatable preview testing*. Resolves the stable Vercel branch alias,
  suggests `test-crowded`, `test-empty`, or `test-waiting` from the branch diff, verifies
  all shared fixtures, detects the current preview's anonymous tester from a new Supabase
  check-in, and prepares guarded match/message/presence scenarios. It never resets shared
  data without explicit confirmation and never ships, merges, or applies migrations.

---

## The life of a task

```
CAPTURE → TRIAGE → START → WORK → SHIP → REVIEW → MERGE → CLEANUP
```

1. **Capture** — `/task` (or a new GitHub issue) lands the item in `Inbox`.
2. **Triage** — set `Kind`/`Area`/`Assignee`/`Priority` and move it to `Ready` (on the fly
   or at the weekly). This is a human decision.
3. **Start** — `/standup` first: clear the other founder's ready PRs. Then `/pick`:
   it grabs a `Ready` item, cuts a `feature/…` or `fix/…` branch from an up-to-date
   `main` in its own worktree, and moves the card to `In progress` for you.
4. **Work** — build it on the branch.
5. **Preview/checkpoint when needed** — ask to push for Vercel, checkpoint, or open a
   draft PR. The branch becomes testable and shareable, but the work and card remain
   `In progress`; a draft PR must not be merged.
6. **Ship** — `/ship`: log any decision as a new file in `docs/decisions/`, pass the final gate,
   push, open or update the PR with `Closes #N` and its founder card (see "Proof and
   the founder card" below), and mark it Ready for review. Only
   after GitHub confirms that state does the card go to `In review`.
7. **Review** — the other founder reads the PR when required or available (see the
   merge rule below).
8. **Merge** — the founder clicks **Merge when ready**; the merge queue squash-merges
   the PR once it passes on the latest `main`. `Closes #N` fires, so the card auto-moves to `Done`.
9. **Cleanup** — `/standup` in a later session offers to delete the merged branch
   after proving that a merged PR used that exact branch and the board no longer says
   `In progress`.

### Input development and review checklist (#77)

For every added or changed form field, API/RPC argument, URL, file, browser-storage
record or realtime value:

- Update the maintained contract at the top of
  [`input-validation-audit.md`](reports/input-validation-audit.md). Its dated
  inventory is historical evidence, not a second current specification.
- Specify the runtime type, required/null/empty behavior, allowed values, bounds
  and units. State trimming, casing, Unicode normalization and raw payload caps.
- Validate untrusted values before casting or making effects. Check objects,
  arrays, identifiers and commands even when TypeScript says they are typed.
- Defaults must still be valid at submission time. Mirror server timing rules (such as
  "not in the past") in the client before the request, and map the server refusal to
  the same field message.
- Match UI feedback to submission rules. Do not truncate persisted content or use
  UTF-16 `maxLength` as the approved code-point limit. Preserve a rejected draft.
- Enforce durable invariants in PostgreSQL, covering direct writes as well as RPCs.
  Validation must preserve authorization, side-effect ordering and existing grants.
  Bound streams before JSON/multipart parsing; MIME metadata alone is not image
  validation. Passwords and opaque tokens must not inherit ordinary text trimming.
- Inspect remote schema/grants and existing-data compatibility before tightening
  constraints. Prepare migration files and reconcile types selectively when another
  branch has deployed schema changes. Do not apply shared changes without the
  founder's explicit approval of the concrete result.
- Add meaningful min/max and rejected-input tests, including Unicode, whitespace,
  null and malformed values. Use a no-side-effect assertion for mutating commands.
  `test:validation` runs through `test:logic`; HTTP regressions run with Playwright.
- Document intentional exceptions, dependencies, historical-data remediation and
  unverified Auth/Storage/provider/preview behavior. Passing isolated SQL does not
  prove deployed Supabase RLS, Auth policy or the actual upload transport.

The PR template's Proof section asks for this evidence. Neither the template nor contract tests
automatically discover new fields: the author and reviewer own that inventory.

### UI verification gate

For any user-facing UI change, automated checks and visual verification answer different
questions. Lint and build catch code and compilation failures. Targeted unit tests cover
isolated logic. Playwright drives a real browser and should cover important journeys and
state transitions. None of them decides whether a new visual treatment feels intentional,
so the rendered preview must also be inspected at the viewport where the feature is used.

Before a UI PR becomes Ready for review:

- exercise the relevant resting, loading, empty, success, and error states;
- exercise interaction transitions, including focus, blur, keyboard opening, dismissal,
  back navigation, and post-submit state when they apply;
- try representative short, long, and localized content, checking wrapping and touch
  targets rather than only the happy-path copy;
- check the narrowest supported mobile viewport for clipping, horizontal overflow,
  overlays, safe-area behavior, and controls stranded by the software keyboard;
- add a new screen, or a new text state of a screen, to the text overflow sweep in
  the same pull request ("Text overflow sweep" below);
- check keyboard navigation, visible focus, reduced motion, and accessible names;
- enumerate the data variants that change what a screen shows (for example walk-in versus
  reservation night, before versus after opening, test versus real venue) and exercise each;
  a control hidden by a rule must say why it is absent;
- after a confirmed action, check the resulting screen, not only the command: the new state
  appears without a stale or duplicated control, and toggles or filters do not move when the
  content they reveal appears;
- in a list of per-row actions, a click repeated at the same spot must not reach a different
  action or row: keep each action in a fixed slot (disable the current state rather than
  swapping buttons), keep row height stable across states, show feedback in a reserved slot
  of the row, and never remount the list on window focus. Cover it with a coordinate click
  repeated after the action and a window `focus` event before a click (#404,
  `tests/admin/reservation-operations.spec.ts`);
- on phones, keep form controls at 16 px or more (iOS zooms on smaller focused fields) and
  reset native date and time inputs so they honor their container width;
- run the existing targeted Playwright journey when the changed surface has one, and add
  a behavioral assertion when the change introduces a new interaction state;
- a control that a background refresh can disable must either show it or hold the gesture,
  never drop the tap. Playwright's `click()` waits for an enabled control and hides this:
  cover it with a tap dispatched during a held refresh (see
  `tests/room/consent-revalidation.spec.ts`);
- a background refresh (timer, `online`, `visibilitychange`) must not repaint a screen while
  a submission is in progress: its answer can swap the form for another state just before the
  next page opens (#438). Cover it by holding the submission, letting a refresh answer, and
  recording every DOM change until the next page (see the Stripe hand-off test in
  `tests/reservations/booking.spec.ts`);
- when you change or remove user-visible copy, search all of `tests/` for the old text,
  including the DB-backed moderation and admin specs that mocked local runs skip, and point
  the assertions at the dictionary instead of a literal (#339);
- a fast navigation must not flash an intermediate loading screen: show loading copy only
  once the wait is noticeable (#339);
- before asking a founder to test, walk the same checklist yourself on the deployed preview
  at the target viewport (a real browser signed in as a founder when the surface needs it),
  and hand the founder only what needs a physical device or a product judgment;
- inspect the deployed Vercel preview visually on the target viewport. A screenshot or
  browser automation run may support this, but first-time visual quality still needs
  human or agent visual judgment rather than a passing geometry assertion alone.

If the environment cannot launch the required browser or the preview cannot be inspected,
record that limitation in the handoff and leave the PR as draft. Push a WIP preview early
when device behavior or visual direction is uncertain, so feedback happens before the
final-delivery gate rather than after it.

### Proof and the founder card (#419)

The founder reviews from T3 Code, mostly on a phone, and is the bottleneck. A pull
request must tell him in 30 seconds what changes, what proves it and what he has to
do. `AGENTS.md`, "Proof by change type", says what counts as proof for each kind of
change. This section says how it is presented.

**The founder card.** Every pull request description opens with these five lines,
before anything else, always in this order. Use plain bold labels and short
sentences: no table, no HTML, so it reads the same on GitHub and in the T3 Code pull
request panel.

```markdown
**What changes:** One sentence, from the user's side.

**Proof:** CI green on the latest commit (targeted scope, browser tests ran): <run link>. Captures below.

**Review:** Hosted reviewer: 2 remarks, both fixed.

**Risk:** Fast lane. No migration.

**Your action:** Nothing, click Merge when ready.
```

- **What changes** describes the effect, not the files. A participant, a venue or
  the founder is the subject.
- **Proof** reports the real CI result on the latest commit: the scope (docs, copy,
  targeted or full) and whether browser tests really ran. A green check name is not
  enough: on a docs or copy scope, say that no browser test ran. Link the run.
- **Review** says who reviewed and the verdict, and starts with one of three
  fixed openings: `Hosted reviewer:`, `Local fallback (<why the hosted one did not
  come>):` or `None: <reason>`. Then the count of remarks and what became of them,
  or `no blocking remark`. A disagreement that remains after two rounds is written
  here for the founder to decide. On a draft not yet reviewed, write `Pending`.
  See "Automatic review" below.
- **Risk** opens with the review lane, `Fast lane.` or `Sensitive lane (<reasons>).`,
  as printed by `node scripts/review-lane.mjs --local` once the work is committed
  (see "Review lanes" below), then says whether there is a migration. An agent may
  write `Sensitive lane` for a change the script calls fast (a product invariant it
  cannot see from the paths), never the reverse.
- **Your action** is one of two things. `Nothing, click Merge when ready` when the checks are
  green on the latest commit and nothing needs a physical device or a product
  judgment. Otherwise `To test`, followed by this block, in this fixed format:

```markdown
**Your action:** To test

Preview: https://<branch alias>.vercel.app/<page to open>

1. At most four numbered steps.
2. Each step is one gesture.

You should see: what proves it works.
```

**The failing case.** `AGENTS.md`, "Prove the failing case too", is the rule. It
shows in two places. The `Proof` section carries a `Failing case` line: what was
seen failing, or why the rule does not apply (exempt kind, or no check and no
failure path in the change). A failure mode that could not be provoked is named on
the Risk line of the card, with the reason.

On a draft, write `Nothing yet, still a draft` unless a test is wanted now. Ask the
founder to test only what needs a physical device or a product judgment; the agent
walks everything else itself (see the UI verification gate above).

After the card come the captures, then `Problem`, `Change`, `Scope` (what is
deliberately not touched), `Proof` (the detail behind the card line) and
`Not verified`. `.github/pull_request_template.md` carries this layout. Never name
an AI assistant or model.

**The preview link.** Give the stable branch alias printed by `npm run preview:qr`,
followed by the path of the page to open, so one tap lands on the right screen. For
a venue journey also embed the QR as an image, for the case where the pull request
is read on a computer and tested on a phone:
`npx qrcode -o <captures folder>/preview-qr.png "<venue URL>"`, then publish it with
the captures.

**What the founder sees when he taps a preview link.** Every `*.vercel.app` address
of the project is behind Vercel Authentication (only the custom production domain is
public). A browser that is not signed in is redirected to the "Log in to Vercel"
page. He signs in there once, with a Vercel account that is a member of the team
that owns the project; Vercel then returns him to the page he asked for and that
browser stays signed in for the following links. An account that is not a member
gets an access request page instead of the preview. Two things follow:

- A `To test` block is only usable from a browser signed in to that team. When the
  founder says he cannot open previews, the agent's captures are the proof and the
  gap is written under `Not verified`.
- The repository is public. Never paste a protection-bypass secret or a Vercel
  shareable link in a pull request, an issue or a commit: it would open every
  preview, which runs on the development database, to anyone.

**Captures visible in the pull request.** Captures are embedded as images in the
description, never left as files to download or as a CI artifact. Take them with a
real browser at the mobile viewport (390 px wide, device scale factor 1 so they
display at phone size), in French and English, with speaking file names such as
`room-empty-fr.png`. One capture is one screen: never a full-page capture, because
the T3 Code panel shrinks a tall image until it is unreadable. Scroll and take a
second capture instead. The repository is public: captures show fixture data only,
never a real person, an email address or a secret.

GitHub has no API to attach an image to a description, so an agent publishes the
files itself on a Git reference outside the branches, one per pull request. Nothing
is added to the working branch or to `main`, the reference does not appear in the
branch list, and it triggers neither CI nor a Vercel deployment:

```bash
# <folder> is outside the repository and holds only this pull request's captures.
export GIT_INDEX_FILE="$(mktemp -u)"
git --work-tree=<folder> add -A .
commit=$(git commit-tree "$(git write-tree)" -m "chore: captures for pull request <N>")
unset GIT_INDEX_FILE
# The guard matters: with an empty $commit this push would delete the reference.
[ -n "$commit" ] && git push --force origin "$commit:refs/pr-evidence/<N>"
echo "https://raw.githubusercontent.com/getamourette/amourette-webapp/$commit/<file>.png"
```

Present captures as pairs, right after the card. The founder compares, so he must
never scroll between a "before" and its "after":

- one pair per screen and per language, under a level 3 title that names the screen
  and the language;
- a two-column table, `BEFORE` on the left and `AFTER` on the right, in bold capitals
  in the header, always in that order;
- never all the "before" captures followed by all the "after" captures;
- a new screen has no "before": write `new` in the left cell, never leave it empty.
- a screen that needs several captures (top, then bottom) adds rows to the same
  table, in reading order.

At phone width GitHub shrinks each capture of a pair to about 140 px: enough to
compare layout and length at a glance; opening the image shows it full size. Keep
the pair anyway: comparing matters more than reading every word in place.

```markdown
### Confirmation mail, FR

| **BEFORE** | **AFTER** |
| --- | --- |
| ![Confirmation mail, FR, before](https://raw.githubusercontent.com/getamourette/amourette-webapp/<commit>/confirmation-mail-fr-before.png) | ![Confirmation mail, FR, after](https://raw.githubusercontent.com/getamourette/amourette-webapp/<commit>/confirmation-mail-fr-after.png) |

### Empty room, EN

| **BEFORE** | **AFTER** |
| --- | --- |
| new | ![Empty room, EN](https://raw.githubusercontent.com/getamourette/amourette-webapp/<commit>/room-empty-en.png) |
```

**Motion needs an animated pair.** When the change is about movement (animation,
transition, flash, loading state, scroll, reveal), a still cannot show it. The pair
is then two animated GIFs in the same `BEFORE` / `AFTER` table, published with the
captures on `refs/pr-evidence/<N>`:

- Record each side with the browser test itself, at the mobile viewport: a
  Playwright context with `recordVideo: { dir, size: { width: 390, height: 844 } }`
  writes a `.webm` when the context closes. Record "before" on `main` (or with the
  cause put back) and "after" on the branch, same gesture, same length, a few
  seconds around the movement.
- Convert each to a GIF:
  `ffmpeg -i before.webm -vf "fps=12,split[a][b];[a]palettegen[p];[b][p]paletteuse" <screen>-<language>-before.gif`.
  Twelve frames per second shows a change that lasts about 100 ms or more.
- GitHub plays a GIF given as an image address. It does not play a video given as
  an address: an `.mp4` or `.webm` from `raw.githubusercontent.com` becomes a broken
  image or a plain link, and a `<video>` tag is removed (checked 2026-11-23 on
  #471). Only a video dragged into the web editor plays, which an agent cannot do.
- The founder reads in T3 Code: embed the original `.webm` or `.mp4` in the thread
  message that presents the pull request, with Markdown image syntax and the
  file's absolute path. It is sharper than the GIF and can be paused.
- If the movement cannot be recorded honestly (too brief for the frame rate, only
  on a real device, a timing the test has to fake), say so on the Risk line of the
  card. Never present a staged or slowed recording as the real thing.

The address contains the commit, so a capture cannot change silently. When captures
are redone, publish all of them again and replace every address in the description
with the new commit. After editing the description, read it back and confirm each
image address answers `200` with an image content type. This works because the
repository is public; if it becomes private, these addresses stop loading outside
GitHub and the method must be revisited.

### Automatic review (#421)

No pull request reaches the founder unread. The rule is in `AGENTS.md`, "Automatic
review"; the steps are in the `ship` skill; this section holds the detail.

**It is attached to the pull request.** Nothing depends on how the session was
started. Every agent posts on GitHub under the founder's account, so the request
below works the same from a T3 Code thread, a session opened by hand, an unattended
thread, or either provider. A session that skips the skill is caught by the check.

**The hosted reviewer** is Codex code review on GitHub, included in the founder's
ChatGPT subscription. It is enabled once per repository at
https://chatgpt.com/settings/code-review (the founder's gesture). What its
documentation states (https://learn.chatgpt.com/docs/third-party/github and
`/docs/pricing`, read 2026-11-23):

- It reviews when a pull request comment mentions `@codex review`, reacts with 👀,
  then posts a standard GitHub review. With **Automatic review** on, it also
  reviews without a comment, at the moment set by **Review trigger**.
- It reads `AGENTS.md` and follows the `## Code Review Rules` section, root file
  plus the closest nested one. On GitHub it flags only P0 and P1 issues. A one-off
  focus can follow the mention: `@codex review for issues in the migration`.
- Its quota is its own: "Code Review usage applies only when Codex runs reviews
  through GitHub". It is not the quota of Codex sessions, so one can be exhausted
  while the other still works. The remaining amount shows at
  https://chatgpt.com/codex/settings/usage.

Observed on #448 (2026-11-23), where the documentation is silent:

- A `@codex review` comment works on a draft. It reacted with 👀 after 16 seconds
  and posted its review 90 seconds after the request, as
  `chatgpt-codex-connector[bot]`, with one inline comment per remark.
- It keeps one status comment on the pull request, created when the review starts
  ("Running", then "Completed"). That comment is not a verdict while it runs.
- Its own text states the triggers: a pull request opened for review, a draft
  marked Ready, and the comment. A pull request opened as a draft is therefore not
  reviewed automatically until it is marked Ready. It reacts with 👍 instead of
  commenting when it finds nothing.
- It cited `AGENTS.md` in its remark, so it does read the rules.

Still unknown, so never relied on: what it does when its quota is exhausted (users
report a usage-limit comment, and also complete silence) and whether it reviews
again on each push. The time limit below makes both harmless.

**Request and time limit.** When the two CI checks are green on the head commit
and the pull request is still a draft, comment `@codex review` once. The hosted
review will not come when the reviewer answers with a usage-limit or setup
message, or when 15 minutes pass after the request without a review from
`chatgpt-codex-connector[bot]`. Then run the local fallback; never wait longer. Its review took 90 seconds when
measured, so the limit is generous on purpose.

**Local fallback.** An independent review by a fresh-context reviewer that
receives only the diff against `main` and the `Code Review Rules`, never the
authoring conversation. Use whichever provider still has quota, the other one than
the author's when both do: `codex review --base origin/main` (it reads the rules
itself; `--base` cannot be combined with instructions), a new non-interactive
session (`claude -p "<instructions>"`), or a subagent started without the
conversation. Post its result as a pull request comment whose first
line is `<!-- review-trace: local -->`, followed by why the hosted reviewer did not
come, the reviewed commit and the remarks. Never name an assistant or model in it.
The comment counts only when posted by a member or collaborator of the repository.

**Settling remarks.** For each remark: fix it when it is real, otherwise reply in
its thread with the reason it is dismissed. After the fixes are pushed and green,
request one second review the same way. There is no third request: what remains
open after round two goes on the Review line. New behavior pushed after the review
starts over.

**The check.** `Review trace` (`.github/workflows/review-trace.yml`,
`scripts/review-trace.mjs`) runs when a pull request is opened, pushed, edited,
marked Ready or converted to draft. On a draft it only reports. On a Ready pull
request it fails unless the Review line opens with `Hosted reviewer` and the hosted
reviewer left a review, or opens with `Local fallback` and the marked comment
exists. `None: <reason>` passes with a warning, so the absence is visible, never
silent. Run it locally with `node scripts/review-trace.mjs <number>`; add
`--as-ready` to judge a draft before promoting it.

Two limits are accepted. The check proves that a review happened, not that it
covers the latest commit: the commits that settle the last round of remarks are by
design not reviewed again. When the head commit is newer than the last review it
passes with a warning that says so, and the Review line and the local comment name
what was reviewed. And it reruns on pull request events, not when a review or a comment is
added or deleted later; the card is always written last, which reruns it.

It is a required check of the `Required PR tests` ruleset since 2026-11-27
(#375): a Ready pull request without a traced review or with a wrong lane cannot
enter the merge queue. In the queue it reports an empty pass, since the pull request
was already judged.

### Review lanes (#422)

Not every pull request deserves the same attention. A sentence change and a payment
webhook used to wait for the founder with the same weight. Each pull request is
now in one of two lanes, computed from its changed files by
`scripts/review-lane.mjs`, and announced at the start of the card's Risk line.

**Fast lane.** Copy, ordinary documentation, or a small interface or logic fix in
application code (`app/`, `components/`, `emails/`, `lib/`) outside the sensitive
areas, with its proof. The founder reads the card and the proof on the phone and
clicks **Merge when ready**, without opening the diff.

**Sensitive lane.** The founder reads the change for real. Any one of these puts the
whole pull request there, and the reason is written in brackets:

| Reason | Paths |
|---|---|
| database | `supabase/`, any `.sql` file, `lib/database.types.ts` |
| agent rules | `AGENTS.md`, `CLAUDE.md`, `docs/workflow.md`, `.claude/`, `.codex/` |
| CI | `.github/` |
| CI or database tooling | `scripts/` except the `scripts/test-*` logic tests |
| dependencies or configuration | every root file but `README.md` (`package.json`, `proxy.ts`, `next.config.ts`, …) |
| auth or session | `lib/auth.ts`, `lib/supabase.ts`, `lib/guest-session.ts`, `lib/venue-session.ts`, `lib/admin-password-recovery.ts`, `lib/security-headers.ts` |
| server code | `app/api/`, `lib/server/`, every Route Handler under `app/` (a `route.js`, `route.jsx`, `route.ts` or `route.tsx` file, such as `app/carte/route.ts` and `app/reserver/route.ts`) |
| reservations and payments | `app/events/`, `app/reservations/`, `app/reservation-terms/`, `app/preview/`, `components/booking/`, `components/ReservationQr.tsx`, `emails/Reservation*`, `lib/launch-*`, `lib/booking*`, `lib/free-cancellation.ts`, `lib/cancellation-*`, `lib/reservation-configuration.ts` |
| legal or production policy | `docs/launch-reservation-policy.md`, `docs/production-cutover.md`, `lib/legal-content.ts`, `lib/privacy-policy.ts` |
| test removed | a deleted `tests/**/*.spec.ts` or `scripts/test-*` file, or one renamed out of the suite |
| test disabled | an added line with `test.skip(`, `test.fixme(`, `test.only(` (or `it.`, `describe.`) in a test file |
| more than 400 changed lines of application code | lines added and removed under `app/`, `components/`, `emails/` and `lib/`; tests and docs do not count |
| unclassified path | any path outside the folders above, such as a new top-level folder |

The lists are deliberately coarse: a false "sensitive" costs the founder a read, a
false "fast" skips a read that was needed. When a new sensitive area appears, add it to
`scripts/review-lane.mjs`, its test and this table in the same pull request. The
product invariants (likes, matches, presence) live mostly in SQL, which is already
sensitive; an agent that touches one in application code writes `Sensitive lane
(product invariant)` itself.

**The check.** The second step of `Review trace` runs `node scripts/review-lane.mjs
<N>`, from the pull request's file list on GitHub. On a draft it only reports the
lane. On a Ready pull request it fails when the Risk line announces no lane, or
announces the fast lane for files the script calls sensitive. Run it locally on the
pull request with `--as-ready`, or on the committed branch with `--local`. It reads
GitHub's patch of each test file to see a disabled test; GitHub omits the patch of
a very large file, so a skip buried in one is missed (the hosted review remains).

**The preview link** for manual testing is the one the Vercel bot posts on every
pull request; a card that asks for a test also carries it (see above).

**What stays with the founder.** Every merge is still the founder's click on
**Merge when ready**. `Review trace` is a required check since 2026-11-27 (#375).
Letting a robot enable auto-merge for fast-lane pull requests stays a proposal the
founder decides (`docs/decisions/2026-11-25-review-lanes.md`).

### Dependencies and code scanning (#375)

The repository is public, so GitHub scans it for free. Secret scanning and push
protection refuse a push that contains a known key format; Dependabot alerts list
vulnerable dependencies in the Security tab; private vulnerability reporting lets an
outsider report a flaw without a public issue.

- **Dependabot** (`.github/dependabot.yml`) opens at most one npm pull request, which
  groups every security update, and one GitHub Actions pull request a month. No npm
  version updates: an upgrade is a deliberate change (`AGENTS.md`, "Proof by change
  type"). Its branches get no Vercel preview.
- **A Dependabot pull request is never merged as it is.** An agent takes it over like
  any dependency upgrade: `npm audit` before and after, the release notes of every
  version crossed, the full suite, the founder card and the review, or closes it with
  the reason. Pushing to its branch stops Dependabot rebasing it.
- **CodeQL** (`.github/workflows/codeql.yml`) analyses the TypeScript and the
  workflows in one job on pull requests that touch code, on `main` and every Monday.
  It is not required and skips the merge queue. A new alert shows as an annotation on
  the pull request and fails GitHub's `CodeQL` results check: fix it, or dismiss it in
  the Security tab with the reason. It never holds a merge.
- **`CODEOWNERS`** requests the founder's review on `.github/` and
  `supabase/migrations/`; the review is not enforced
  (`docs/decisions/2026-11-25-repository-scanning.md`).

### Automated testing (#45)

Browser specs stub the backend strictly: an RPC the page did not call before
throws `Unexpected RPC` or `Unexpected backend request` in every other spec that
renders that page. When a change makes a page call a new RPC, add it to every
stub that already answers its neighbour (`grep -rln <neighbour RPC> tests`) and
run those specs locally, not only the spec written for the change (#561).


#### Unified-review isolated layout and integration checks (#294)

For data-free visual work, `npm run preview:profile-review` renders
the prepared admin and participant views on loopback at
`http://127.0.0.1:3101/admin/profile-review-layout` and
`http://127.0.0.1:3101/profile/review-layout`. The runner temporarily creates
development-only routes, refuses existing route directories and removes only its
own unchanged files on normal exit or SIGINT/SIGTERM. Stop with Ctrl+C. Normal
exit also restores the pre-preview development route types and `next-env.d.ts`.
Hard termination can leave those generated routes; inspect their exact generated
contents before removing them. Never overwrite another preview or real route.

The fixtures use in-memory actions and a fake loopback Supabase URL, with the
service key and external photo-review/email credentials disabled. They are not
connected to live moderation, notifications or shared data. The dedicated
`tests/admin/profile-review-layout.spec.ts` starts and stops this runner and covers
approval/correction advancement, counts, venue isolation, stale/uncertain saves,
resubmission comparison and EN/FR/ES participant readiness at 320px. Logic checks
run through `test:admin-review`, including the actual prepared #294 migration on
an isolated PGlite Auth/RLS substrate. `tests/profile/unified-profile-review-ui.spec.ts`
exercises the mounted screens with controlled RPCs; the real shared-schema journey
is `tests/moderation/unified-profile-review.spec.ts`. Neither test applies migrations.
The #294 behavioral cutover was authorized and applied as remote version
`20261003212714`; MCP types/grants and security advisors were checked. Missing
#294 RPCs in another environment keep the existing #236 moderation screens
available; this fallback does not validate the new lifecycle. Historical photo
requests without saved reasons retain their hold and display an explicit
unavailable-reason marker; new requests still require preset reasons.
Local layout evidence does not replace real
authorization, atomic workflow tests, hosted checks or Vercel/device inspection.

Use Node `22.22.1` (`nvm use`, or your version manager's equivalent) and `npm ci`.
The lockfile supplies the Playwright version; install its matching Chromium once:

```bash
npx playwright install --with-deps chromium
npm run test:logic
npm run test:e2e
```

**Adding a logic test needs no `package.json` change.** `test:logic` runs
`scripts/run-logic-tests.mjs`, which finds every `scripts/test-*.mjs`, `.mts` or `.ts`
file and runs each one in name order with `node --experimental-strip-types`. A file
fails the run by exiting non-zero (a thrown assertion is enough); the runner still runs
the others and lists every failure at the end. To add a fast test, create
`scripts/test-<subject>.<ext>`; `npm run test:logic -- --list` shows what will run.
A script that needs a real database, a deployed service or secrets, or a module that
only such a script imports, goes in the runner's `integration` list with the reason
and gets its own npm command; the runner fails if that list names a missing file. Per-test
npm commands such as `test:validation` remain for focused local runs and for the docs
that cite them, but a test no longer needs one to run in the gate.

`test:validation`, one of these groups, executes text/email/file/request rules and the actual #77 SQL migrations in an
ephemeral PGlite database; it never connects to the shared project. Some are source-contract checks; these are weaker evidence than executing
behavior. Extend behavior assertions when changing the relevant code. The suite uses
Node assertions and does not need Supabase credentials or a running app.

`test:like-sql` runs #231's authorization/token/receipt migration in PGlite and
is included in `test:logic`. `test:like-concurrency` requires an **empty disposable
PostgreSQL 17 database** on loopback, with `LIKE_TEST_DATABASE_URL` (default
`postgres://postgres:test@127.0.0.1:55431/like_test`). It refuses remote hosts,
other major versions and an existing application schema. The URL names the
loopback address, the port, the user and the database, and nothing else: a URL
with a parameter is refused before any connection, because the driver lets
`?host=` replace the address (`scripts/test-replayed-database-guard.mjs`). The
server must hold no other database: the lock order cases (#674) replay every
migration in a scratch database they create on it and remove afterwards. The required
lint/logic/build CI job provides a fresh `postgres:17` service and executes it.
It creates a minimal Supabase/Auth substrate, installs real existing function
bodies and the discovery/like migrations, then uses separate connections and
`pg_blocking_pids()` barriers to verify transaction ordering. Its venue deletion
fixture retains the production venue/night foreign keys and cascades: do not
remove them or replace the cascade assertion with a lock-only mock. Preserve their
historical creation order too (direct venue cascades precede scheduled nights),
and cover direct privileged DELETE as well as the admin RPC. The fast SQL
gate also instruments discovery so unrelated-venue presences fail if they reach
the shared eligibility predicate, alongside presence/profile/photo authorization
assertions. No Docker/local Supabase stack is required for ordinary development;
never point this suite at the shared Supabase database. Local binaries/container
setup is optional.

`test:launch-guest` also executes #189's actual lifecycle-mail migration in PGlite.
It covers authoritative enqueueing, deduplication after message retention,
recipient correction, stale context/claims, suppression and encryption. The existing
HTTP gate exercises compiled EN/FR/ES templates and locally decodes inline QR
attachments through a fake Resend adapter, including identical replay after a lost
response. Four mail-specific separate-session races are included in the PostgreSQL
gate; `npm run test:launch-concurrency -- --mail-only` runs just those cases locally.
These checks send no real email and do not apply shared migrations.

`test:launch-reservations` runs #182's actual local migration in PGlite and is
part of `test:logic`. It covers private grants, guest secrets, active email,
capacity, cancellation/rebooking, financial history, time boundaries, waitlist,
arrival/no-show and refund leases. `test:night-reports` additionally loads it to
verify that the current report/lifecycle cleanup preserves booking obligations.
The existing `test:like-concurrency` PostgreSQL gate also runs booking races using
the same disposable service. For focused local work, `test:launch-concurrency`
uses `LAUNCH_TEST_DATABASE_URL` (default
`postgres://postgres:test@127.0.0.1:55438/launch_182`), refuses non-loopback hosts,
and creates a uniquely named disposable database under the local `postgres`
maintenance database. It requires PostgreSQL 17 and CREATEDB; it never clears an
existing schema or connects to Supabase. Its temporary databases remain for
inspection until the developer removes the disposable cluster. Test credentials
are local fixtures only. Provider/HTTP behavior and remote grants require later
founder-authorized migration application and integration checks.

`test:name-corrections` executes #229's migration against the same isolated
substrate and checks validation, grants, auxiliary-write guards, immutable requests,
receipts and existing-match notice semantics. It is part of `test:logic`.
`test:like-concurrency` also executes the name-correction races after its like cases,
reusing the same disposable PostgreSQL 17 service. The deterministic browser suite
`tests/profile/name-corrections-ui.spec.ts` uses mocked transport and no shared data;
`tests/moderation/name-corrections.spec.ts` requires the founder-approved migration
and owns its normal disposable Supabase fixtures. Never apply the migration to make
a browser run pass without explicit founder approval. After application, regenerate
types, run security advisors and inspect mobile profile/chat and desktop admin on
the branch's Vercel preview before Ready for review.

`test:text-moderation` executes #236's migration in PGlite, including
public redaction, exact approvals, API bypass refusals, independent restrictions,
metadata history and the current consent/normalizer integration. It is included
in `test:logic`. The existing disposable PostgreSQL 17 gate adds true races for
founder decisions, participant edits/cancellations and reciprocal likes.
Controlled browser coverage is `tests/profile/text-corrections-ui.spec.ts`;
`tests/moderation/text-corrections.spec.ts` uses real Supabase fixtures and must
wait for founder-authorized migration application. Never apply that migration
from a test. Shared application, regeneration/advisors, the full hosted gate and
Vercel inspection remain required before review readiness.

`test:participant-sync` executes #195's audience/revision migration in PGlite and
the client refresh coordinator with controlled timers; it runs in `test:logic`.
`test:like-concurrency` adds participant-notification races and 30/100-attendee
synthetic measurements in its disposable PostgreSQL 17 database. Controlled browser
coverage lives in `tests/profile/participant-sync-ui.spec.ts`; it uses no shared
fixtures. `tests/match-chat/participant-invalidation.spec.ts` verifies the real
private channel, remote block and unrelated-feed behavior after founder-approved
migration application. Never apply the migration just to pass that test. The
shared client/SQL scope requires the full hosted gate and relevant Vercel interaction
inspection before Ready for review.

For #231's coordinated cutover, obtain founder approval of the prepared migration
before remote application; then regenerate types and inspect security advisors.
That approval and both remote applications were completed on September 21; exact
versions and validation evidence are recorded in `docs/decisions.md` and PR #269.
Run the full hosted browser gate (including `like-authorization.spec.ts`) and
inspect refusal, lost-response recovery and match reveal/dismissal on the Vercel
preview at mobile width. Old clients must fail closed; never restore table-write
grants to make a stale deployment work.
The targeted lifecycle test must preserve established matches across temporary
closure while expecting unmatched likes to be invalidated. Require a fresh gesture
after re-entry; never update saved likes to accelerate a fixture's expiry.

`test:profile-edits` runs #230's cooldown migration against the existing isolated
SQL substrate and is included in `test:logic`. The existing PostgreSQL 17 gate
also covers concurrent profile edits, identical retries, stale versions, direct
writes, waits crossing expiry, likes, blocks and terminal cleanup. Browser
transport tests live in `tests/profile/preference-edits-ui.spec.ts`; they use no
shared data. `tests/profile/preference-edits.spec.ts` covers real owner RPCs,
direct-write refusals, separate bio saves and retained matches. The shared browser
fixture refuses to start before the founder-approved migration exists. Use fresh
profiles or reductions followed by at most one expansion in integration fixtures;
never add a production cooldown bypass for tests.

#230's `20260922000001_profile_preference_cooldown.sql` was applied with explicit
founder approval on September 23 (remote version `20260923081456`). The founder
chose to finish #230 before adapting the other photo editors; existing editors
receive refusals for restricted mixed saves. Remote types were regenerated with
nullable version/deadline refinements and security advisors inspected. Run the
full hosted gate before review. Inspect EN/FR/ES at 320 and 390 px and on desktop on the
Vercel preview, including confirmation/focus, cooldown/reduction, conflict,
loading, network recovery and navigation. Keep any published PR draft until those
checks and deployment inspection pass; local mocks do not establish remote RLS
or device keyboard behavior.

`test:e2e` builds the current source, starts the production server at
`http://127.0.0.1:3100`, runs Chromium with Pixel 7 emulation, and stops the server.
It refuses to reuse a possibly stale server. Multi-user contexts inherit the same
viewport, touch, locale and timezone configuration. The server explicitly disables
paid photo review and email delivery. Use the development Supabase values in
`.env.local`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and
server-only `SUPABASE_SERVICE_ROLE_KEY`. No migration or permanent QA reset is part
of this command. The fixtures refuse any project other than development.

For focused development and debugging:

```bash
npm run test:chat
npm run test:e2e -- tests/onboarding
npm run test:e2e:ui
# After a successful build, rerun only a journey without rebuilding:
npx playwright test tests/onboarding --project=chromium-mobile --debug
npx playwright show-report
```

Tests live under `tests/<area>/*.spec.ts`, sharing `playwright.config.ts` and
`tests/helpers/fixtures.ts`. The initial suites are `onboarding/arrival-to-chat`
`match-chat/chat`, and `profile/chat-preview`; add `room`, `safety`, and `admin` files when a
critical journey warrants one, rather than creating empty suites. The existing chat
journey keeps all its delivery, typing, retry, presence, report/block and match-stack
assertions. The onboarding journey starts with an anonymous session but no profile
or presence, uploads to real Storage, checks in through the UI, verifies recipient
RLS after a one-sided like, then matches through both participants' UI and sends a
message. It does not simulate a physical camera scanning a QR.

Each test owns a new `e2e-<run UUID>-<suffix>` venue and disposable identities tagged
with `app_metadata.e2e_run`. The profile suite preserves starter localization, focus, dismissal, reduced-motion and phone-sheet assertions from main. It never reads or resets `test-crowded`, `test-empty`,
or `test-waiting`. Normal teardown and failed setup clean only tracked IDs, including
Storage uploads; cleanup failures make the run red. Hard termination can still leave
rows: inspect the failing run's UUID and owned records before any targeted cleanup.
Do not run the shared QA reset as an E2E cleanup substitute.

Fixtures default to confirmed **password accounts**, created by the server-only
administrator and signed in with the publishable key. Browser/API requests retain
ordinary `authenticated` user tokens and RLS. Each test still gets independent
identities; tests are not combined to save accounts. The common arrival-to-chat
journey explicitly requests **two anonymous identities**, asserts their anonymous
status, and retains Storage onboarding, secret-like visibility, unmatched-message
refusal and mutual-match/chat assertions. It cannot be switched to password mode
by an environment override. `E2E_FIXTURE_AUTH=anonymous` explicitly expands anonymous
coverage when investigating Auth-specific behavior; invalid values fail setup.

The #264 audit found no `is_anonymous` branch in application authorization or
public/private database functions and public/Storage policies (including a read-only
remote catalog inspection). Authorization uses `authenticated`, `auth.uid()`, presence
and founder membership. Future anonymous-specific behavior must add an explicit
anonymous fixture and its assertions. The fixture administrator only prepares,
inspects and removes fixtures; it never supplies a browser session. Ownership is
registered before subsequent setup/sign-in steps, including partial failures.
Anonymous signup also carries the run tag in user metadata for investigation if
the response is lost before ownership can be recorded. Teardown has a separate
60-second budget, continues after individual errors, and cleanup failures remain red.
A context is registered before preview routing, so routing failure still closes it.
Teardown records its current operation using fixed bucket/operation names and
ordinal fixture indices. If it does not finish, the ordinary CI log reports the
last operation without publishing account IDs or session data; the failure and
60-second budget remain unchanged.

The GitHub workflow runs on PR creation, new commits, reopening and manual
dispatch, with the same coverage for draft and ready PRs. A new push cancels the
previous run of the same PR; runs of different PRs never wait for each other. It does not repeat after merge. Its required
checks remain **Lint, logic and build** and **Playwright Chromium mobile**; neither
branch protections nor check names change. The third required check, `Review trace`,
comes from its own workflow ("Automatic review"). Both report selector failures rather
than silently succeeding. Browser execution is a separate job; its required gate
fails if execution is unsuccessful or canceled. In CI, Playwright retries a failing
test once (locally: no retry). A test that passes only on retry keeps the run green
but is listed as **flaky** in the run summary with a warning annotation; capture each
one on the board (`Kind: chore`) instead of rerunning the suite. The full suite
runs as four parallel shards; a targeted selection gets
one runner per 12 spec files, at most four (each repetition of a changed spec
counts as one file, below). Each browser job has a 30-minute timeout.

**Shards are balanced on measured durations (2026-11-28).** Playwright's own
`--shard` cuts the test list into equal counts, which gave one shard 11 minutes
and another 5. `scripts/ci-plan.mjs --run` instead hands each shard an explicit
list of spec files, longest first to the least loaded shard, using the seconds
in `scripts/browser-timings.json`. Every selected spec runs in exactly one shard;
a spec the table does not know weighs the median, so a stale table costs balance,
never coverage. `npm run test:ci-plan` fails when the table lists a deleted spec
or when a shard split loses, duplicates or unbalances a file. Refresh the table
when shard durations drift apart, from recent green merge queue runs (they run
the full suite):

```bash
node scripts/browser-timings.mjs <run id> [<run id> ...]
```

The decision and its measurements are in
`docs/decisions/2026-11-28-balanced-browser-shards.md`.
Failure evidence remains encrypted before upload with seven-day retention, one
archive per failing shard.

#### Text overflow sweep (#420)

Text that does not fit its container is the most common miss of a manual phone
review, so CI checks it. `tests/layout/text-overflow.spec.ts` opens the main
screens at the Pixel 7 viewport, in French and English, with the longest content
the input contracts accept (30-character first names, 300-character bios,
120-character venue names, long messages), and calls `expectNoTextOverflow` from
`tests/helpers/text-overflow.ts` on each. A screen fails when:

- the page scrolls sideways;
- a word leaves the viewport or the box that lays it out;
- an ancestor clips it or scrolls sideways to show it, an ellipsis included;
- a field's placeholder is longer than the field.

The failure message names the text, the element and the number of pixels.
`tests/layout/overflow-detector.spec.ts` proves the detector on deliberate
overflows; extend it when the detector changes.

Rules:

- **A new screen, or a new state of a screen that shows different text, is added
  to the sweep in the pull request that creates it**, in French and English, with
  long content. The founder console has no French and is swept in English only.
- **Truncation is opt-in.** An intended ellipsis, line clamp or sideways scroller
  gets one entry in the `allowed` list at the top of the sweep, with the reason.
  An entry names the element that clips or scrolls and the one kind of finding
  it accepts (`clipped` for an ellipsis, `clipped-lines` for a line clamp,
  `scrolls-sideways`); text cut by anything else still fails. Keep the list
  short: each entry hides text. Never add an entry to make a failure pass; fix
  the layout or the copy.
- **A dictionary exempt from browser tests has its screens in the sweep.** When a
  dictionary joins the copy exemption in `scripts/ci-plan.mjs`, the screens that
  show its strings join the sweep in the same pull request. The sweep only sees
  the states it opens: a string shown in another state is not checked.
- The sweep runs with every browser selection and is the only browser test of a
  copy-only change, because a longer string is the usual cause of an overflow.
- It checks geometry, not looks. It does not compare images, detect two elements
  overlapping, measure the text typed into a field, or replace the UI
  verification gate above.

Each checked screen is saved as `<screen>-<language>.png` in `mobile-captures/`
(ignored by Git). CI uploads the folder as the `mobile-captures-…` artifact of
the browser job that ran the sweep, on success and on failure, kept seven days,
so a reviewer or an agent gets the captures without a local run:

```bash
gh run download <run id> --repo getamourette/amourette-webapp --pattern 'mobile-captures-*'
# Locally, after a build:
npx playwright test tests/layout
```

Unlike failure traces, this artifact is not encrypted: the sweep shows fixture
data only. Never add a real person, an email address or a token to it. The
artifact is the source of captures, not their presentation: a pull request with a
visible change still embeds its before/after pairs in the description ("Proof and
the founder card").

Browser jobs in CI never touch the shared development project. Each job starts
its own Supabase stack in the runner (`supabase start`, configured by
`supabase/config.toml`), replays `supabase/migrations/` in filename order with
`psql`, loads `supabase/seed.sql` and discards everything when the runner ends.
There is no `supabase-development-e2e` lock and no queue: pull requests and
shards run at the same time. Three details keep the stack faithful to the hosted
project:

- Migrations are applied by `psql`, each file in one transaction, not by the
  Supabase CLI: six version prefixes are duplicated, which its tracker rejects.
- Supabase's default grants to `anon`, `authenticated` and `service_role` are
  revoked before the replay. The hosted project received its objects through a
  role without those defaults, so migrations state every grant they rely on.
- The CLI version is pinned in the workflow; bump it deliberately.

A migration that only works on the hosted project therefore fails CI. CI does
not prove that a migration was applied to the shared project: that remains the
founder-approved step described above.

Local and preview runs still use the shared development project and are not
serialized by anything. Coordinate their shared-project use manually. Password
accounts reduce anonymous signup usage but still use Auth APIs and their limits;
the two anonymous smoke accounts still consume anonymous quota. The reporter
labels observed 429/rate-limit errors as infrastructure limitations without masking
failures, retrying blindly or suppressing functional assertions. It reports actual
password/anonymous fixture creation counts in the run summary. Hard cancellation,
runner loss, network ambiguity or teardown timeout can still leave owned fixtures;
use the run UUID to inspect and clean only those records, never reset shared QA.

**Start a UI deadline after the response the UI renders from (#337).** One room
entry chains about ten authenticated calls, and the shared development project,
which local and preview runs still use, has had multi-second delays (see the
2026-10-04 entry in `docs/decisions.md` and #392). A `toBeVisible()` placed right
after a navigation or a server-side change therefore times the backend, not the
interface. Register `page.waitForResponse` for the read that carries the state
before triggering it, with an explicit `timeout` justified next to it (Playwright
applies none by default, so the wait would otherwise run until the test timeout),
then assert the UI with the default deadline. See `roomDiscovery` and
`correctionDelivery` in `tests/moderation/unified-profile-review.spec.ts`. A live
update that the client also recovers by polling is awaited the same way, because
the signal is best effort and the 15-second poll is longer than the default
deadline; prove the server-side invalidation separately so the poll cannot hide a
missing signal. Never extend the UI deadline itself, and add no retry or sleep.

**An absence assertion needs that wait even more (#416).** `toBeHidden()` or
`toHaveCount(0)` placed right after a navigation passes on the still-loading page
whatever the state, so it proves nothing, and it fails only when the backend
answers before the first check. Wait for the read and for an element of the
loaded page, then assert the absence. See `openHome` in
`tests/moderation/photos.spec.ts`.

**Never use `networkidle` to wait for background work (#462, #470).**
`page.waitForLoadState('networkidle')` resolves at once when the page has been
idle since its last navigation, even with requests in flight now; in the middle
of a test it waits for nothing. Wait for the specific request or response, or
count the requests in flight yourself (the denied-Storage step in
`tests/moderation/photos.spec.ts`). `scripts/test-playwright-network-idle.mjs`
refuses a new mid-test use; the remaining ones are frozen there and only go down.
Two more races from the same audit:

- A busy state is not proof of a write that follows it. Wait for the request
  the write precedes (the booking form waits for the Checkout POST before
  reading the saved attempt).
- A routine poll never supersedes a read already running
  (`lib/participant-refresh.ts`). With a fake clock, a change made while a read
  is in flight is picked up by the next interval, not the current one: allow one
  skipped interval, or wait for that read. While the clock is paused, advance it
  in small steps until the effect shows, bounded below the next independent poll.

**Reproduce a suspected race before fixing it.** The CI rate of each of these
was 1 to 3 %, too rare for `--repeat-each` alone on a shared machine. Delay the
exact response the race depends on with a temporary route (a few hundred
milliseconds, or a random delay inside the window), show the current test
failing with the CI signature, then the fix passing the same number of runs.

**A spec a pull request adds or changes runs 10 times in a row before the queue
(#539).** On 2026-11-25 two unstable browser tests reached `main` (the moderation
history journey of #539, then `tests/room/session-refresh.spec.ts`) and each
removed other founders' pull requests from the merge queue. Asking authors to
repeat a new test by hand was not enough, so CI does it: on a `pull_request`
run, after the normal selection, `scripts/ci-plan.mjs --run` runs every spec
under `tests/<area>/` that the pull request adds or modifies 10 more times with
`--repeat-each=10 --retries=0`. One failure in the 10 fails **Playwright Chromium
mobile**; Playwright's usual CI retry does not apply there, so a test that only
passes on retry fails too. It lives in the existing browser job: no new check,
no extra job.

- The repetitions are spread over the job's shards and count as one spec file
  each in the 12-per-runner rule: one changed spec next to the common journey
  and the sweep takes two runners instead of one; a full-suite run keeps its
  four.
- At most 6 specs are repeated, the first in sorted order; the others are named
  "NOT repeated" in the run summary (they still ran once). That keeps the
  repetitions to about 60 file runs, a few minutes for a typical spec and about
  15 minutes per shard at worst, inside the 30-minute job limit.
- Nothing is repeated in the merge queue, on the nightly or manual runs, on the
  non-blocking WebKit job, or when a pull request touches no spec (the step then
  costs nothing). A pull request that changes only a shared helper repeats
  nothing either: it already runs the full suite once. Because a manual run
  never repeats, its evidence cannot be reused ("PR stage and verified reuse")
  by a pull request that has specs to repeat.
- **Limit.** The repetitions run one after another on the same runner, after the
  rest of the selection, not interleaved with other tests or under extra load.
  Ten passes catch a clearly unstable test; they do not catch one that fails 1 to
  3 % of the time, nor one that fails only on a saturated runner, which is what
  both tests of 2026-11-25 did. For those, the paragraph above still applies:
  provoke the race, then fix it.

#### Pre-launch CI scope

`scripts/ci-plan.mjs` owns the explicit mapping. Both named required gates always start and
finish successfully for an intentional exemption; only their expensive steps are
conditional. A selection error fails the job. Do not use workflow-level path
filters or `[skip ci]`, which leave required checks pending. No ruleset change is
needed. Read the scope summary before treating green checks as browser coverage.

| Changed files | Required validation |
|---|---|
| Markdown under `docs/`, root README/agent contract, shared skill instructions, PR template | Scope checks only; no dependency installation, build or E2E |
| Verified plain dictionary string values in `lib/strings.ts`, `lib/photo-strings.ts`, `lib/email-preference-strings.ts` | Lint, logic and build; the text overflow sweep (`tests/layout`) and no other E2E |
| Other edits to those dictionaries (keys, functions, interpolations) | Lint, logic, build (type-checks every key); common journey, plus the photo or API validation suites for the photo/email dictionaries |
| Profile/onboarding | Lint, logic, build; onboarding, profile and moderation suites |
| Chat/delivery/read state/match ordering | Lint, logic, build; chat and profile chat-preview suites, plus the room suite for read state and match ordering, which the room reads too |
| Photo components/API/moderation | Lint, logic, build; photo validation, moderation, onboarding, profile and chat suites, plus the room suite for the photo components and photo state |
| Photo, name and text review screens of the founder console | Lint, logic, build; the photo row above plus the review layout spec |
| Rest of the founder console (`app/admin`, `app/api/admin`, the dashboard, night-creation, venue and night-report helpers) and launch reservations (`app/api/launch`, `app/events`, `app/reservations`, `app/preview`, booking components, booking and launch helpers) | Lint, logic, build; admin, moderation, security, reservation and reservation API suites, plus the room identity spec and the three profile specs that end in the console |
| Venue UI (`app/v`, the room parts in `_room/` included) and empty-room states | Lint, logic, build; onboarding, profile, moderation, chat and room suites, plus the console spec that removes a guest from the room |
| Legal, terms and privacy pages | Lint, logic, build; legal and privacy page specs (reservation terms and `lib/booking-privacy.ts` add the reservation row) |
| Landing route group (`app/(landing)/`) | Lint, logic, build, API validation and both landing specs (including the Instagram link) |
| Landing form (`lib/waitlist.ts` and `lib/email-subscriptions.ts`) | Lint, logic, build, API validation and `tests/onboarding/landing.spec.ts` |
| Other email UI, endpoints and helpers | Lint, logic, build and the API validation suite |
| A browser spec in any `tests/<area>/` folder, including a new one | Lint, logic, build; changed specs plus the common journey, then each changed spec 10 more times without retry |
| A logic test `scripts/test-*` | Lint, logic, build; common journey only (no browser spec executes it) |
| Auth, presence/lifecycle helpers, SQL, dependencies, shared layout/styles/UI, test helpers, CI/tooling or any unmapped path | Lint, logic, build and the full E2E suite |

Every browser selection includes the text overflow sweep (`tests/layout`, #420).
Every targeted browser selection also includes
`tests/onboarding/arrival-to-chat.spec.ts`: arrival, secret like, mutual match and
message delivery, with recipient permission assertions. Reuse this journey rather
than introducing another reduced version of the same test. Multiple changed areas
combine their suites. Transversal/unknown files override a narrower selection.
Mapping is intentionally conservative where profiles, photos and chat interact.

**Every area under `app/` is declared.** `npm run test:ci-plan` lists every file
under `app/` and fails when one is neither mapped to suites
in `suitesFor` nor listed in `fullSuiteAreas` (the shared shell: layout, global
styles, logo, language selector, icons). A pull request that adds an area declares
its suites in the same change.

The selector compares the entire PR from the merge base to the PR head, including
both paths of a rename and deleted files. Git errors fail the check. Empty diffs
select the full suite. A copy exemption requires unchanged source outside plain
string property values inside the named dictionary; keys, functions, locale rules,
interpolations, added/deleted dictionaries and unsupported syntax do not qualify;
they run the dictionary's targeted row above, not the full suite, because every UI
PR touches `lib/strings.ts` and the consuming component already selects its area.
Text embedded in a component follows that component's area; do not try to infer
arbitrary text-only TSX edits or bypass testing with a label. Preview inspection
still applies to user-visible copy and UI changes.

#### Safari WebKit job (#349)

Most participants join from an iPhone, so the browser selection also runs on
WebKit, Safari's engine, with Playwright's `iPhone 15` profile. The CI job
`Safari WebKit iPhone, non-blocking` runs the same selection and shards as the
Chromium job, on every pull request run that executes browser coverage and on the
nightly run.

- **Not blocking yet.** It is not a required check, the merge queue skips it, and
  `continue-on-error` keeps the run green when it fails, so a WebKit failure never
  blocks a merge or breaks verified reuse. Making it required is a separate founder
  decision once it is stably green.
- **Do not wait for it before Ready.** Mark a pull request Ready on the two
  required CI checks of its latest commit; read the WebKit result afterwards and
  answer it as below. It starts only once both required checks and `CI evidence`
  are done (#531): the organization runs at most 20 jobs at once (GitHub Free),
  and WebKit shards that start alongside a required job push it behind them in the
  runner queue. Even then it ran beside other pull requests' required jobs and held
  28 % of the runners while the organization sat at that ceiling, so at most two
  of its shards run at once (`max-parallel: 2`, 2026-11-28): its result arrives
  later and blocks nothing.
- **A red WebKit job still needs an answer.** Read its log: each failure is either
  a real Safari bug (a board issue with the failing test as proof) or a test
  defect (fix the test). Never skip a test on WebKit silently or weaken an
  assertion to make it pass.
- **Quarantine, only with an issue.** A WebKit failure that cannot be fixed in
  the pull request that meets it (a product bug, or a failure not classified yet)
  is set aside on WebKit alone, with its own issue, with `quarantinedOnWebKit("#N")`. The whole list lives in
  `tests/helpers/webkit-quarantine.ts`; Chromium still runs those tests. The fix
  for the issue removes the entry and its call.
- **Run it locally** with `E2E_ENGINE=webkit` in front of any Playwright command,
  after `npx playwright install webkit` (the CI job adds `--with-deps` for the
  system libraries). The project is then `webkit-iphone` instead of
  `chromium-mobile`.
- **Write tests that hold on both engines.** Differences already met: WebKit's
  ICU writes `Fri, 23 Oct` where Chromium writes `Fri 23 Oct` (match `/Fri,? 23 Oct/`);
  mobile WebKit has no `mouse.wheel` (scroll by script only the container a
  finger at that point could scroll, as `door-onboarding.spec.ts` does); a
  client navigation is slower, so wait for its URL, not for text the previous
  page also shows; a response body is gone once the page
  navigates (read it before, or only to explain a failure); text renders a few
  percent narrower; an ellipsis hides words as empty rectangles (the overflow
  detector also compares the box's scroll width). A test that cannot run on an
  engine skips there with a stated reason, never silently: the simulated camera
  (Playwright's Linux WebKit cannot play a canvas stream), Chromium's fake capture
  device and native date segments typed from the keyboard.
- **Playwright's WebKit contexts are ephemeral, like Safari's Private Browsing.**
  A failure that only happens there (IndexedDB refusing a `Blob`, #512) is a real
  bug for guests in a private tab.

#### Migration kinds (#434)

Every pull request that adds a file under `supabase/migrations/` is classified
by `scripts/check-migrations.mjs` in the "Select validation" job; the verdict
and its reasons are printed in that job's summary. The rule and its reasons are
in `docs/decisions/2026-11-23-three-kinds-of-migration.md`.

| Kind | Example | What CI asks |
|---|---|---|
| additive | new table, column or function | nothing |
| behaviour | existing function replaced with the same arguments, grant, policy, constraint, data update | with application code in the same pull request, the suite of `main` passes on `main`'s code with the new migrations ("Live code on the new schema") |
| removal | drop, rename, changed column type or function arguments, unrecognised statement | migration only; no application code names the object; its last use left `main` 24 hours ago |

When a removal is applied, the merge workflow first copies every application
table, rows included, into `removal_backup_<version>_<hash>` in the same database and
the same transaction: no copy, no removal. The copy is kept 30 days; the
restore procedure is in `docs/production-cutover.md`, "Saved copies and
restore". `REMOVALS_ACCEPTED` in `scripts/check-migrations.mjs` switches
removals off again in one line.

Whatever the kind, a migration already in `main` is never edited or deleted, a
new file sorts after every existing one, and it contains no `BEGIN`, `COMMIT`
or `ROLLBACK`. A refusal fails "Select validation", which both required checks
depend on. To change the arguments of a function the live code calls, create
the function under a new name, switch the code, then drop the old one a day
later.

**When another migration lands first.** If "Select validation" refuses a file
because it sorts before one already in `main`, rename it with `git mv` to a
timestamp after `main`'s last migration, keep its suffix and its bytes, and push
that commit alone (allowlisted Markdown may come with it). Do **not** update the
branch from `main` for it, unless GitHub reports a conflict: a branch left as it
was lets both required checks reuse the earlier proof instead of running the whole
suite again ("PR stage and verified reuse"), while this check still runs on the
new commit and proves the new name sorts last. When a test, code or agent
instructions name the migration, the push runs normally: the file changes with
it, or still names the old file.

Run it locally with
`CI_BASE=$(git merge-base origin/main HEAD) CI_HEAD=$(git rev-parse HEAD) node scripts/check-migrations.mjs`.

Nobody applies the file to a hosted database by hand. A merge runs
`.github/workflows/deploy.yml`, which applies it to development, then
production, compares both catalogs and only then deploys the code
(`docs/production-cutover.md`, "Migrate and deploy workflow"). To try an
additive file on a branch preview before merge, run
`gh workflow run deploy.yml --ref <branch> -f mode=development`; that file is
then frozen, so a correction goes in a new file.

#### PR stage and verified reuse (#264)

**Temporary sprint exception, authorized 2026-10-06:** until **2026-10-12
00:00 UTC**, Ready PRs do not automatically execute Playwright. Lint, logic,
PostgreSQL concurrency and build keep their existing scope and remain required.
The named browser gate succeeds with an explicit temporary-exemption summary;
this is permission to merge without browser coverage, not evidence that browser
tests passed. Draft behavior and docs/copy exemptions remain unchanged. Manual
`gh workflow run ci.yml --repo getamourette/amourette-webapp --ref <branch>`
still performs fresh full browser coverage. At the deadline, the selector
automatically restores the normal Ready-PR policy below for new runs. A previous
`browser=false` proof cannot satisfy a later browser-required run. Existing green
checks do not retroactively rerun; refresh validation before merging an old PR
after the deadline. Preview inspection and accurate reporting still apply.

| Event / stage | Behavior |
|---|---|
| PR opened or updated, draft or ready | Scoped lint/logic/build and required scoped browser coverage; common journey plus affected suites, full on transversal/unknown changes. Cancels the previous run of the same PR |
| Draft marked Ready, or converted back | No new `ci.yml` run: the CI checks of the current head already carry the coverage. `Review trace` reruns in seconds; after a promotion, wait for that run with `npm run pr:wait -- <N>` ("Waiting for CI") |
| PR added to the merge queue | Fresh lint/logic/build and **full** E2E on the queue's own commit (the PR squashed on the latest `main`). Never reuses a proof. Green merges it; a failure removes it from the queue and leaves `main` untouched |
| Manual dispatch on the branch | Always fresh lint/logic/build and **full** E2E. Only on explicit founder request; not a `/ship` step |
| Nightly schedule on `main` (05:00 UTC) | Fresh lint/logic/build and **full** E2E; a failure becomes a board card, it does not block open PRs |
| Allowed Markdown after successful validation | Both required gates link the proven earlier run and explicitly say tests were **not executed again** |
| Only renames of the PR's own migrations after successful validation, branch not updated from `main` | Same: both gates link the proven run and say tests were **not executed again**; "Classify the migrations" still runs on the new commit |
| No usable proof | Normal stage/scope validation; failures are never exemptions |

Selection still examines the **whole PR**, not its last commit. Reuse is an
additional proof, not a smaller scope: `scripts/ci-reuse.mjs` checks the latest
50 runs of this workflow, same repository and branch, with a matching run source
SHA and a successful `CI evidence v1` job. That job is emitted only after both
required checks succeed on a **fresh** validation and records base SHA, head SHA,
scope and whether browser execution was required and completed. Reused runs do
not issue new proof, so reuse chains cannot hide the original execution.

The recorded base must exactly match the PR's current base SHA. The tested head
must be an ancestor of the new head, and a NUL-delimited, rename-disabled two-tree
diff must contain only `README.md`, `docs/decisions.md`, a dated decision file
(`docs/decisions/YYYY-MM-DD-short-slug.md`), `docs/workflow.md`,
`docs/roadmap.md` or `docs/reports/input-validation-audit.md`. Thus application code,
tests, SQL, dependencies, CI configuration and every other tracked file are unchanged
across the entire tested-to-current range. Agent/skill changes are **not** in this
reuse allowlist. A targeted proof covers the same scope because the base and
executable tree are identical; a full proof covers narrower scopes too. A draft
proof without browser execution cannot satisfy ready coverage. An identical head
may reuse an explicit full manual run during promotion. Manual proof records the
merge base with `main`, so a branch-only test cannot certify an untested newer base.

**Migration renames (2026-11-27).** A second kind of change may reuse a proof: a
migration file the PR adds, renamed to a later timestamp because another one landed
on `main` first. Between the tested head and the new head, every change outside
the Markdown allowlist must be a deletion under `supabase/migrations/` paired with
an addition there with the same suffix after the 14-digit timestamp, a later
timestamp, the same blob (identical bytes) and the same file mode; neither name may
exist on the proven base or the current base, and the PR's own migrations keep
their order among themselves, and no tracked file outside `supabase/migrations/`
may contain the old timestamp (an unchanged test that names the old file would
break). Anything else falls back: a migration already on `main` renamed, a byte
changed, a file referencing the new name, a deleted or added migration without its
pair. Many SQL tests name their migration, so a rename of one of those always runs
the full validation. For this kind only, the base may have
moved, because GitHub records `main`'s tip at each push as the PR's base, and a
rename only happens after `main` moved: the proven base must then be an ancestor of
the current one. The tests therefore ran on an older `main`; the plan summary says
so, and the merge queue runs the full suite on the latest one before merging. The
limit: a branch updated from `main` since the proof carries `main`'s changes in its
diff and never qualifies, so rename without updating, unless GitHub reports a
conflict ("Migration kinds").

Missing, malformed, inaccessible, incomplete, insufficient or failed evidence falls
back to normal validation. A newer equivalent failure blocks older success. Deleted
run history or evidence outside the 50-run search window only causes more work.
Git/API errors cannot grant reuse. The proof certifies Git inputs and executed
coverage, **not** immutability of the remote DB, Auth settings, secrets or external
services. No remote schema fingerprint or cross-machine lease is claimed. After
remote changes or suspected infrastructure drift, explicitly dispatch a fresh full
run; manual dispatch never reuses proof. Base movement is covered by the merge
queue, which reruns the full suite on the latest `main` before every merge.

**Merge queue (2026-11-23).** `main` is merged through GitHub's merge queue, which
replaces the up-to-date-branch requirement.

- **Founder:** on a Ready PR whose three required checks are green (the two CI
  checks and `Review trace`), click **Merge when ready**. Do it on as many PRs as are ready, in any order, without waiting.
- **GitHub:** for each queued PR it builds a temporary branch
  (`gh-readonly-queue/main/...`) holding the PR squashed on top of the latest `main`
  and of the PRs queued before it, and runs this workflow on it (`merge_group`
  event, always the full suite). Green: that exact commit becomes the new `main`,
  one PR at a time, one push per PR. Red or no result after 60 minutes: the PR
  leaves the queue, `main` is untouched, and the PRs behind it are retested without
  it.
- **Agents:** do not update a branch only because `main` moved, and do not ask to.
  A PR that is behind `main` with green checks on its own head is ready. Update
  from `main` only when GitHub reports a conflict (the queue refuses a conflicting
  PR); that update and its run need no approval. Never add a PR to the queue:
  merging stays with the founder.
- **Removed from the queue:** read the failed `merge_group` run. A real failure
  means the PR breaks on the current `main`: fix it on the branch. An unrelated or
  flaky failure follows the PR failure policy below; the founder decides whether
  to queue it again.
- **A new required check must also run on `merge_group`.** A required check that
  only runs on `pull_request` is never reported in the queue, and every queued PR
  then waits 60 minutes and is removed.
- **Workflows that react to a merge** keep `on: push` with `branches: [main]`. The
  queue's temporary branches must never trigger a deployment.

Why the queue was chosen and how it was first configured is recorded in
`docs/decisions/2026-11-23-merge-queue.md`. The two commands kept there are
examples documented on 2026-11-23, not a procedure: they predate the protections added on
2026-11-27 (`Review trace` required, a pull request required, force pushes and
deletion of `main` blocked) and carry none of them. This guide gives no command
that changes the ruleset. Every other long rerun (after a
failure, manual dispatch, suspected flaky test) still needs the founder's approval.

Before delivery, `/ship` must inspect coverage, not only green check names. Wait
for both required CI checks on the final head (not for the rest of the run: the
non-blocking WebKit job is read afterwards), verify the executed scope and exact
head/base, then mark Ready. If any validation is missing, leave/revert to draft
and keep the board `In progress`. Docs/copy-only PRs retain their documented
exemptions. After the promotion, run `npm run pr:wait -- <N>` again before saying
the PR can be merged ("Waiting for CI"). Runs before 2026-11-19 may show a draft skip; it never authorizes delivery.

Deterministic tests cover scope unions, Git ancestry/tree differences, proof
provenance, missing/failed coverage, changed base/code/config/dependencies,
draft-to-ready, manual full coverage and conservative unknown-file expansion.
Hosted validation must additionally verify event delivery, the jobs API evidence,
and actual queue support. Local mocks cannot prove GitHub scheduling or provider
quota behavior; the 100-job saturation case is documented, not load-tested against
the shared project. No throughput or timing improvement is claimed without a run.

**Pre-launch policy (2026-10-21, amended 2026-11-23):** on the PR itself the full
suite is not a gate: Ready PRs run their scoped selection once. The full suite runs
once per merge, in the merge queue, and nightly on `main`; both catch what the
mapping misses. When a browser test fails on a PR: if it
is in the PR's area, fix it and push (the push reruns the scoped gate); if it is
unrelated and reproduces as flaky locally (`npx playwright test <spec>
--repeat-each 3`), capture it on the board and ask the founder whether to merge
over it. Never rerun the whole suite just to clear an unrelated failure.

Run the full suite before a bar-testing session or an important milestone against
the intended version: `npm run test:e2e` locally, or select **Actions → CI → Run
workflow** and the desired branch. Manual dispatch always runs lint, logic, build
and every browser test. From the CLI (once this workflow is on `main`):

```bash
gh workflow run ci.yml --ref <branch>
```

To inspect the selection for committed local changes:

```bash
CI_BASE=<full-base-commit-sha> CI_HEAD=<full-head-commit-sha> node scripts/ci-plan.mjs
# Add --run to build and run the selected E2E suite. It does not run lint/logic.
```

During development use relevant local checks. `/ship` relies on the latest PR's
hosted results instead of requiring a second complete local gate. **Push a batch
when it is ready to be verified, not every commit.** Each push to a PR branch
starts a full CI run on GitHub's shared runners (at most 20 jobs at once for the
organization, so other PRs' runs wait behind it) and spends one Vercel deployment
from a daily cap that blocked production on 2026-11-23. Develop and test locally,
group commits, then push.

#### Waiting for CI

After each push to a PR, wait with `npm run pr:wait -- <N>` instead of a
hand-written `until ... sleep` loop. In order, it checks that:

1. **The PR is mergeable.** GitHub starts no `pull_request` run on a PR in conflict
   with `main`; the script fails at once, and the conflict is fixed right away
   (#529 waited 50 minutes for a run that never existed).
2. **A CI run started on the head commit.** None after 5 minutes: it fails. Never
   wait on a run you have not seen start. GitHub can take three and a half minutes
   to create the run after a push (measured on #532).
3. **Both required CI checks passed on that commit** (`Lint, logic and build`,
   `Playwright Chromium mobile`). It never waits for the non-blocking jobs
   (WebKit): read them afterwards.
4. **On a Ready PR, a fresh `Review trace`**, the third required check: a run
   attached to this PR that started after its last promotion or description
   edit. A run with a confirmed start can use the full time limit. A pending
   run without a start time blocks a verdict for at most the start window
   (5 minutes by default).

The last line says what was established, and only the second is a merge verdict:

| Last line | Exit | Meaning |
|---|---|---|
| `CI checks passed` | 0 | Draft. The signal to request the review. `Review trace` only reports on a draft: its state is named, never counted |
| `All 3 required checks passed` | 0 | Ready, both CI checks green and a fresh green trace. The only line that allows telling the founder the PR can be merged |
| `Required check failed` | 1 | A required check failed or was cancelled. A cancellation alone says nothing about the card |
| `Review trace not confirmed` | 1 | No fresh trace, conflicting results or a pending run without a start time. Report the review as unconfirmed |

So the command runs twice in a delivery: after the push, on the draft, then again
after `gh pr ready`, and once more after any later edit of the description.

**Why a fresh run.** `Review trace` reruns on every push, edit, promotion and
return to draft, each run reads the PR live, and several can coexist on one
commit. A run that started before the last change judged an earlier card or the
draft: its success proves no review (a draft always passes) and its failure may
already be fixed. So an earlier run never decides, in either direction, and
neither does the highest id, a run of the same second, an undated run or a run
attached to another PR on the same commit. The script reads the dates from
GitHub (the PR's creation, last `ReadyForReviewEvent` and `lastEditedAt`, and
each run's `started_at`) in the requests it already made: no extra polling.

Limits of that proof: it covers what reruns the check, not a review or comment
added or deleted later ("Automatic review"); a run that starts in the very
second of the change stays unconfirmed; and the script reports what it read,
while the merge queue decides on its own reading. It does not watch the hosted
reviewer: that wait has its own limit ("Automatic review").

Every wait has a limit (40 minutes by default, `--timeout <minutes>`). When the
script fails or the limit is reached, stop, diagnose and report what you found. CI changes must
exercise the selector's docs/copy/targeted/full cases and refusal paths through
`npm run test:ci-plan` (also part of `test:logic`). Revisit this pre-launch policy
when real users arrive or failures show that the mapping misses dependencies.

GitHub activation needs one repository Actions secret:

| GitHub Actions secret | Local source | Use |
|---|---|---|
| `E2E_ARTIFACT_KEY` | `E2E_ARTIFACT_KEY` | Encrypt/decrypt diagnostic archives; 32 random bytes encoded as 64 hexadecimal characters |

CI no longer holds any credential of the shared development project: the
browser jobs use the keys of their own disposable stack. The three former
`E2E_SUPABASE_*` secrets are deleted (checked 2026-11-25). Locally, the service-role key in `.env.local` is powerful and bypasses
RLS; it is not a venue-scoped key. Never expose it through `NEXT_PUBLIC_*`, commit `.env`
values, upload session files, or print credentials. The repository is public: traces can contain temporary
participant tokens and network data, so only the encrypted archive is uploaded.
The artifact key is separate from the database credentials and exposed only to the
encryption step. Both founders keep it in their private credential store and local
`.env.local`; never attach it to the PR or logs. Generate it once with a cryptographic
random generator (32 bytes), transfer it through the private secret store, and retain
old keys until their seven-day artifacts expire when rotating. To inspect a failure,
download the artifact and run:

```bash
node scripts/e2e-artifacts.mjs decrypt /path/to/e2e-diagnostics.enc e2e-diagnostics.tar.gz
tar -xzf e2e-diagnostics.tar.gz
npx playwright show-report
# Or open a trace under the extracted test-results directory:
npx playwright show-trace /path/to/trace.zip
```

Decryption authenticates the archive before writing plaintext and refuses to overwrite
an existing destination. Extract in a separate directory if retaining local reports.
Never publish decrypted traces or session contents. Dependency installation and the lint/logic job receive no
service-role secret. The workflow uses `pull_request`, never privileged
`pull_request_target`. A fork or Dependabot pull request runs the same jobs on its
disposable local stack; without secrets, only the encrypted failure evidence is
missing. Never expose DB secrets to unreviewed external code just to make a check green.

The active **Required PR tests** ruleset on `main` requires both named GitHub Actions
checks and `Review trace`, and merges through the merge queue (checks configured after the first
successful hosted run on 2026-09-08, queue added on 2026-11-23 in place of the
up-to-date-branch requirement). Since 2026-11-27 (#375) it also requires a pull
request (zero approvals, squash only) and blocks force pushes and deletion of
`main`; the repository allows squash merges only and deletes merged branches. Local success is not a substitute for the latest PR commit's hosted checks;
keep the PR draft if those checks are missing, pending or failing.

Other integration scripts remain targeted commands: `test:venue-nights` exercises
lifecycle and RLS on Supabase, and the subscription scripts exercise email database
contracts. Audit their remote effects before adding them to default CI. In particular,
`test:email-delivery-e2e` contacts the deployed email endpoint and Resend lifecycle;
it is intentionally excluded from the ordinary PR suite. It needs `EMAIL_E2E_APP_URL`
set to a Preview deployment and refuses the production site. Browser/API permission
assertions should use real participant credentials, not the fixture administrator.

`npm run test:venue-nights` also exercises a populated night's scheduled cleanup.
It creates uniquely prefixed `lifecycle-<run>-...` venues and seven temporary Auth
users, uses signed-in participant clients for access checks, and removes the owned
fixtures even on failure. Cleanup errors fail the run. It never resets permanent QA
rooms or changes the cron schedule. Existing opening/idempotency checks call the
global lifecycle RPC, which can also process other due nights in the shared development
database; do not run it against a production database or concurrently with another
manual lifecycle runner.

The expiry scenario accelerates only its own fixture's close time and aligned
like/match expiry through `service_role`; this is test setup, not an admin schedule-edit
capability. Using the database clock, it chooses second 10 of the next minute, checks
participant access before and after expiry while the records still exist, then waits
up to 90 seconds for the scheduled worker without manually invoking it to make cleanup
pass. Guards fail if another engine run cleans the fixture before the access assertions;
there is no silent skip or automatic retry. Expect roughly two extra minutes. The test
checks temporary closure/reopening, terminal deletion, retained identity/safety/history/
analytics, an unaffected live control night, and repeat-run idempotency. It remains a
targeted integration command, outside `test:logic` and the default Playwright CI gate.

The agent implementing a change owns its test coverage without waiting for a founder
to request it. Inspect existing tests before choosing the smallest meaningful addition:

- a changed entry or expiry rule usually needs a fast logic regression test;
- a new important browser interaction should extend the relevant Playwright journey;
- a significant bug fix should reproduce the failure and verify the correction;
- a documentation-only or cosmetic change does not automatically need a new test.

Describe the covered behavior and remaining gaps in the PR, including why no new test
was needed when applicable. GitHub automatically executes committed tests; it does
not write tests for new behavior. A local commit triggers no CI, and a feature-branch
push only triggers this workflow when that branch has a PR targeting `main`.

During development, run the relevant logic checks and browser journey. Before review,
the selected hosted gate must pass; a complete local rerun is not required. UI changes also need the preview inspection
above; use physical iPhone Safari and Android Chrome for software keyboard, safe areas,
browser chrome, installation and background recovery changes. Add desktop Chromium
or selected WebKit projects only for demonstrated layout/platform needs. Emulation is
not proof of physical-device behavior. Before an important launch, exercise the core
loop on both phone platforms using the intended deployed version.

### Taste evaluation (#45)

The evaluated file is Marwane's personal `design-taste-frontend/SKILL.md` from the
installation associated with [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill).
The local file has no verified pinned upstream revision; its SHA-256 on 2026-09-08 was
`aa194351b246b8b4799099d4ed7b033d29eab6e6e3d58d8d2172978be7b3ec89`.
This is a document/task-fit evaluation, not a comparative rendered-UI experiment.

| Representative task | Useful guidance | Fit with Amourette |
|---|---|---|
| Refresh the landing within the current brand | Audit first, preserve intentional choices, review real copy and states | Optional inspiration; `docs/design.md` already fixes typography, palette, discretion and motion |
| Adjust the onboarding wizard | General form/state reminders | Explicitly outside its multi-step product-UI scope; our validation, accessibility and device checks remain necessary |
| Change the chat composer or match reveal | General interaction feedback and reduced-motion reminders | Marketing hero/layout rules cannot validate realtime, keyboard geometry, double opt-in or safety |

**Decision: optional personal installation only; no shared adoption.** The useful
preservation/state guidance overlaps our canonical contract, while generic animation,
layout and type defaults require filtering against the established night/discretion
system. It activates only for a relevant landing/redesign brief or an explicit founder
request, with project rules taking precedence. It is not a prerequisite for either
founder, Codex, Claude Code or CI, and cannot approve product UX, accessibility or
physical-device behavior. Nothing is vendored, so there is no shared version or license
copy to maintain. Reconsidering shared adoption requires evidence of added value, a
verified pinned source, license retention and an owner for synchronized updates.

### Codex permissions for task preparation

Calling `/pick` with an issue authorizes routine preparation without separate
conversational confirmations. The shared skill calls
`node <main-root>/scripts/prepare-worktree.mjs feature/<slug>` (or `fix/<slug>`).
The helper derives the canonical main checkout even from another worktree,
creates the usual sibling worktree from fresh `origin/main`, preserves existing
work and environment files, and uses the lockfile with `npm ci`. Branch/path
collisions and another founder's ownership still need resolution.

Codex's workspace sandbox protects Git metadata and excludes sibling directories;
marking a repository trusted does not by itself grant those writes. A local
persistent rule can authorize just this helper, including its Git operations,
local environment copy and npm installation/lifecycle scripts. Use an absolute
helper path so the rule cannot match a same-named script in another directory:

```python
prefix_rule(
    pattern=["node", "<absolute-main-root>/scripts/prepare-worktree.mjs"],
    decision="allow",
    justification="Prepare an explicitly picked Amourette issue worktree",
)
```

Store it in a dedicated personal `~/.codex/rules/amourette-pick.rules`, replacing
the placeholder with the actual main checkout path. Restart Codex to load it.
This machine-specific permission is not a repository-wide approval and does not
change global approval policy or sandbox settings. The helper remains trusted
executable code: changes to it require normal review. Managed administrator
restrictions can still take precedence. See the official
[Codex rules documentation](https://learn.chatgpt.com/docs/agent-configuration/rules).

`npm run test:pick` (part of `test:logic`) exercises disposable Git repositories
and a simulated npm executable: creation, resumption, no incorrect upstream,
non-overwriting environment copy and rejected paths/branches. It does not create
real project worktrees, install packages or use private environment values.

### Safe branch and worktree cleanup

A branch is not proven finished merely because its worktree is clean, its current
commit is already in `main`, or its remote upstream is gone. A newly prepared branch
can be clean and point at `main` before its first change; after a squash merge, the
original branch tip may not be an ancestor of `main`. Those Git signals are useful
diagnostics, not deletion authority.

`/standup` classifies a local branch as safely deletable only when all of these hold:

1. the worktree has no tracked or untracked changes;
2. GitHub has a merged PR whose `headRefName` exactly matches the branch;
3. the linked board item is not `In progress` (normally it is `Done`);
4. the founder confirms the exact worktree and branch names shown with that evidence.

If there is no exact merged PR, the board still says `In progress`, or any signal
disagrees, the worktree is preserved. The agent reports it as ambiguous and asks
whether the work is intentionally abandoned; it never upgrades ancestry, a gone
upstream, or a broad "clean everything" request into proof that the task shipped.

**The one link that matters is `Closes #N` in the PR body** — that is what ties the
work to its board item and auto-closes it on merge (`/ship` writes it for you). A
branch or commit that mentions `#N` is nice traceability but does nothing on its own.

---

## Draft items vs real issues

- A **real issue** is actionable code work that will get a branch and a PR. It is a
  GitHub issue (so `Closes #N` can link the PR) and auto-lands in `Inbox`.
- A **draft item** is a board-only card with no GitHub issue behind it: a question, a
  raw idea, or a non-code op. It keeps the issue tracker clean.
- **Every issue is a board item, but not every board item is an issue.** You *convert*
  a draft to a real issue the moment someone picks it up and needs a branch, so the
  work can be linked with `Closes #N`.

### When an issue gets created, and by whom

You almost never open a GitHub issue by hand — `/task` decides and does the mechanics.
The rule:

- **Clearly actionable code work → real issue, at capture.** If when you capture it you
  already know it will get a branch and a PR (a bug, a scoped feature), `/task` opens
  the issue now. It lands in `Inbox`.
- **Question / idea / non-code op → draft item, no issue.** It stays a board-only card
  until someone picks it up. Then it is **converted** to a real issue at that moment
  (that is when it earns its `#N` for `Closes #N`).
- **Trivial one-off (a typo, a tiny copy fix) → no issue at all.** Just branch, PR,
  merge. Issues are for work worth tracking or discussing, not for everything.

So: capture with `/task`, let it pick issue-vs-draft, and only real work that will be
branched ever becomes an issue.

### Questions live on the board

A product question you have not settled is `Kind: question`, on the board, not in your
head or a DM. That way the other founder sees it too — it is captured as a draft item.

**Where it sits while open:** parked in `Backlog`, so it stays out of the daily view but
is always findable in the **Questions** view (filter `Kind: question`). It does not
clutter `Ready`, because a question is not work yet.

**How it gets resolved:**

- **By default, at the weekly triage** — you walk the open questions together and
  settle them.
- **By a direct ping if it is urgent** (it blocks work now). Don't wait for the weekly
  for a P0/P1 question; message the other founder, but keep the item on the board so the
  outcome is recorded, not lost in a chat.

**What resolving it produces:** the question turns into either a **task** (if it implies
work — capture it with `/task`) **or** a new file in **`docs/decisions/`** (if it is a
call we made and want to remember the *why* of). Then the question item is closed. A
question never just evaporates — it becomes a task or a decision.

---

## Merging: self-merge, with one exception

A founder may queue their own Ready PR once the required checks pass, the
automatic review process is complete and the founder has read the material
required by the review lane. The founder clicks **Merge when ready**. Agents
never queue a PR. Drafts must stay out of the queue.

**A PR touching a product invariant also needs the other founder's review
before merge.** This includes discreet double opt-in, the ban on open DMs,
women's safety and the handling of personal data and row-level security.
See the decision filter in `AGENTS.md` for the full list of invariants.

**A migration or schema change alone does not require the other founder's
review.** It stays in the sensitive lane. A migration touching an invariant
still requires both founders to read it. See
`docs/decisions/2026-12-20-migration-review.md`.

The card states the review lane. For a fast-lane PR, read the card and its
proof. For a sensitive-lane PR, also read the diff (see "Review lanes" above).

**Start-of-session ritual:** before opening new work, clear the other founder's PRs
marked Ready for review. Draft PRs remain visible as WIP for optional testing and
feedback, but they are not review requests. On an async two-timezone team, ready work
that sits unreviewed while the other person builds on a moving `main` is exactly how
avoidable conflicts and schema drift creep in. Reviewing ready work is the guard-rail,
not busywork — and it is `/standup`'s job to put those PRs in front of you.

---

## Day to day, and the weekly

- **Daily:** open with `/standup`, clear pending reviews, `/pick` a `Ready` item,
  build, `/ship`. Capture anything new that surfaces with `/task` the moment you think
  of it, so it never lives only in your head.
- **Weekly:** a triage pass over the board — drain `Inbox` (set `Kind`/`Area`/`Assignee`/
  `Priority`, move real work to `Ready` or `Backlog`), revisit open `question` items,
  and sanity-check priorities. This is also when raw ideas either become `Ready` work
  or get dropped.

### Shared QA rooms

The shared development database has three permanent test venues:
`/v/test-crowded` contains synthetic profiles for scroll/match testing,
`/v/test-empty` exercises the empty live-room state, and `/v/test-waiting`
exercises the pre-launch waiting room. The first two stay live; the third keeps
an explicit far-future night in `waiting`. All three remain deterministic across
the lifecycle cron and never appear in founder analytics.

Each founder configures the server-only `SUPABASE_SERVICE_ROLE_KEY` in the main checkout's
`.env.local`; `/pick` copies that file into future worktrees. Preview hostnames are separate
browser origins, so anonymous profile UUIDs normally change from branch to branch. `/qa`
detects the current preview's tester from one new non-synthetic check-in; an explicitly
identified UUID may be passed only as a fallback when detection is ambiguous.

Run `/qa` for a read-only health check, venue suggestion, real preview QR, and smoke-test
guide. A confirmed `/qa reset` resets all three rooms and recreates the 36 synthetic
profiles without binding a stale tester. The guarded match scenario detects the founder's
new arrival and prepares a compatible synthetic profile's pre-like separately.

The Supabase development database is shared: every seed/reset replaces the test-room
state for both founders. Coordinate before running it when the other founder may be
testing. The command is test-only, refuses to clear a venue not explicitly marked as
test, and must never be pointed at a real venue.

Synthetic accounts never have a known password. This repository is public, so each seed
gives every account a random password that exists only while the script runs; nothing
signs into these accounts afterwards, and QA drives them through the service role.

Seed, QA and real-database test tooling runs against the development project only.
`scripts/development-target.mjs` holds its project ref as a constant and every such
script, as well as the Playwright fixtures, refuses any other `NEXT_PUBLIC_SUPABASE_URL`
before creating a client. There is nothing to configure and no override: production is
never seeded, reset or used by a test (#367). One exception, for the Playwright
fixtures only: they also accept exactly `http://127.0.0.1:54321` without
credentials, the disposable stack a CI runner starts on its own loopback.
`localhost`, another address, another port and `https` stay refused, and seed,
QA and real-database test scripts keep the development-only rule. A new script that reads
`SUPABASE_SERVICE_ROLE_KEY` must call the guard first; `npm run test:seed-accounts`
fails otherwise.

`npm run seed:rotate-passwords` lists the existing seed accounts (read-only).
`-- rotate --scope test|demo|all --confirm-shared-write` replaces their passwords with
random ones without touching profiles, presence or matches, and `-- verify` fails if any
account still accepts a password template published before #370.

### Venue-pitch demo room

`/v/demo` is a separate, test-marked room for showing Amourette to bar managers. Its
roster (names, French bios, genders, armed positions, optional photos in
`public/demo-profiles/<key>.jpg`) lives in `scripts/demo-venue-roster.mjs`, with its own
seed tag, so `/qa reset` and the QA seed never touch it and it never touches the QA
rooms. `npm run demo:venue` is read-only `status`; `seed`, `arm` and `clear` require
`--confirm-shared-write`. `arm` resets the demo phone's likes, matches and chats, ends any
other human presence (a manager who tried the room) and re-arms the starred profiles.
Keep the demo phone on one browser and this one slug: another slug or a cleared browser
creates a new anonymous user and loses the armed matches.

---

## Worked examples

How real tasks get labelled, and whether they are a draft or a real issue:

| Task | Kind | Area | Draft or issue |
|---|---|---|---|
| "Profile editing doesn't save" | `bug` | `onboarding` | issue |
| "Redesign the room grid layout" | `design` | `room` | issue |
| "Full security audit of the app" | `chore` | `platform` | issue |
| "Write the e2e tests" | `chore` | `platform` | issue |
| "Add the ability to unlike" | `feature` | `room` | issue |
| "Create the Instagram + TikTok accounts" | `chore` | `ops` | issue (non-code) |
| "Privacy policy / GDPR compliance" | `chore` or `question` | `ops` | issue (or draft if still undecided) |
| "Landing page: what do we put on it?" | `question` | `landing` | draft |
| "Supabase US vs EU region?" | `question` | `platform` | draft |
| "Put the right logo everywhere" | `design` | `design-system` | issue |

Read across: `Kind` is the sort of work, `Area` is the part of the product, and the
draft/issue call is simply "is someone about to branch on it?" — questions and raw
ideas stay drafts until the answer is yes.


### Photo moderation deployment and verification (#194)

The photo migration changes behavior on the one shared development database:
`supabase/migrations/20260908000001_photo_moderation.sql` makes profile storage
private and removes participants' direct profile-photo writes. Coordinate the
application deployment with the founders before applying it. Old application
versions cannot upload or render private photos after this cutover.

Before the cutover, configure `SUPABASE_SERVICE_ROLE_KEY` and a random
`PHOTO_CLEANUP_SECRET` in the deployed server environment, and matching Vault `photo_cleanup_secret` and
`photo_cleanup_url` for `/api/profile-photo/cleanup`. The migration schedules the
worker through pg_cron every 15 minutes. Missing Vault configuration leaves the
worker inactive, so verify dispatch and successful deletion of an isolated
expired upload before calling retention operational. Never delete Storage rows
with SQL; file removal goes through the Storage API.

`SUPABASE_SERVICE_ROLE_KEY` is also required for ordinary profile-photo submission.
Set the development key as a sensitive project-level variable for **all Preview
branches**, not only the branch that introduced the server workflow. Production
configuration is separate; branch overrides are reserved for deliberate exceptions.
New previews inherit this default automatically. Redeploy existing previews after
changing environment variables, and verify successful profile creation with an
isolated photo upload on the actual preview. Local/CI tests with their own service
key do not prove the deployed server has its required configuration. Never expose
the key through `NEXT_PUBLIC_*`, browser code or committed environment files.

At a preview-to-production cutover, verify that `PHOTO_CLEANUP_SECRET` is configured
in Vercel's **Production** environment, not only a branch preview, and matches
Vault. Environment changes require a new deployment. The agent handling the
authorized cutover updates the cleanup URL, removes the preview-only bypass,
and verifies an authenticated database dispatch and isolated expired-object
removal on the released origin. A Ready Vercel deployment alone does not prove
that the worker's production authentication is configured.

After founder-authorized schema changes, regenerate the database types and run
security advisors. Preserve the documented type refinements for trigger-supplied
like fields and nullable SQL function results; the generator cannot infer those
behaviors. Check both a fresh authenticated download and the old public
URL for a legacy image. If a public CDN copy remains accessible, resolve cache
invalidation before treating the private-bucket transition as verified.

`npm run test:logic` includes an isolated PostgreSQL migration/authorization test
using PGlite. It verifies SQL transitions, grants, RLS, queue ordering, retention,
null/stale revisions, discovery restrictions, unmatched likes and preserved
presence. Its small substrate does not simulate the full Supabase platform.
`npm run test:e2e` checks for the migration before creating any fixtures and then
uses isolated participant and founder identities to exercise real Storage,
RPC authorization, simultaneous reviews, upload failure, correction, chats and
returning-user flows. It must pass against the shared development schema.

On the Vercel preview, inspect mobile and desktop: initial unverified photo,
voluntary pending/rejected replacement, displayed-photo rejection, resubmission,
cancellation, correction approval, a stale founder detail, photo enlargement,
a report's photo detail, off-night return, next scan, voluntary hiding, and an
independent venue exclusion. Keep discovery and an existing chat open in another
session; verify removal and neutral avatars without a reload, then test
foreground return and reconnect. Do not mark the PR Ready before these checks.

For repeated preview inspection, `E2E_BASE_URL` runs Playwright against that
existing deployment instead of starting localhost. `E2E_DESKTOP=true` also runs a
1440×1000 Chromium project. `E2E_SCREENSHOTS_DIR` saves the photo moderation states
for human/agent visual inspection. For a protected preview, supply
`E2E_VERCEL_BYPASS` from the authorized project's automation credential; the
browser sends it only to the application origin, never Supabase. Do not put the
credential in screenshots, tracked files or PR text. Local and CI fixtures default to `E2E_FIXTURE_AUTH=password`; isolated confirmed
accounts are removed by the same teardown. The common arrival-to-chat journey
always retains its two anonymous participants. Run summaries report both modes.


### Discovery authorization cutover (#227)

`20260918000001_mutual_discovery_authorization.sql` was applied with founder
approval on 2026-09-18 (remote version `20260918192025`). It revokes participant
reads of profile preferences,
adds the owner-only `get_my_profile()` projection, tightens discovery/Storage
access and removes the legacy profile-preview bypass. Coordinate the application
release with both founders: older home/editor/feed queries asking for preferences
fail closed.
Never restore permissive grants to bridge the cutover. The historical venue
preview field remains false; QA uses the permanent venues' compatible attendance.

After authorized application, regenerate database types (retain nullable owner
bio/photo refinements), run security advisors, then the full hosted gate. The
moderation journey includes real participant direct reads, joined reads, forbidden
preference filters, private Storage, removed RPCs and WebSocket payload checks,
reusing existing identities. Verify the arrival-to-chat and #263 departure/return
journeys, owner editing, global room count and stable card ordering. Inspect the
Vercel preview on mobile: compatible/incompatible discovery, owner preferences,
existing chat after preference changes and hidden/rejected photos. Until the
migration, remote checks and preview inspection are complete, keep any PR draft.
