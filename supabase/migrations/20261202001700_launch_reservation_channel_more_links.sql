-- #627: four more reservation-link channels for the December 10 night: friends
-- of friends (`friends`), the Luma listing (`luma`), Paris micro-creators
-- (`creator`) and local groups or communities (`groups`).
--
-- Behaviour change, nothing removed. The closed set only grows: every stored
-- row already satisfies the wider check, the record function keeps ignoring an
-- unknown value, and the founder totals keep every key the live admin page
-- reads, adding four. The live page ignores keys it does not know, so the code
-- in production keeps working on this schema.
alter table private.launch_reservation_channels
  drop constraint launch_reservation_channels_channel_check,
  add constraint launch_reservation_channels_channel_check
    check (channel in ('street','instagram','venue_flyer','venue_story','friends','luma','creator','groups'));

create or replace function public.record_launch_reservation_channel(p_id uuid,p_secret text,p_channel text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null then return false; end if;
  perform private.launch_authorize(p_id,p_secret);
  if p_channel is null or p_channel not in ('street','instagram','venue_flyer','venue_story','friends','luma','creator','groups') then return false; end if;
  insert into private.launch_reservation_channels(reservation_id,channel) values(p_id,p_channel)
    on conflict (reservation_id) do nothing;
  return found;
end $$;
revoke all on function public.record_launch_reservation_channel(uuid,text,text) from public,anon,authenticated;
grant execute on function public.record_launch_reservation_channel(uuid,text,text) to service_role;

create or replace function public.admin_launch_channel_counts(p_night uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if not private.is_admin() then raise exception 'not authorized' using errcode='42501'; end if;
  if p_night is null or not exists(select 1 from public.venue_nights where id=p_night) then raise exception 'unknown night'; end if;
  select jsonb_build_object(
      'street',count(*) filter(where c.channel='street'),'instagram',count(*) filter(where c.channel='instagram'),
      'venue_flyer',count(*) filter(where c.channel='venue_flyer'),'venue_story',count(*) filter(where c.channel='venue_story'),
      'friends',count(*) filter(where c.channel='friends'),'luma',count(*) filter(where c.channel='luma'),
      'creator',count(*) filter(where c.channel='creator'),'groups',count(*) filter(where c.channel='groups'),
      'unspecified',count(*) filter(where c.channel is null))
    into result
    from private.launch_reservations r left join private.launch_reservation_channels c on c.reservation_id=r.id
    where r.night_id=p_night and r.state='confirmed';
  return result;
end $$;
revoke all on function public.admin_launch_channel_counts(uuid) from public,anon,service_role;
grant execute on function public.admin_launch_channel_counts(uuid) to authenticated;
