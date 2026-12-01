-- #617: a guest who leaves the night is offered the feedback form on the screen
-- after leaving. Leaving stays one tap and comes first (it is a safety action),
-- so the feedback can arrive after the presence has ended.
-- Decision: docs/decisions/2026-11-30-email-and-feedback-asks.md.
--
-- Behaviour: submit_venue_feedback replaced with the same arguments. The caller's
-- own presence of this night is accepted whether or not it has ended, as long
-- as the night itself is still open and the caller was not removed from it.
-- Unchanged: one feedback per guest and night (unique index), 1 to 500
-- characters, the night must be waiting or live and before its closing time.
-- No existing row changes.

create or replace function public.submit_venue_feedback(p_presence_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  own_presence public.presence%rowtype;
  result_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to submit feedback.' using errcode = '42501';
  end if;
  if p_presence_id is null or not private.valid_input_text(p_body, 500, true) then
    raise exception 'Feedback must be between 1 and 500 characters.' using errcode = '22023';
  end if;

  select p.* into own_presence
  from public.presence p
  join public.venue_nights vn on vn.id = p.venue_night_id
  where p.id = p_presence_id and p.profile_id = auth.uid()
    and vn.terminal_at is null and now() < vn.closes_at
    and vn.status in ('waiting', 'live')
    and not exists (
      select 1 from public.venue_ejections e
      where e.venue_night_id = p.venue_night_id and e.profile_id = p.profile_id
        and (e.expires_at is null or clock_timestamp() < e.expires_at)
    )
  for update of p;
  if not found then
    raise exception 'You must have joined this night to submit feedback.' using errcode = '42501';
  end if;

  insert into public.venue_feedback (profile_id, venue_night_id, body)
  values (auth.uid(), own_presence.venue_night_id, private.trim_input(p_body))
  returning id into result_id;
  return result_id;
exception when unique_violation then
  raise exception 'You have already shared feedback for this night.' using errcode = '23505';
end;
$$;
revoke execute on function public.submit_venue_feedback(uuid, text) from public, anon;
grant execute on function public.submit_venue_feedback(uuid, text) to authenticated;
