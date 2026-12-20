# A migration alone no longer requires the other founder's review

**Date:** 2026-12-20

## Decision

A migration or schema change stays in the sensitive lane. The founder who
decides whether to merge reads the diff after CI and automatic review. A
second founder's review is required only when the PR touches a product
invariant, including discreet double opt-in, the ban on open DMs, women's
safety or the handling of personal data and row-level security.

This supersedes only the schema and migration exception in the 2026-07-22
self-merge decision in `docs/decisions.md`. The product invariant exception
and the review lanes in `2026-11-25-review-lanes.md` remain in force.

## Why

The July rule protected a shared database against changes that were hard
to undo. Requiring both founders to read every migration delays routine
changes across time zones even when no product invariant is involved.

CI checks migration kinds and replays migrations. Automatic review covers
the migration rules, and the merging founder still reads the change. The
founder queues the merge. The release workflow applies migrations to
development and then production before deployment. Agents never merge
or apply migrations by hand to a hosted database.

This decision changes no GitHub protection, ruleset or required check.
