-- #617: the next-nights email is asked once, on the booking form, and the
-- next-day survey speaks the participant voice (tutoiement). Both change the
-- consent sentence a guest accepts, so each gets its own version.
-- Decision: docs/decisions/2026-11-30-email-and-feedback-asks.md.
--
-- Behaviour: the subscription source and consent CHECKs widened (a new source
-- `reservation`, a new survey version `next-day-survey-v2`; every existing
-- source and version stays valid, so no existing row changes);
-- subscribe_to_marketing_email and submit_launch_survey replaced with the same
-- arguments. The survey now records `next-day-survey-v2`; `next-day-survey-v1`
-- stays valid in storage for any record made before this migration.

alter table public.email_subscriptions
  drop constraint email_subscriptions_source_valid,
  add constraint email_subscriptions_source_valid
    check (source in ('landing','room_popup','waiting_room','subscription_management','empty_room','next_day_survey','reservation'));
alter table public.email_subscriptions
  drop constraint email_subscriptions_consent_contract,
  add constraint email_subscriptions_consent_contract check (
    case source
      when 'landing' then consent_version in ('2026-07-24', 'landing-night-announcements-v2')
      when 'subscription_management' then consent_version in ('email-preferences-v1', 'email-preferences-v2')
      when 'room_popup' then consent_version = 'global-live-night-email-v1'
      when 'waiting_room' then consent_version = 'global-live-night-email-v1'
      when 'empty_room' then consent_version = 'global-live-night-email-v1'
      when 'next_day_survey' then consent_version in ('next-day-survey-v1', 'next-day-survey-v2')
      when 'reservation' then consent_version = 'reservation-next-nights-v1'
      else false
    end
  );

