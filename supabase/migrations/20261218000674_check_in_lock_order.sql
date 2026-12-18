-- #674: arrivals and likes aborted each other (PostgreSQL deadlock, 40P01).
--
-- Behaviour change: five functions replaced with the same signature, owner and
-- grants, and one trigger redefined under the same name, table, timing and
-- function (it now also reads the rows of its statement). No table, column, row
-- or policy changes; nothing to backfill.
--
-- Lock order of a night. A function takes only the locks it needs, and never an
-- earlier one after a later one:
--   1. the like-eligibility barrier (#231): exclusive through
--      private.lock_like_eligibility(), shared by likes and the room feed;
--   2. the night row in public.venue_nights;
--   3. the conversation lock of one match (new here, see d);
--   4. the per-guest statistics rows of private.night_people, in person order.
-- Several functions lock the night row and never take the barrier: statistics
-- collection (private.lock_stats_night), public.record_venue_scan, the founder
-- report (public.admin_venue_night_report, private.finalize_night_report) and
-- the launch reservation locks. That is in order. What is not is to reach the
-- barrier while already holding the night row.
--
-- What was out of order:
--
-- a. public.check_in locked the night row first and reached the barrier only
--    through the presence trigger. 20260918000002 had put the barrier first;
--    20261124000481 rewrote the function from an older body and lost the call.
--    A like holds its share of the barrier and then needs the night row, so an
--    arrival and a like waited for each other. A profile finished during the
--    night takes the barrier, then the night row, with the same result.
--
-- b. private.lock_stats_night took the night row FOR UPDATE for every like,
--    match, message and statistics write. A like already holds a key-share lock
--    on that row (the foreign key of its request receipt), so two unrelated
--    likes each waited for the other to release it. Collection only needs the
--    night not to end underneath it: FOR SHARE. Every other function that locks
--    the row keeps FOR UPDATE: the transitions that end, pause, launch or
--    reschedule a night, and also check_in, record_venue_scan, eject_from_venue,
--    the founder report and the launch reservation locks. Each of them waits for
--    the interactions in flight, and an interaction that waited for a transition
--    sees the terminal state: nothing lands after the end, as before.
--
-- c. With the night row shared, two likes can reach the statistics rows at the
--    same time. private.collect_interaction updated the sender's row, then the
--    receiver's: three likes in a ring (A to B, B to C, C to A) could each hold
--    one row and wait for the next. Both rows are now locked in person order
--    before they are counted.
--
-- d. With the night row shared, the two guests of a match can send their first
--    messages at the same time. private.upsert_conversation_event counts the
--    messages of the match, then writes the count: each message counted only
--    itself, and the one that waited on the other's row overwrote it with one
--    message, one sender and no reply. The count is now taken under a lock of
--    that match alone, so messages of other matches do not wait for each other.
--    Two things follow from holding a lock per match:
--    - one statement may write to several matches (the insert policy allows a
--      guest a multi-row insert), and two statements naming the same matches in
--      opposite orders would each hold one and wait for the other. The message
--      trigger therefore locks every match of its statement first, in one order;
--    - waiting for the other guest's message is a wait after the night was
--      tested. A message that waited is tested again on the clock, as it was
--      when the exclusive night row made it wait before that test.
--
-- Two more defects of public.check_in, fixed in the same body:
--
-- e. An arrival that waited for a lock past the end of the night got in: now()
--    is the time the transaction started, and the condition on closes_at is read
--    before the wait on the row. Its presence came after the night's report. The
--    night is now judged on the clock once both locks are held, and once more
--    after the writes: a guest coming from another venue closes her presence
--    there, which waits for that venue's night row. A late arrival is refused
--    and everything it wrote is rolled back with it, that presence included.
--
-- f. An arrival holds the barrier while it waits for the night row, which stops
--    likes in every venue. An arrival that cannot succeed (no open night, no
--    adult-confirmed profile, removed from the night) is now refused before the
--    barrier, with the same message, in the same order as under the locks.
--    An arrival that can succeed still holds the barrier while it waits for its
--    night row, which it did not before this file: a measured regression, left
--    open in docs/decisions/2026-12-18-night-lock-order.md.

create or replace function private.lock_stats_night(p_id uuid) returns boolean
language plpgsql security definer set search_path=public,private as $$
declare n public.venue_nights;
begin
  -- Shared with the other interactions of the night; exclusive of its end.
  select * into n from public.venue_nights where id=p_id for share;
  return found and n.terminal_at is null and clock_timestamp()<n.closes_at;
end;
$$;

create or replace function private.collect_interaction() returns trigger
language plpgsql security definer set search_path=public,private as $$
declare night_id uuid;
begin
 if tg_table_name='likes' then
   -- Person order, whoever sends: no ring of likes can wait on itself.
   perform 1 from private.night_people where venue_night_id=new.venue_night_id
     and person_id in(new.liker_id,new.liked_id) order by person_id for no key update;
   update private.night_people set likes_sent=likes_sent+1 where venue_night_id=new.venue_night_id and person_id=new.liker_id;
   update private.night_people set likes_received=likes_received+1 where venue_night_id=new.venue_night_id and person_id=new.liked_id;
 elsif tg_table_name='matches' then
   insert into private.night_conversations(match_id,venue_night_id) values(new.id,new.venue_night_id);
   perform 1 from private.night_people where venue_night_id=new.venue_night_id
     and person_id in(new.profile_a,new.profile_b) order by person_id for no key update;
   update private.night_people set matches=matches+1,first_match_at=coalesce(first_match_at,new.created_at)
   where venue_night_id=new.venue_night_id and person_id in(new.profile_a,new.profile_b);
 else
   select venue_night_id into night_id from public.matches where id=new.match_id;
   update private.night_conversations set started=true,
     replied=replied or (first_sender is not null and first_sender<>new.sender_id),
     first_sender=coalesce(first_sender,new.sender_id) where match_id=new.match_id and venue_night_id=night_id;
 end if;
 return new;
end;
$$;

-- Body identical to 20260717000002_founder_analytics.sql apart from the lock.
create or replace function private.upsert_conversation_event(p_match_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = public, private
as $$
declare
  match_venue_id uuid;
  venue_timezone text;
  conversation_night date;
  first_message record;
  aggregate_row record;
begin
  -- One count at a time for this match. The statements below start after the
  -- wait, so they see the message of whoever held the lock. Taken after the
  -- night row (shared by the message's statistics guard), before any
  -- conversation row. The message trigger already holds it, with the lock of
  -- every other match of its statement; another caller takes it here.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('conversation-event:'||p_match_id::text,0));

  select m.venue_id, v.timezone
    into match_venue_id, venue_timezone
  from public.matches m
  join public.venues v on v.id = m.venue_id
  where m.id = p_match_id;

  if match_venue_id is null then
    return;
  end if;

  select msg.sender_id, msg.created_at
    into first_message
  from public.messages msg
  where msg.match_id = p_match_id
  order by msg.created_at asc
  limit 1;

  if first_message.created_at is null then
    return;
  end if;

  select
    count(*)::integer as message_count,
    count(distinct msg.sender_id)::integer as participant_count,
    min(msg.created_at) filter (where msg.sender_id <> first_message.sender_id) as replied_at
    into aggregate_row
  from public.messages msg
  where msg.match_id = p_match_id;

  conversation_night := (private.night_ends_at(first_message.created_at, venue_timezone))::date;

  insert into public.venue_conversation_events (
    match_id,
    venue_id,
    night,
    first_message_at,
    first_sender_id,
    replied_at,
    reciprocal_at,
    engaged_at,
    message_count,
    participant_count
  )
  values (
    p_match_id,
    match_venue_id,
    conversation_night,
    first_message.created_at,
    first_message.sender_id,
    aggregate_row.replied_at,
    case when aggregate_row.participant_count >= 2 then aggregate_row.replied_at end,
    case
      when aggregate_row.participant_count >= 2 and aggregate_row.message_count >= 6
      then now()
    end,
    aggregate_row.message_count,
    aggregate_row.participant_count
  )
  on conflict (match_id) do update
    set replied_at = coalesce(public.venue_conversation_events.replied_at, excluded.replied_at),
        reciprocal_at = coalesce(public.venue_conversation_events.reciprocal_at, excluded.reciprocal_at),
        engaged_at = coalesce(public.venue_conversation_events.engaged_at, excluded.engaged_at),
        message_count = excluded.message_count,
        participant_count = excluded.participant_count,
        updated_at = now();
end;
$$;

-- Was: perform private.upsert_conversation_event(new.match_id); return new;
create or replace function public.record_message_analytics()
  returns trigger
  language plpgsql
  security definer
  set search_path = public, private
as $$
declare
  lock_key bigint;
  night_id uuid;
begin
  -- Every match this statement writes to, locked before anything is written
  -- about any of them, in the order of the lock keys: two statements cannot each
  -- hold one match and wait for the other. Runs for each row; from the second
  -- row on, the locks are already held.
  for lock_key in
    select distinct pg_catalog.hashtextextended('conversation-event:'||sent.match_id::text,0)
    from sent_messages sent order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(lock_key);
  end loop;
  -- That was this message's last wait: the night is tested again on the clock,
  -- with the refusal of private.guard_stats_interaction.
  select venue_night_id into night_id from public.matches where id=new.match_id;
  if not private.lock_stats_night(night_id) then
    raise exception 'venue night ended' using errcode='42501';
  end if;
  perform private.upsert_conversation_event(new.match_id);
  return new;
end;
$$;

-- Same name, table, timing, level and function as in
-- 20260717000002_founder_analytics.sql, so it fires where it did among the
-- triggers of public.messages. Added: the rows of the statement. A statement
-- that inserts no row fires no row trigger, so it still does nothing.
create or replace trigger messages_record_analytics
  after insert on public.messages
  referencing new table as sent_messages
  for each row execute function public.record_message_analytics();

-- Writes identical to 20261124000481_check_in_keeps_hidden_status.sql. What
-- changes is around them: the refusals are tested first without any lock, then
-- under the barrier and the night row, and the end of the night once more after
-- the writes.
create or replace function public.check_in(p_venue_id uuid)
  returns public.presence
  language plpgsql security definer set search_path=public,private
as $$
declare me uuid:=auth.uid(); night public.venue_nights; result public.presence; eligible integer;
  visible boolean;
begin
  if me is null then raise exception 'not authenticated'; end if;
  -- An arrival that cannot succeed is refused here, before it queues at the
  -- barrier: waiting there for a night row held elsewhere would stop likes in
  -- every venue. Same tests, same order and same messages as under the locks,
  -- so a caller learns nothing it did not learn before.
  select * into night from public.venue_nights where venue_id=p_venue_id and terminal_at is null
    and status in ('waiting','live') and clock_timestamp()<closes_at;
  if not found then raise exception 'venue not open'; end if;
  if not exists (select 1 from public.profiles p join public.profile_private pp on pp.id=p.id
                 where p.id=me and pp.adult_confirmed_at is not null) then
    raise exception 'complete adult-confirmed profile required';
  end if;
  if exists(select 1 from public.venue_ejections where profile_id=me and venue_night_id=night.id
    and (expires_at is null or expires_at>now())) then raise exception 'ejected from venue'; end if;

  -- #231, #674: the eligibility barrier before the night row, as every other
  -- entry point that takes both. The presence writes below ask for it anyway.
  perform private.lock_like_eligibility();
  select * into night from public.venue_nights where venue_id=p_venue_id and terminal_at is null
    and status in ('waiting','live') and clock_timestamp()<closes_at for update;
  -- The time it is now that both locks are held. now() is the time the
  -- transaction started, and the condition above is read before the wait on the
  -- row: neither sees a night that ended while this call waited. The night row
  -- is held from here, so the night's report is built after this call ends.
  if not found or clock_timestamp()>=night.closes_at then raise exception 'venue not open'; end if;
  -- Everything above may have changed during the waits.
  if not exists (select 1 from public.profiles p join public.profile_private pp on pp.id=p.id
                 where p.id=me and pp.adult_confirmed_at is not null) then
    raise exception 'complete adult-confirmed profile required';
  end if;
  if exists(select 1 from public.venue_ejections where profile_id=me and venue_night_id=night.id
    and (expires_at is null or expires_at>now())) then raise exception 'ejected from venue'; end if;
  update public.presence set left_at=now() where profile_id=me and left_at is null
    and venue_night_id<>night.id;
  update public.presence set last_seen_at=now() where profile_id=me and left_at is null
    and venue_night_id=night.id returning * into result;
  if not found then
    select p.is_visible into visible from public.presence p
    where p.profile_id=me and p.venue_night_id=night.id
    order by p.checked_in_at desc, p.left_at desc nulls first limit 1;
    insert into public.presence(profile_id,venue_id,venue_night_id,is_visible)
      values(me,p_venue_id,night.id,coalesce(visible,true)) returning * into result;
  end if;
  if night.status='waiting' then
    select count(*)::integer into eligible from public.presence p
    join public.profiles pr on pr.id=p.profile_id
    join public.profile_private pp on pp.id=p.profile_id
    where p.venue_night_id=night.id and p.left_at is null and pp.adult_confirmed_at is not null;
    if eligible >= night.launch_threshold then
      perform private.transition_venue_night(night.id,'launched','threshold',null);
    end if;
  end if;
  -- The writes above can wait too: closing a presence in another venue waits for
  -- that venue's night row. An arrival that is late by now is refused, and what
  -- it wrote goes with it: the guest stays where she was.
  if clock_timestamp()>=night.closes_at then raise exception 'venue not open'; end if;
  return result;
end;
$$;
