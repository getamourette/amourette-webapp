-- One-off data change: the first night ends at midnight Paris time, not 23:00.
-- Decision and reason: docs/decisions/2026-12-10-first-night-closes-at-midnight.md.
--
-- Behaviour: one row of public.venue_nights, closes_at only. No function, no
-- trigger definition and no other row changes. Changing the end of a night once
-- its bookings are open is not a founder command yet (#604), so this file does
-- it once, for this night, before it opens.
--
-- It acts only when the night is exactly as expected: this id, not ended, not
-- opened yet, still ending at the previous time. On an empty database, on
-- development, or once the night has opened, it does nothing.
--
-- It never fails the release. If anything refuses the change (a missing
-- right, a lock that is not granted in time, a constraint), the inner block is
-- rolled back as a whole, the booking schedule guard is back in place, and the
-- night keeps its previous end.
--
-- private.launch_night_guard refuses any schedule change once bookings are
-- open. It is switched off for this one statement and back on in the same
-- transaction: the lock that takes keeps every other writer of the table out
-- until the commit, so no other change can pass without the guard. The barrier
-- of like eligibility is taken first, in the order private.transition_venue_night
-- takes it, so this cannot wait on a night transition that waits on it.
do $$
declare
  target constant uuid := 'b42a5746-aae3-4526-8d89-28ebe4379212';
  previous_end constant timestamptz := '2026-12-10T22:00:00Z';
  new_end constant timestamptz := '2026-12-10T23:00:00Z';
  changed integer := 0;
begin
  begin
    if not exists (
      select 1 from public.venue_nights
      where id = target and terminal_at is null and opened_at is null and closes_at = previous_end
    ) then
      raise notice 'first night end: nothing to change here';
      return;
    end if;
    perform private.lock_like_eligibility();
    alter table public.venue_nights disable trigger launch_night_guard;
    update public.venue_nights set closes_at = new_end
    where id = target and terminal_at is null and opened_at is null and closes_at = previous_end;
    get diagnostics changed = row_count;
    alter table public.venue_nights enable trigger launch_night_guard;
  exception when others then
    changed := 0;
    raise warning 'first night end left as it was: % (%)', sqlerrm, sqlstate;
  end;
  raise notice 'first night end: % row changed', changed;
end $$;