-- Same body as 20261129001400, plus the booking source and the new survey version.
create or replace function public.subscribe_to_marketing_email(p_user_id uuid, p_email text, p_locale text, p_source text, p_consent_version text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  owner_id uuid := p_user_id;
  normalized_email text := lower(private.trim_input(p_email) collate "C");
  previous public.email_subscriptions%rowtype;
  delivery_id uuid;
  is_identical boolean;
begin
  if owner_id is null then raise exception 'Authentication required'; end if;
  if not private.valid_marketing_email(p_email) then
    raise exception 'Invalid email';
  end if;
  if p_locale is null or p_locale not in ('en','fr','es')
    or p_source is null or p_source not in ('landing','room_popup','waiting_room','empty_room','subscription_management','next_day_survey','reservation')
    or p_consent_version is distinct from (case p_source
      when 'landing' then 'landing-night-announcements-v2'
      when 'subscription_management' then 'email-preferences-v2'
      when 'next_day_survey' then 'next-day-survey-v2'
      when 'reservation' then 'reservation-next-nights-v1'
      else 'global-live-night-email-v1'
    end) then
    raise exception 'Invalid subscription input';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  select * into previous from public.email_subscriptions where user_id = owner_id;
  is_identical := previous.user_id is not null
    and previous.status = 'subscribed' and previous.email = normalized_email;

  if is_identical then
    return jsonb_build_object('already_subscribed', true, 'email', normalized_email);
  end if;
  if (select count(*) from public.email_deliveries
      where payload ->> 'user_id' = owner_id::text and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Subscription rate limit exceeded';
  end if;

  insert into public.email_subscriptions (
    user_id, email, locale, source, consent_version, status, subscribed_at, unsubscribed_at
  ) values (
    owner_id, normalized_email, p_locale, p_source, p_consent_version,
    'subscribed', now(), null
  ) on conflict (user_id) do update set
    email = excluded.email, locale = excluded.locale, source = excluded.source,
    consent_version = excluded.consent_version, status = 'subscribed',
    subscribed_at = excluded.subscribed_at, unsubscribed_at = null;

  insert into public.email_deliveries (
    kind, recipient_email, locale, payload, idempotency_key, status
  ) values (
    'welcome', normalized_email, p_locale,
    jsonb_build_object('user_id', owner_id),
    'welcome:' || owner_id::text || ':' || extract(epoch from now())::text,
    case when exists (
      select 1 from public.email_suppressions where email = normalized_email
    ) then 'suppressed' else 'queued' end
  ) returning id into delivery_id;

  return jsonb_build_object(
    'already_subscribed', false, 'email', normalized_email, 'delivery_id', delivery_id
  );
end;
$function$;

revoke all on function public.subscribe_to_marketing_email(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.subscribe_to_marketing_email(uuid, text, text, text, text) to service_role;

-- Same body as 20261129001400, recording the survey's new consent version.
create or replace function public.submit_launch_survey(p_link uuid,p_token text,p_matched text,p_talked text,p_at_ease text,
  p_heard text,p_next_night boolean,p_user uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare l private.launch_survey_links; r private.launch_reservations; subscription jsonb;
begin
  if (p_matched is not null and p_matched not in ('yes','no')) or (p_talked is not null and p_talked not in ('yes','no'))
    or (p_at_ease is not null and p_at_ease not in ('yes','somewhat','no'))
    or (p_heard is not null and p_heard not in ('friend','instagram','venue','street','other'))
    or p_next_night is null or (p_next_night and p_user is null)
    or (num_nonnulls(p_matched,p_talked,p_at_ease,p_heard)=0 and not p_next_night) then
    raise exception 'invalid survey answer' using errcode='22023';
  end if;
  perform private.launch_secret_hash(p_token);
  select * into l from private.launch_survey_links where mail_id=p_link for update;
  if not found or l.token_hash<>private.launch_secret_hash(p_token) then return jsonb_build_object('status','invalid'); end if;
  if l.answered then return jsonb_build_object('status','answered'); end if;
  if l.expires_at<=clock_timestamp() then return jsonb_build_object('status','expired'); end if;
  if num_nonnulls(p_matched,p_talked,p_at_ease,p_heard)>0 then
    insert into private.launch_survey_totals as t(night_id,answers,matched_yes,matched_no,talked_yes,talked_no,at_ease_yes,at_ease_somewhat,
        at_ease_no,heard_friend,heard_instagram,heard_venue,heard_street,heard_other)
      values(l.night_id,1,(p_matched is not distinct from 'yes')::int,(p_matched is not distinct from 'no')::int,(p_talked is not distinct from 'yes')::int,(p_talked is not distinct from 'no')::int,(p_at_ease is not distinct from 'yes')::int,
        (p_at_ease is not distinct from 'somewhat')::int,(p_at_ease is not distinct from 'no')::int,(p_heard is not distinct from 'friend')::int,(p_heard is not distinct from 'instagram')::int,(p_heard is not distinct from 'venue')::int,
        (p_heard is not distinct from 'street')::int,(p_heard is not distinct from 'other')::int)
    on conflict (night_id) do update set answers=t.answers+1,matched_yes=t.matched_yes+excluded.matched_yes,matched_no=t.matched_no+excluded.matched_no,
      talked_yes=t.talked_yes+excluded.talked_yes,talked_no=t.talked_no+excluded.talked_no,at_ease_yes=t.at_ease_yes+excluded.at_ease_yes,
      at_ease_somewhat=t.at_ease_somewhat+excluded.at_ease_somewhat,at_ease_no=t.at_ease_no+excluded.at_ease_no,
      heard_friend=t.heard_friend+excluded.heard_friend,heard_instagram=t.heard_instagram+excluded.heard_instagram,
      heard_venue=t.heard_venue+excluded.heard_venue,heard_street=t.heard_street+excluded.heard_street,heard_other=t.heard_other+excluded.heard_other;
  end if;
  update private.launch_survey_links set answered=true where reservation_id=l.reservation_id;
  if p_next_night then
    select * into r from private.launch_reservations where id=l.reservation_id;
    subscription:=public.subscribe_to_marketing_email(p_user,r.email,r.locale,'next_day_survey','next-day-survey-v2');
  end if;
  return jsonb_build_object('status','recorded','delivery_id',subscription->>'delivery_id');
end $$;

revoke all on function public.submit_launch_survey(uuid,text,text,text,text,text,boolean,uuid) from public,anon,authenticated;
grant execute on function public.submit_launch_survey(uuid,text,text,text,text,text,boolean,uuid) to service_role;
