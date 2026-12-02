import { readFileSync } from 'node:fs';
import { randomUUID, randomBytes } from 'node:crypto';
import { installLikeSchema } from './like-test-database.mjs';
const read = path => readFileSync(path, 'utf8');
export const accessUntilNightEndMigration = 'supabase/migrations/20261123000476_launch_access_until_night_end.sql';
export const remindersMigration = 'supabase/migrations/20261129001200_launch_reservation_reminders.sql';
export const depositGuardsMigration = 'supabase/migrations/20261124000477_launch_deposit_guards.sql';
export const recoveryLimitsMigration = 'supabase/migrations/20261128000510_launch_recovery_mail_limits.sql';
export const founder = '00000000-0000-0000-0000-000000000182';
export const stranger = '00000000-0000-0000-0000-000000000184';
export async function installLaunchSchema(db, { existing = false, lifecycleMail = true, accessUntilNightEnd = true } = {}) {
  if (!existing) await installLikeSchema(db);
  // Reuse production input validators without the unrelated #77 alterations.
  const validation = read('supabase/migrations/20260909000003_input_validation_contract.sql');
  await db.query(validation.slice(0, validation.indexOf('-- Runs before existing')));
  await db.query(read('supabase/migrations/20261007000001_launch_reservations.sql'));
  await db.query(read('supabase/migrations/20261007000002_launch_stripe.sql'));
  await db.query(read('supabase/migrations/20261007000004_launch_arrival_qr.sql'));
  await db.query(read('supabase/migrations/20261013000001_launch_operations.sql'));
  await db.query(read('supabase/migrations/20261013000002_launch_refund_observations.sql'));
  await db.query(read('supabase/migrations/20261013000003_launch_staff_arrivals.sql'));
  await db.query(`alter table public.venues add column if not exists name text not null default 'Test venue', add column if not exists city text;
    create table if not exists public.email_suppressions(email text primary key);`);
  await db.query(read('supabase/migrations/20261013000004_launch_guest_booking.sql'));

  await db.query(read('supabase/migrations/20261016000001_launch_participant_cancellation.sql'));

  if (lifecycleMail) await db.query(read('supabase/migrations/20261017000001_launch_lifecycle_mail.sql'));

  await db.query(read('supabase/migrations/20261025000001_launch_reservation_hardening.sql'));
  await db.query(read('supabase/migrations/20261116000001_launch_reservation_gender.sql'));
  await db.query(read('supabase/migrations/20261116000002_launch_unpaid_hold_cap.sql'));
  await db.query(read('supabase/migrations/20261123000001_launch_arrival_early_window.sql'));
  await db.query(read('supabase/migrations/20261123000002_superseded_launch_access.sql'));
  if (accessUntilNightEnd) await db.query(read(accessUntilNightEndMigration));
  await db.query(read('supabase/migrations/20261124000472_booking_event_without_venue_id.sql'));
  if (accessUntilNightEnd) await db.query(read(depositGuardsMigration));
  if (lifecycleMail) await db.query(read('supabase/migrations/20261126000489_launch_mail_founder_resend.sql'));
  await db.query(read('supabase/migrations/20261128000484_reservation_search_folds_accents.sql'));
  if (lifecycleMail) await db.query(read(recoveryLimitsMigration));
  await db.query(read('supabase/migrations/20261129001101_launch_reservation_channel.sql'));
  await db.query(read('supabase/migrations/20261129001600_launch_next_booking_event.sql'));
  await db.query(read('supabase/migrations/20261129001700_launch_landing_visibility.sql'));
  await db.query(read('supabase/migrations/20261202001700_launch_reservation_channel_more_links.sql'));
  if (lifecycleMail && accessUntilNightEnd) await db.query(read(remindersMigration));

  for (const id of [founder,stranger]) await db.query('insert into auth.users values($1) on conflict do nothing',[id]);
  await db.query('insert into admins(user_id) values($1) on conflict do nothing',[founder]);
}
export async function asRole(db, role, sql, args = [], user = null) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user ?? '']);
  await db.query(`set role ${role}`);
  let failure;
  try { return (await db.query(sql,args)).rows; }
  catch(error) { failure=error; throw error; }
  finally { try { await db.query('reset role'); } catch(error) { if(!failure) throw error; } }
}
export const service = (db,sql,args=[]) => asRole(db,'service_role',sql,args);
export const admin = (db,sql,args=[]) => asRole(db,'authenticated',sql,args,founder);
export async function fixture(db, { capacity=1, start='4 days', end='4 days 4 hours', opens='-1 hour' }={}) {
  const venue=randomUUID(),night=randomUUID();
  await db.query('insert into venues(id,timezone,name) values($1,\'Europe/Paris\',\'Test venue\')',[venue]);
  await db.query(`insert into venue_nights(id,venue_id,waiting_opens_at,guaranteed_launch_at,closes_at,status,opened_at,launched_at)
    values($1,$2,clock_timestamp()+$3::interval,clock_timestamp()+$3::interval+interval '1 hour',clock_timestamp()+$4::interval,'closed',null,null)`,[night,venue,start,end]);
  // Fixture setup alone may open in the past. Real founder command forbids it.
  await db.query(`insert into private.launch_events values($1,clock_timestamp()+$2::interval,$3,1000,'eur','launch-v1',null,null)`,[night,opens,capacity]);
  return {venue,night};
}
export function attempt(night, email=`${randomUUID()}@example.com`) {
  return {id:randomUUID(),night,email,name:'Alice',locale:'en',policy:'launch-v1',late:true,
    until:new Date(Date.now()+30*60*1000).toISOString(),management:randomBytes(32).toString('hex'),arrival:randomBytes(32).toString('hex')};
}
// An attempt may carry an optional trailing `gender`; without it the database default (no answer) applies.
export const create = async(db,a) => {
  const values=Object.values(a);
  return (await service(db,`select create_launch_reservation(${values.map((_,i)=>`$${i+1}`).join(',')}) result`,values))[0].result;
};
export const get = async(db,a) => (await service(db,'select get_launch_reservation($1,$2) result',[a.id,a.management]))[0].result;
export const cancel = async(db,a) => (await service(db,'select cancel_launch_reservation($1,$2) result',[a.id,a.management]))[0].result;
export const checkout = a => `cs_${a.id.replaceAll('-','')}`;
export const payment = a => `pi_${a.id.replaceAll('-','')}`;
export async function pay(db,a) {
  await service(db,'select bind_launch_checkout($1,$2)',[a.id,checkout(a)]);
  return (await service(db,'select record_launch_payment($1,$2,$3,1000,\'eur\') result',[a.id,checkout(a),payment(a)]))[0].result;
}
export const scalar = async(db,sql,args=[]) => Object.values((await db.query(sql,args)).rows[0])[0];

export const replaceRefund = (db,args) => service(db, 'select replace_launch_refund($1,$2,$3,$4,$5,$6)', [...args,founder]);
