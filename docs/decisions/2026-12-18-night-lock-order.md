# One lock order for a night, and what an arrival or a message is judged on

Decided 2026-12-18 while fixing #674 (arrivals, likes and profile completion
aborting each other with PostgreSQL deadlocks). Technical decision, no product
change. The founder approves it by merging the pull request that carries this
file. One consequence is a measured regression that the founder has not
accepted: it is left open at the end of this file, not decided here.

**Context.** Three things share a night: the database-wide like-eligibility
barrier (#231), the night's row in `venue_nights`, and the rows that collect its
statistics. They were not always taken in the same order. `check_in` locked the
night row and reached the barrier afterwards through the presence trigger, after
a migration rewrote it from an older body; a like takes the barrier first. And
`private.lock_stats_night` locked the night row `FOR UPDATE` for every like,
match and message, while a like already holds a key-share lock on that row. On a
local PostgreSQL 17 with every migration replayed, 60 simultaneous likes between
unrelated guests lost 58 of them.

**Decision.**

- **One order: barrier, night row, conversation locks, collection rows.** A
  function takes only the locks it needs, never an earlier one after a later
  one. Not every function takes the barrier: statistics collection,
  `record_venue_scan`, the founder report and the launch reservation locks lock
  the night row alone. What is forbidden is to reach the barrier while holding
  the night row.
- **Statistics collection shares the night row** (`FOR SHARE`). Every other
  function that locks it keeps `FOR UPDATE`: the transitions that launch, pause,
  end or reschedule a night, and also `check_in`, `record_venue_scan`,
  `eject_from_venue`, the founder report and the launch reservation locks. A
  transition therefore still waits for every interaction in flight, and an
  interaction that waited for it still sees the terminal state.
- **What the night row no longer serialises is serialised on a narrower lock.**
  Like and match counts lock the two guests' `private.night_people` rows in
  `person_id` order. The conversation of a match is counted under an advisory
  lock of that match (`conversation-event:<match id>`). The message trigger
  takes that lock for every match its statement writes to, in the order of the
  lock keys, before anything is written about any of them.
- **Whatever waits is judged again on the clock, with `clock_timestamp()`.**
  `check_in` first refuses, without any lock, what cannot succeed (no open
  night, no adult-confirmed profile, removed for the night); it tests everything
  again once it holds the barrier and the night row; and it tests the end of the
  night once more after its writes, which can wait too. A late arrival is
  refused and its writes are rolled back with it. A message is tested again
  after it waited for its conversation locks, with the refusal it always had
  (`42501`, "venue night ended").
- **The concurrency test bench decides offline where it connects.** The test
  database URL is turned into explicit connection fields before any client
  exists; only the objects that step returned are accepted afterwards, and the
  cases accept only the scratch database the helper created.

**Why.**

- *Sharing rather than reordering.* Two likes between unrelated guests have
  nothing to exclude each other for; they only need the night not to end
  underneath them. `FOR SHARE` gives exactly that and keeps the end exclusive.
  Putting the barrier before the night row everywhere was not enough alone:
  with `FOR UPDATE`, two likes still deadlocked on the key-share lock each
  already held.
- *Narrow locks for what sharing exposed.* The exclusive night row did three
  jobs nobody had named. It kept three likes in a ring from each holding one
  guest's row and waiting for the next. It made the two guests of a match count
  their first messages one after the other: without it each counted only its
  own, and the conversation event kept one message, one sender and no reply. And
  it made every message wait *before* the night was tested, so a message never
  landed after the end. Each job now has its own lock or its own test; none of
  them makes every message of the night wait again.
- *Every match of a statement, in one order.* The insert policy lets a guest
  send several messages in one statement, to several matches. Any lock taken
  match by match in the order of the rows lets two statements, naming the same
  matches in opposite orders, each hold one and wait for the other. The
  conversation rows and the collection rows are written under the conversation
  locks, so ordering those locks orders everything behind them.
- *A row trigger that reads its statement, not a statement trigger.*
  `messages_record_analytics` keeps its name, table, timing and function, so it
  fires where it did, before the statistics trigger that must write under its
  locks; it only gains the rows of the statement (`referencing new table`). A
  statement-level trigger fires after every row-level one, too late to order
  what they lock, and would have meant rewriting the statistics trigger as well.
  A statement that inserts no row fires no row trigger and does nothing.
- *The clock, after the waits.* `now()` is the time the transaction started and
  does not move while a call waits. A condition written in the query that locks
  a row is read before the wait on that row, and is read again only if the row
  changed. A test placed before a wait says nothing about the time after it.
- *Refusing before the barrier.* An arrival holds the barrier exclusively while
  it waits for its night row, and every like in every venue needs the barrier.
  An account that will be refused anyway must not queue there. The tests, their
  order and their messages are the ones the function already had, so a caller
  learns nothing new.
- *An advisory lock rather than the match row.* Sending a message already holds
  a key-share lock on its match (foreign key). A stronger lock on that row would
  add conflicts with whatever else locks or updates a match; the advisory lock
  conflicts with nothing but another count of the same match.
- *No URL for a client, and identity rather than shape.* The PostgreSQL driver
  lets a URL parameter (`?host=`, `?port=`) replace the address, and reads its
  options wherever an object has them, inherited ones included. A check on the
  URL's host, or on an object's own fields, says nothing about where a client
  built from it connects. These tests create roles and databases as a superuser.

**What is proven, and what is not.**

- Proven on PostgreSQL 17 with concurrent sessions, each case seen failing
  first: an arrival that waited past the end of the night for the barrier, for
  its night row, or for the night row of the venue it leaves is refused, writes
  nothing that stays, and the guest keeps the presence she had; a message that
  waited for the other guest's message past the end is refused and the first
  message is kept; the night's report then matches what is stored.
- Not proven: that no other wait exists. The last test of an arrival comes after
  all its writes and the last test of a message after its last lock, so a wait
  nobody listed is covered for arrivals and would have to sit in the two writes
  that follow the test for messages. The time a call spends between its last
  test and its commit is not covered; no lock is waited for there in the cases
  played.
- These are local SQL observations. They say what no longer aborts; they are not
  a capacity measure of a hosted project (#639 stays open).

**Limits.**

- The first refusal of an arrival is made on what is committed when the call
  starts. An arrival sent before its own profile is committed, or a moment
  before the night opens, is refused where it used to wait and succeed. The
  venue page sends the arrival after it has read the profile.
- A removal that expires is still tested with `now()`, as before: an arrival
  that waited past the end of its removal is refused once more and can retry.
- A late arrival or message that is refused has done its work for nothing. It is
  the price of testing after the wait rather than holding the night exclusively.
- Two advisory keys can collide (64-bit hash). Two matches would then count one
  after the other: slower, never wrong, and the order of the keys still holds.
- Messages to several matches sent in separate statements of one transaction
  take their locks statement by statement. A guest's session cannot do that
  (one statement per request); server code that would must sort its matches.
- The test bench guard refuses a server that holds an unexpected database, but
  the platform roles it creates belong to the server. It is for disposable
  servers only, and says so.

**Open, for the founder to decide: a like in one venue can now wait for an
arrival in another.** This is a regression measured against `e601691`, not an
accepted limit.

- *What changed.* With the barrier taken first, an arrival that can succeed
  holds the barrier while it waits for its night row. If that row is held (a
  founder reading the night's report, a transition in progress), likes and
  candidate reads in other venues can wait behind that arrival. On `e601691` the same arrival waited for the row without holding the
  barrier, and a like in another venue was not delayed. Measured by
  `scripts/test-lock-order-concurrency.mjs` (`arrivalThatCanSucceed`): the like
  in the other venue is `blocked` here and `settled` on `e601691`. Both calls
  succeeded after release in this test. Longer waits may lead to timeouts.
- *Why it is still in this change.* It is the other side of the order that
  removes the deadlock: an arrival that reaches the barrier after the night row
  is what aborted likes. Arrivals that cannot succeed no longer queue at all.
- *Not decided here.* Whether the delay is acceptable as it is, or whether what
  holds a night row for long (the founder report first) should stop holding it,
  hold it for less, or give up after a bounded wait. Each option changes
  something outside `check_in` and outside #674; none is taken in this change.

**Guards.** `scripts/test-like-lock-authorization-sql.mjs` reads the catalog
after every migration: a function that locks the night row before the barrier,
an arrival that asks for the barrier before it is refused or does not end on the
clock test, a message trigger that does not lock its statement's matches in
order or does not test the night again, or a conversation counted without its
lock fails there. `scripts/test-lock-order-concurrency.mjs` plays each case with
concurrent sessions on PostgreSQL 17, inside `npm run test:like-concurrency`.
`scripts/test-replayed-database-guard.mjs` covers the test bench guard without
opening a connection.
