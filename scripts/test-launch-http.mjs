// Run after one production build. Isolated PostgREST adapter; no shared DB or Stripe calls.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes,randomUUID } from 'node:crypto';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { installLaunchSchema,service,admin,fixture,scalar,pay,cancel } from './launch-test-database.mjs';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { openCredential,sealCredential,sealAccessProof } from '../lib/server/launch-secrets.ts';

const issueFixtureCredential=()=>({id:randomUUID(),management:randomBytes(32).toString('hex'),arrival:randomBytes(32).toString('hex'),issued:Date.now()});
const pg=new PGlite();const db={query:(sql,args)=>args?pg.query(sql,args):pg.exec(sql).then(r=>r.at(-1))};
process.env.LAUNCH_SECRET_KEY=randomBytes(32).toString('hex');
const directory=await mkdtemp(join(tmpdir(),'launch-http-'));
let next,adapter;let queue=Promise.resolve();
const emailRequests=[];const acceptedEmails=new Map();let loseFirstEmailResponse=true;
// #489: statuses the fake Resend answers before accepting again (no message sent).
const resendStatuses=[];
const rpc=async(name,args)=>{const entries=Object.entries(args);assert.match(name,/^[a-z_]+$/);
 return (await service(db,`select public.${name}(${entries.map(([key],i)=>`${key}=>$${i+1}`).join(',')}) result`,entries.map(([,v])=>v)))[0].result;};
try{
 await installLaunchSchema(db);
 adapter=createServer((req,res)=>{
  queue=queue.then(async()=>{
   try{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks).toString());
    if(req.url==='/resend/emails') {
      const key=req.headers['idempotency-key'];emailRequests.push({key,body});
      if(resendStatuses.length){const status=resendStatuses.shift();res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify({statusCode:status,name:'error',message:'refused'}));return;}
      if(!acceptedEmails.has(key)) acceptedEmails.set(key,'mail_'+acceptedEmails.size);
      if(loseFirstEmailResponse){loseFirstEmailResponse=false;req.socket.destroy();return;}
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({id:acceptedEmails.get(key)}));return;
    }
    const name=req.url.split('/').at(-1);const result=await rpc(name,body);
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result));
   }catch(error){res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({code:error.code??'XX000',message:error.message,details:null,hint:null}));}
  });
 });
 await new Promise(resolve=>adapter.listen(0,'127.0.0.1',resolve));
 const preload=join(directory,'fetch.mjs');
 await writeFile(preload,`const original=globalThis.fetch;globalThis.fetch=(input,init)=>{const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;const url=new URL(raw);if(url.pathname.startsWith('/rest/v1/'))return original(process.env.LAUNCH_HTTP_RPC_URL+url.pathname+url.search,init);if(url.origin==='https://api.resend.com'&&url.pathname==='/emails')return original(process.env.LAUNCH_HTTP_RPC_URL+'/resend/emails',init);throw new Error('Unexpected external HTTP in isolated launch test');};`);
 const origin='http://127.0.0.1:3000',base='http://127.0.0.1:31185';
 next=spawn(process.execPath,['node_modules/next/dist/bin/next',process.env.LAUNCH_HTTP_DEV==='1'?'dev':'start','--hostname','127.0.0.1','--port','31185'],{
  env:{...process.env,NODE_OPTIONS:`--import ${pathToFileURL(preload).href}`,LAUNCH_HTTP_RPC_URL:`http://127.0.0.1:${adapter.address().port}`,
   LAUNCH_SITE_ORIGIN:origin,LAUNCH_SECRET_KEY:process.env.LAUNCH_SECRET_KEY,SUPABASE_SERVICE_ROLE_KEY:'isolated-service',STRIPE_SECRET_KEY:'',STRIPE_WEBHOOK_SECRET:'',VERCEL:'0',VERCEL_ENV:'development',LAUNCH_WORKER_SECRET:'a'.repeat(64),LAUNCH_EMAIL_ENABLED:'true',LAUNCH_EMAIL_TRACKING_DISABLED:'true',LAUNCH_EMAIL_TEST_RECIPIENTS:'guest@example.com',RESEND_API_KEY:'isolated-resend'},
  stdio:['ignore','pipe','pipe']});
 let output='';next.stdout.on('data',c=>{output+=c;});next.stderr.on('data',c=>{output+=c;});
 for(let i=0;i<100;i++){try{if((await fetch(`${base}/api/launch/return`,{redirect:'manual'})).status===303)break;}catch{}await new Promise(r=>setTimeout(r,100));if(i===99)throw Error('Next test server did not start: '+output.slice(-1000));}
 const post=(path,body,access,custom={})=>fetch(`${base}/api/launch/${path}`,{method:'POST',headers:{origin,'content-type':'application/json',...(access?{authorization:`Bearer ${access}`} :{}),...custom},body:typeof body==='string'?body:JSON.stringify(body)});
 assert.equal((await fetch(`${base}/api/launch/checkout?night=bad`)).status,400);
 // #603: the landing's next-night read takes no parameter and answers from the database.
 assert.equal((await fetch(`${base}/api/launch/next?via=instagram`)).status,400);
 const before=await (await fetch(`${base}/api/launch/next`)).json();assert.deepEqual(before,{event:null});
 { const {night:open}=await fixture(db,{start:'5 days',end:'5 days 4 hours'});
   const next=await (await fetch(`${base}/api/launch/next`)).json();assert.equal(next.event.night_id,open);assert.equal('venue_id' in next.event,false);
   await db.query("update venue_nights set terminal_at=clock_timestamp(),terminal_reason='cancelled' where id=$1",[open]);
   assert.deepEqual(await (await fetch(`${base}/api/launch/next`)).json(),{event:null}); }
 // #620: /reserver follows the night the landing shows, at every request, and relays a valid `via` only.
 { const reserve=async query=>{const r=await fetch(`${base}/reserver${query}`,{redirect:'manual'});
     assert.equal(r.status,307,'temporary, so a recreated night is followed');assert.equal(r.headers.get('cache-control'),'private, no-store');
     return r.headers.get('location');};
   assert.equal(await reserve('?via=instagram'),'/?via=instagram','no bookable night: the landing page, channel kept');
   assert.equal(await reserve('?via=Instagram'),'/','an invalid channel is dropped, not copied');
   const {night:first}=await fixture(db,{start:'5 days',end:'5 days 4 hours'});
   assert.equal(await reserve('?via=instagram'),`/events/${first}?via=instagram`);
   for(const query of ['','?via=bogus','?via=instagram&via=street','?via=%3Cscript%3E'])assert.equal(await reserve(query),`/events/${first}`,query);
   assert.equal(await reserve('?utm_source=ig&via=venue_story'),`/events/${first}?via=venue_story`,'other parameters are dropped');
   for(const via of ['friends','luma','creator','groups'])assert.equal(await reserve(`?via=${via}`),`/events/${first}?via=${via}`,`#627 channel ${via}`);
   await admin(db,'select admin_set_launch_landing_visibility($1,false)',[first]);
   assert.equal(await reserve('?via=street'),'/?via=street','a night hidden from the landing page is not linked either');
   await admin(db,'select admin_set_launch_landing_visibility($1,true)',[first]);
   await db.query("update venue_nights set terminal_at=clock_timestamp(),terminal_reason='cancelled' where id=$1",[first]);
   const {night:recreated}=await fixture(db,{start:'5 days',end:'5 days 4 hours'});
   assert.equal(await reserve('?via=instagram'),`/events/${recreated}?via=instagram`,'the same link follows the recreated night at once');
   await db.query("update venue_nights set terminal_at=clock_timestamp(),terminal_reason='cancelled' where id=$1",[recreated]); }
 // Dynamic street-card QR (/carte) and temporary legacy card redirect (/?via=street):
 // both answer 307 with Cache-Control: no-store to Instagram, without touching /events/* or other channels.
 { const instagram='https://www.instagram.com/amouretteapp/';
   for(const [method,path] of [['GET','/carte'],['HEAD','/carte'],['GET','/carte?utm_source=card&via=bogus'],['GET','/?via=street'],['HEAD','/?via=street'],['GET','/?utm_source=story&via=street']]){
     const r=await fetch(`${base}${path}`,{method,redirect:'manual'});
     assert.equal(r.status,307,`${method} ${path} must answer 307`);
     assert.equal(r.headers.get('location'),instagram,`${method} ${path} location`);
     assert.equal(r.headers.get('cache-control'),'no-store',`${method} ${path} cache-control`);
   }
   assert.equal((await fetch(`${base}/carte`,{method:'POST',redirect:'manual'})).status,405);
   for(const path of ['/','/?via=instagram','/?via=friends','/?via=Street','/?via=street%20','/?via=instagram&via=street','/?via=street&via=instagram','/?via=street&via=street']){
     const r=await fetch(`${base}${path}`,{redirect:'manual'});
     assert.equal(r.status,200,`${path} must not redirect`);
   }
 }
 // The reservation page arrives with its evening: the server HTML already names the venue,
 // never the generic loading screen that flashed before it (the landing button's first screen).
 { const {night:open}=await fixture(db);
   const page=await fetch(`${base}/events/${open}?via=instagram`);assert.equal(page.status,200);
   assert.equal((await fetch(`${base}/events/${open}?via=street`,{redirect:'manual'})).status,200,'/events/<night>?via=street must not redirect');
   assert.match(page.headers.get('x-robots-tag')??'',/noindex/);assert.equal(page.headers.get('referrer-policy'),'no-referrer');
   const html=await page.text();assert.match(html,/>Test venue<\/h1>/,'Server HTML must name the venue');
   for(const generic of ['Une soirée Amourette','Chargement…','An Amourette evening','Loading…'])assert.equal(html.includes(generic),false,`Server HTML must not paint "${generic}"`);
   // An unknown evening still leaves its first read, and its error state, to the browser.
   assert.match(await (await fetch(`${base}/events/${randomUUID()}`)).text(),/Chargement…/); }
 assert.equal((await fetch(`${base}/preview/reservation-qr`)).status,404,'Synthetic QR fixture must not be available outside Vercel Preview');
 assert.equal((await post('credentials',{},null,{origin:'https://attacker.example'})).status,429);
 assert.equal((await post('credentials',' '.repeat(1025))).status,413);
 assert.equal((await post('credentials',[])).status,400);
 const credentialResponse=await post('credentials',{});assert.equal(credentialResponse.status,200);
 assert.equal(credentialResponse.headers.get('cache-control'),'private, no-store');
 const capability=await credentialResponse.json();const c=openCredential(capability.access,'access');
 const {night}=await fixture(db);
 await rpc('prepare_launch_checkout',{p_id:c.id,p_night:night,p_email:'guest@example.com',p_name:'Guest',p_locale:'en',p_policy:'launch-v1',p_late_ack:true,
  p_management_secret:c.management,p_arrival_secret:c.arrival,p_envelope:sealCredential(c,'delivery'),p_account:'acct_http',p_origin:origin});
 const status=await post('checkout',{action:'status'},capability.access);assert.equal(status.status,200);assert.equal((await status.json()).email,'guest@example.com');
 const other=await (await post('credentials',{})).json();assert.equal((await post('checkout',{action:'status'},other.access)).status,401);
 for(const access of ['guest@example.com',capability.access.slice(0,-5)+'AAAAA',sealCredential({...c,issued:Date.now()-365*86400000},'access')])assert.equal((await post('checkout',{action:'status'},access)).status,401);
 for(const body of [null,[],{action:['status']},{action:'status',email:'guest@example.com'},{action:'create',booking:{amount_minor:1}},{action:'create',booking:{night,email:'guest@example.com',name:'Guest',locale:'en',policy:'launch-v1',late_ack:true,gender:'woman',currency:'usd'}},
  {action:'create',booking:{night,email:'guest@example.com',name:'Guest',locale:'en',policy:'launch-v1',late_ack:true}},
  {action:'create',booking:{night,email:'guest@example.com',name:'Guest',locale:'en',policy:'launch-v1',late_ack:true,gender:'other'}}]){
  assert.equal((await post('checkout',body,capability.access)).status,400);
 }
 assert.equal((await post('checkout','x'.repeat(4097),capability.access)).status,413);
 const count=await scalar(db,'select count(*)::int from private.launch_reservations');assert.equal(count,1);
 const returned=await fetch(`${base}/api/launch/return?session_id=cs_fake&paid=true`,{redirect:'manual'});assert.equal(returned.status,303);assert.equal(returned.headers.get('location'),origin+'/reservations/access');
 assert.equal(await scalar(db,"select count(*)::int from private.launch_payments where state='paid'"),0);
 assert.equal((await post('process',{limit:5})).status,401);
 for(let i=0;i<35;i++)await post('credentials',{});
 assert.equal((await post('credentials',{})).status,429);
 // Separate fixture rate window for the QR contract; production limits are unchanged.
 await db.query('delete from private.launch_http_limits');
 assert.equal((await fetch(`${base}/api/launch/arrival-qr`)).status,405);
 assert.equal((await post('arrival-qr',{},capability.access,{origin:'https://attacker.example'})).status,429);
 for(const body of [null,[],{id:c.id},{email:'guest@example.com'},{secret:c.arrival}])assert.equal((await post('arrival-qr',body,capability.access)).status,400);
 assert.equal((await post('arrival-qr?paid=true',{},capability.access)).status,400);
 assert.equal((await post('arrival-qr',' '.repeat(1025),capability.access)).status,413);
 for(const access of [null,other.access,c.arrival,sealCredential({...c,issued:Date.now()-365*86400000},'access')])assert.equal((await post('arrival-qr',{},access)).status,401);
 assert.equal((await post('arrival-qr',{},capability.access)).status,409);
 await pay(db,c);
 const qrResponse=await post('arrival-qr',{},capability.access);assert.equal(qrResponse.status,200);
 assert.equal(qrResponse.headers.get('cache-control'),'private, no-store');
 assert.equal(qrResponse.headers.get('referrer-policy'),'no-referrer');
 const qr=await qrResponse.json();assert.equal(qr.reservation_id,c.id);assert.equal(qr.night_id,night);
 assert.deepEqual(Object.keys(qr).sort(),['reservation_id','night_id','starts_at','ends_at','timezone','verified_at','png_data_url'].sort());
 const {data,info}=await sharp(Buffer.from(qr.png_data_url.split(',')[1],'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 assert.equal(jsQR(new Uint8ClampedArray(data),info.width,info.height)?.data,c.arrival);
 assert.deepEqual(await (await post('arrival-qr',{},capability.access)).json(),qr);
 assert.equal(await scalar(db,'select count(*)::int from private.launch_arrivals'),0);
 // #192: real route and SQL, with no provider request from cancellation.
 await db.query('delete from private.launch_http_limits');
 assert.equal((await fetch(`${base}/api/launch/cancellation`)).status,405);
 for(const body of [null,[],{action:'confirm',accept_retained:'true'},{action:'preview',accept_retained:true},{action:'confirm',accept_retained:false,id:c.id}])assert.equal((await post('cancellation',body,capability.access)).status,400);
 assert.equal((await post('cancellation?x=1',{action:'preview',accept_retained:false},capability.access)).status,400);
 assert.equal((await post('cancellation',' '.repeat(1025),capability.access)).status,413);
 assert.equal((await post('cancellation',{action:'confirm',accept_retained:false},capability.access,{origin:'https://attacker.example'})).status,429);
 assert.equal((await post('cancellation',{action:'preview',accept_retained:false},other.access)).status,401);
 // #400: one budget per purpose and address. Guests behind one address who keep the
 // event page open must not cost anyone else a creation, a recovery or an email-link exchange.
 for(let i=0;i<30;i++)assert.equal((await fetch(`${base}/api/launch/checkout?night=${night}`)).status,200);
 assert.equal((await fetch(`${base}/api/launch/checkout?night=${night}`)).status,429);
 // A reservation page presents its capability: its event read uses the reservation budget.
 assert.equal((await fetch(`${base}/api/launch/checkout?night=${night}`,{headers:{authorization:`Bearer ${capability.access}`}})).status,200);
 assert.equal((await fetch(`${base}/api/launch/checkout?night=${night}`,{headers:{authorization:'Bearer invalid-access'}})).status,429);
 assert.equal((await post('checkout',{action:'status'},capability.access)).status,200);
 assert.equal((await post('credentials',{})).status,200,'exhausted availability does not refuse creation');
 assert.equal((await post('access',{action:'exchange',id:randomUUID(),token:'0'.repeat(64)})).status,401,'exhausted availability does not refuse exchange');
 assert.equal((await post('access',{action:'request',night,email:'unknown@example.com'})).status,202);
 assert.equal((await post('waitlist',{})).status,400);
 // Creation keeps one budget of 30 for credential issuance and checkout creation together.
 for(let i=0;i<29;i++)assert.equal((await post('credentials',{})).status,200);
 assert.equal((await post('credentials',{},capability.access)).status,429);
 const booking={night,email:'guest@example.com',name:'Guest',locale:'en',policy:'launch-v1',late_ack:true,gender:'woman'};
 // Collisions must not get a per-capability allowance (#350).
 assert.equal((await post('checkout',{action:'create',booking},capability.access)).status,429);
 // Exhausted creation refuses neither exchange nor a valid reservation's own commands.
 assert.equal((await post('access',{action:'exchange',id:randomUUID(),token:'0'.repeat(64)})).status,401);
 // This harness disables Stripe; valid resume reaches that dependency instead of a rate refusal.
 const resumed=await post('checkout',{action:'resume'},capability.access);assert.equal(resumed.status,503);
 assert.equal((await resumed.json()).error,'checkout_pending');
 // Missing or invalid capabilities share one address budget, apart from every valid reservation.
 for(let i=0;i<30;i++)assert.equal((await post('cancellation',{action:'preview',accept_retained:false},'invalid-access')).status,401);
 for(const [path,body] of [['cancellation',{action:'confirm',accept_retained:false}],['checkout',{action:'resume'}],['checkout',{action:'status'}],['arrival-qr',{}]])assert.equal((await post(path,body,'invalid-access')).status,429);
 // Recovery emails and exchange are separate budgets of 30 each.
 for(let i=0;i<29;i++)assert.equal((await post('access',{action:'request',night,email:'unknown@example.com'})).status,202);
 assert.equal((await post('access',{action:'request',night,email:'unknown@example.com'})).status,429);
 assert.equal((await post('access',{action:'exchange',id:randomUUID(),token:'0'.repeat(64)})).status,401);
 const preview=await post('cancellation',{action:'preview',accept_retained:false},capability.access);
 assert.equal(preview.status,200);
 assert.equal(preview.headers.get('cache-control'),'private, no-store');assert.equal((await preview.json()).can_cancel,true);
 assert.equal((await getCurrent()).state,'confirmed');
 async function getCurrent(){return rpc('get_launch_reservation',{p_id:c.id,p_secret:c.management});}
 const cancelled=await post('cancellation',{action:'confirm',accept_retained:false},capability.access);
 assert.equal(cancelled.status,200);assert.equal((await cancelled.json()).reservation.state,'cancelled');
 assert.equal((await post('cancellation',{action:'confirm',accept_retained:false},capability.access)).status,200);
 assert.equal(await scalar(db,"select count(*)::int from private.launch_audit where reservation_id=$1 and action='participant_cancelled'",[c.id]),1);
 console.log('PASS cancellation HTTP: bounded strict input, origin, ownership, read-only preview, atomic cancellation and harmless retry');
 await cancel(db,c);
 assert.equal((await post('arrival-qr',{},capability.access)).status,409);
 assert.equal(await scalar(db,'select count(*)::int from private.launch_arrivals'),0);
 // Public waitlist and recovery facades exercise the actual SQL through PostgREST.
 await db.query('delete from private.launch_http_limits');
 for(const endpoint of ['access','waitlist']) {
  assert.equal((await post(endpoint,{},null,{origin:'https://attacker.example'})).status,429);
  assert.equal((await post(endpoint,'x'.repeat(2049))).status,413);
  assert.equal((await post(endpoint,[])).status,400);
 }
 const recoveryKnown=await post('access',{action:'request',night,email:'guest@example.com'});
 const recoveryUnknown=await post('access',{action:'request',night,email:'unknown@example.com'});
 assert.equal(recoveryKnown.status,202);assert.equal(recoveryUnknown.status,202);
 assert.deepEqual(await recoveryKnown.json(),await recoveryUnknown.json());
 assert.equal((await post('checkout',{action:'status'},capability.access)).status,200,'requesting email never revokes access');
 let mail=await rpc('claim_launch_access_mail',{p_origin:origin,p_recipients:['guest@example.com']});
 if(mail.kind==='participant_cancelled') {
  await rpc('finish_launch_access_mail',{p_id:mail.id,p_claim:mail.claim,p_state:'sent',p_provider:'isolated_cancellation'});
  mail=await rpc('claim_launch_access_mail',{p_origin:origin,p_recipients:['guest@example.com']});
 }
 assert.equal(mail.kind,'recovery');
 const emailToken=randomBytes(32).toString('hex');
 await rpc('bind_launch_access_mail',{p_id:mail.id,p_claim:mail.claim,p_token:emailToken,p_envelope:sealAccessProof({token:emailToken})});
 assert.equal((await post('access',{action:'exchange',id:mail.id,token:'0'.repeat(64)})).status,401);
 const recovered=await post('access',{action:'exchange',id:mail.id,token:emailToken});assert.equal(recovered.status,200);
 const newAccess=await recovered.json();assert.equal(newAccess.id,c.id);
 // #405: a second delivered link, once opened, replaces the first. Only the first link's own
 // identifier and token are told so; every other refusal has the generic status and body.
 await db.query("update private.launch_access_mail set state='sent',completed_at=clock_timestamp(),claim_id=null,lease_until=null,created_at=created_at-interval '10 minutes' where id=$1",[mail.id]);
 await rpc('request_launch_access',{p_night:night,p_email:'guest@example.com',p_origin:origin});
 const newerMail=await rpc('claim_launch_access_mail',{p_origin:origin,p_recipients:['guest@example.com']});assert.equal(newerMail.kind,'recovery');
 const newerToken=randomBytes(32).toString('hex');
 await rpc('bind_launch_access_mail',{p_id:newerMail.id,p_claim:newerMail.claim,p_token:newerToken,p_envelope:sealAccessProof({token:newerToken})});
 await rpc('finish_launch_access_mail',{p_id:newerMail.id,p_claim:newerMail.claim,p_state:'sent',p_provider:'isolated_newer'});
 const replacing=await post('access',{action:'exchange',id:newerMail.id,token:newerToken});assert.equal(replacing.status,200);
 const replacedAccess=await replacing.json();
 const replaced=await post('access',{action:'exchange',id:mail.id,token:emailToken});
 assert.equal(replaced.status,401);assert.deepEqual(await replaced.json(),{error:'superseded_access'});
 const refusals=[];
 for(const proof of [{id:mail.id,token:'0'.repeat(64)},{id:mail.id,token:newerToken},{id:randomUUID(),token:emailToken}]) {
  const refused=await post('access',{action:'exchange',...proof});assert.equal(refused.status,401);refusals.push(await refused.text());
 }
 await db.query("update private.launch_access_mail set token_expires_at=clock_timestamp()-interval '1 second' where id=$1",[mail.id]);
 const expired=await post('access',{action:'exchange',id:mail.id,token:emailToken});assert.equal(expired.status,401);refusals.push(await expired.text());
 assert.deepEqual(refusals,Array(4).fill(JSON.stringify({error:'invalid_access'})));
 // The transport checks below re-queue the link that is still current.
 newAccess.access=replacedAccess.access;mail=newerMail;
 await db.query('update private.launch_access_mail set next_attempt_at=clock_timestamp() where id=$1',[mail.id]);
 assert.equal((await post('checkout',{action:'status'},newAccess.access)).status,200);
 assert.equal((await post('checkout',{action:'status'},capability.access)).status,401);
 assert.equal(openCredential(newAccess.access,'access').arrival,c.arrival);
 const otherNight=await fixture(db);const holder=issueFixtureCredential();
 await rpc('prepare_launch_checkout',{p_id:holder.id,p_night:otherNight.night,p_email:'holder@example.com',p_name:'Holder',p_locale:'en',p_policy:'launch-v1',p_late_ack:true,p_management_secret:holder.management,p_arrival_secret:holder.arrival,p_envelope:sealCredential(holder,'delivery'),p_account:'acct_http',p_origin:origin});
 assert.equal((await post('waitlist',{night:otherNight.night,email:' waiting@example.com ',locale:'fr'})).status,200);
 assert.equal((await post('waitlist',{night:otherNight.night,email:'WAITING@example.com',locale:'fr'})).status,200);
 assert.equal(await scalar(db,'select count(*)::int from private.launch_waitlist where night_id=$1',[otherNight.night]),1);
 assert.equal((await post('waitlist',{night:otherNight.night,email:'waiting@example.com',locale:'fr',marketing:true})).status,400);
 // Exercise compiled mail transport against an isolated provider adapter. A lost
 // response retries the same provider operation without a second accepted email.
 await db.query("update private.launch_access_mail set state='queued',lease_until=null,claim_id=null where id=$1",[mail.id]);
 const work=await post('process',{limit:1},'a'.repeat(64));assert.equal(work.status,503,'Stripe is disabled independently of mail');
 assert.equal((await work.json()).email_attempts,1);assert.equal(emailRequests.length,1);assert.equal(acceptedEmails.size,1);
 assert.equal(await scalar(db,'select state from private.launch_access_mail where id=$1',[mail.id]),'failed');
 await db.query("update private.launch_access_mail set next_attempt_at=clock_timestamp()-interval '1 second' where id=$1",[mail.id]);
 await post('process',{limit:1},'a'.repeat(64));
 assert.equal(emailRequests.length,2);assert.equal(acceptedEmails.size,1);assert.deepEqual(emailRequests[0],emailRequests[1]);
 assert.equal(await scalar(db,'select state from private.launch_access_mail where id=$1',[mail.id]),'sent');
 assert.deepEqual(emailRequests[0].body.to,['guest@example.com']);assert.match(emailRequests[0].body.text,/reservations\/access#/);
 assert.ok(!emailRequests[0].body.headers,'transactional access has no marketing unsubscribe headers');
 // #189: compiled renderer, real SQL and fake provider; complete confirmation
 // replaces the access-only email and embeds the independent QR locally.
 const sendNext=async()=>{
  const before=emailRequests.length;
  await post('process',{limit:1},'a'.repeat(64));
  assert.equal(emailRequests.length,before+1);
  return emailRequests.at(-1).body;
 };
 async function paidMailFixture(locale='en',late=false,usd=false) {
  const {night}=await fixture(db,usd?{opens:'1 hour'}:late?{start:'1 day',end:'1 day 4 hours'}:{});const credential=issueFixtureCredential();
  if(usd){await db.query("update private.launch_events set deposit_minor=2500,currency='usd',registration_opens_at=clock_timestamp()-interval '1 hour' where night_id=$1",[night]);await db.query("update venues set timezone='America/New_York',city='New York' where id=(select venue_id from venue_nights where id=$1)",[night]);}
  await rpc('prepare_launch_checkout',{p_id:credential.id,p_night:night,p_email:'guest@example.com',p_name:'Guest',p_locale:locale,p_policy:'launch-v1',p_late_ack:true,p_management_secret:credential.management,p_arrival_secret:credential.arrival,p_envelope:sealCredential(credential,'delivery'),p_account:'acct_http',p_origin:origin});
  if(usd){
   const suffix=credential.id.replaceAll('-','');await rpc('bind_launch_checkout',{p_id:credential.id,p_checkout:'cs_'+suffix});
   await rpc('record_launch_payment',{p_id:credential.id,p_checkout:'cs_'+suffix,p_payment:'pi_'+suffix,p_amount:2500,p_currency:'usd'});
  }else await pay(db,credential);
  return {...credential,night};
 }
 // Every reservation mail carries the brand signature inline; only QR mails carry a credential image.
 const logoOnly=mail=>{assert.equal(mail.attachments.length,1);assert.equal(mail.attachments[0].content_id,'amourette-logo');assert.ok(!mail.attachments[0].path);
  assert.match(mail.html,/src="cid:amourette-logo"/);assert.ok(!mail.html.includes('cid:reservation-qr'));};
 const inlineLogo=mail=>mail.html.replace('cid:amourette-logo','data:image/png;base64,'+mail.attachments[0].content);
 for(const locale of ['en','fr','es']) {
  const reservation=await paidMailFixture(locale,locale==='fr');const confirmation=await sendNext();
  assert.deepEqual(confirmation.attachments.map(a=>a.content_id),['amourette-logo','reservation-qr']);const asset=confirmation.attachments[1];
  assert.match(confirmation.html,/src="cid:amourette-logo"/);assert.equal((await sharp(Buffer.from(confirmation.attachments[0].content,'base64')).metadata()).format,'png');
  assert.equal(asset.content_id,'reservation-qr');assert.equal(asset.content_type,'image/png');assert.ok(!asset.path);
  assert.match(confirmation.html,/src="cid:reservation-qr"/);assert.match(confirmation.text,locale==='en'?/\(Paris time\)/:locale==='fr'?/\(heure de Paris\)/:/\(hora de París\)/);assert.doesNotMatch(confirmation.text,/Europe\/Paris/);assert.equal(confirmation.text.match(/Paris time|heure de Paris|hora de París/g).length,1,'venue zone is named once');
  assert.match(confirmation.text,/hello@getamourette.com/);assert.match(confirmation.text,/reservations\/access#/);assert.ok(confirmation.text.includes('/events/'+reservation.night),'expired proof retains an ordinary recovery entry');
  assert.match(confirmation.html,new RegExp('lang="'+locale+'"'));assert.doesNotMatch(confirmation.text,/\u2014|marketing/i);
  assert.ok(!JSON.stringify(confirmation).includes(reservation.management));
  if(locale==='en'){
   // #476: opening the confirmation link on two other devices keeps the tab that paid.
   const [,linkId,linkToken]=confirmation.text.match(/reservations\/access#([a-f0-9-]+)\.([a-f0-9]{64})/);
   for(let i=0;i<2;i++)assert.equal((await post('access',{action:'exchange',id:linkId,token:linkToken})).status,200);
   const paidTab=sealCredential({id:reservation.id,management:reservation.management,arrival:reservation.arrival,issued:Date.now()},'access');
   assert.equal((await post('checkout',{action:'status'},paidTab)).status,200,'the paying tab still reads its reservation');
  }
  const decoded=await sharp(Buffer.from(asset.content,'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  assert.equal(jsQR(new Uint8ClampedArray(decoded.data),decoded.info.width,decoded.info.height)?.data,reservation.arrival);
  if(locale==='fr'){assert.match(confirmation.text,/Annulation gratuite : plus possible pour cette soirée\./);assert.doesNotMatch(confirmation.text,/Annulation gratuite : .*\d/,'a passed deadline is not printed (#439)');}else assert.match(confirmation.text,locale==='en'?/Free cancellation: until/:/Cancelación gratuita: hasta el/);
  assert.ok(confirmation.text.includes('/reservation-terms?lang='+locale),'policy detail stays one link away');
  await writeFile(`/tmp/launch-mail-preview-${locale}.html`,inlineLogo(confirmation).replace('cid:reservation-qr','data:image/png;base64,'+asset.content));
  const initialEmails=emailRequests.length;await pay(db,reservation);await post('process',{limit:1},'a'.repeat(64));assert.equal(emailRequests.length,initialEmails,'no duplicate initial access mail');
  // Requested recovery: one action, expiry in the venue's time, nothing else.
  assert.equal((await post('access',{action:'request',night:reservation.night,email:'guest@example.com'})).status,202);
  const recovery=await sendNext();logoOnly(recovery);assert.match(recovery.text,/reservations\/access#/);assert.match(recovery.text,/hello@getamourette.com/);
  assert.match(recovery.text,locale==='en'?/expires on .+ \(Paris time\)/:locale==='fr'?/expire le .+ \(heure de Paris\)/:/caduca el .+ \(hora de París\)/);assert.doesNotMatch(recovery.text,/UTC|\u2014/);
  await writeFile(`/tmp/launch-mail-recovery-${locale}.html`,inlineLogo(recovery));
  await cancel(db,reservation);const cancellation=await sendNext();logoOnly(cancellation);
  await writeFile(`/tmp/launch-mail-cancellation-${locale}.html`,inlineLogo(cancellation));
  if(locale==='fr')assert.match(cancellation.text,/caution de 10,00\s€ n’est pas remboursée/);
  else assert.match(cancellation.text,locale==='en'?/refunded in full/:/reembolso íntegro/);
  const reason=locale==='es'?'postponed':'cancelled';await admin(db,'select admin_cancel_launch_event($1,$2)',[reservation.night,reason]);
  const organizer=await sendNext();logoOnly(organizer);assert.match(organizer.text,locale==='en'?/new date requires a new reservation/:locale==='fr'?/nouvelle date nécessite une nouvelle réservation/:/nueva fecha requiere una nueva reserva/);
  await writeFile(`/tmp/launch-mail-organizer-${locale}.html`,inlineLogo(organizer));
  // No message for queued/pending/failed/review-needed refund work.
  const beforeSuccess=emailRequests.length;await post('process',{limit:1},'a'.repeat(64));assert.equal(emailRequests.length,beforeSuccess);
  await db.query("update private.launch_refunds set state='succeeded',provider_refund_id=$2 where reservation_id=$1",[reservation.id,'re_'+reservation.id.replaceAll('-','')]);
  const refund=await sendNext();logoOnly(refund);assert.match(refund.text,locale==='en'?/several business days/:locale==='fr'?/quelques jours ouvrés/:/varios días hábiles/);
  await writeFile(`/tmp/launch-mail-refund-${locale}.html`,inlineLogo(refund));
  await db.query("update private.launch_refunds set state='failed' where reservation_id=$1",[reservation.id]);
  const afterSuccess=emailRequests.length;await post('process',{limit:1},'a'.repeat(64));assert.equal(emailRequests.length,afterSuccess,'no automatic failure notification');
 }
 const usReservation=await paidMailFixture('en',false,true);assert.ok(usReservation);
 const usConfirmation=await sendNext();assert.match(usConfirmation.text,/\$25\.00/);assert.match(usConfirmation.text,/\(New York time\)/);assert.ok(!usConfirmation.text.includes('€'));
 // #489: a broken Resend configuration (401 revoked key, 403 unverified domain)
 // and rate limiting are retried until it is fixed; a 422 refusal stops and only a
 // founder resend sends it again, with the same idempotency key and frozen body.
 const mailState=id=>scalar(db,'select state from private.launch_access_mail where id=$1',[id]);
 const makeDue=id=>db.query("update private.launch_access_mail set next_attempt_at=clock_timestamp()-interval '1 second' where id=$1",[id]);
 const confirmationOf=r=>scalar(db,"select id from private.launch_access_mail where reservation_id=$1 and kind='confirmed_access'",[r.id]);
 const problems=async()=>{const r=(await admin(db,'select admin_launch_mail_problems() result'))[0].result;assert.equal(r.total,r.items.length);return r.items;};
 const outage=await paidMailFixture(),outageMail=await confirmationOf(outage),outageStart=emailRequests.length;
 for(const status of [401,403,429]) {
  resendStatuses.push(status);await post('process',{limit:1},'a'.repeat(64));
  assert.equal(await mailState(outageMail),'failed',`Resend ${status} leaves the mail retryable`);
  assert.deepEqual((await problems()).map(p=>[p.id,p.state]),[[outageMail,'failed']],'the founder alert counts a retrying mail');
  const waiting=emailRequests.length;await post('process',{limit:1},'a'.repeat(64));assert.equal(emailRequests.length,waiting,'retry waits for its delay');
  await makeDue(outageMail);
 }
 await sendNext();assert.equal(await mailState(outageMail),'sent','the mail leaves once the configuration works, with no founder action');
 const outageRequests=emailRequests.slice(outageStart);assert.equal(outageRequests.length,4);
 for(const request of outageRequests){assert.equal(request.key,'launch-access/'+outageMail);assert.deepEqual(request.body,outageRequests[0].body);}
 assert.deepEqual(await problems(),[]);
 const refused=await paidMailFixture('fr'),refusedMail=await confirmationOf(refused);
 resendStatuses.push(422);await post('process',{limit:1},'a'.repeat(64));const refusedRequest=emailRequests.at(-1);
 assert.equal(await mailState(refusedMail),'unknown','a payload refusal stops');
 await makeDue(refusedMail);const stopped=emailRequests.length;await post('process',{limit:1},'a'.repeat(64));
 assert.equal(emailRequests.length,stopped,'a stopped mail is never resent automatically');
 const listed=await problems();assert.deepEqual(listed.map(p=>[p.id,p.state,p.kind,p.first_name]),[[refusedMail,'unknown','confirmed_access','Guest']]);
 assert.ok(!JSON.stringify(listed).includes('@'),'the alert never carries an email address');
 await admin(db,'select admin_resend_launch_mail($1)',[refusedMail]);
 const resent=await sendNext();assert.equal(await mailState(refusedMail),'sent');
 assert.equal(emailRequests.at(-1).key,refusedRequest.key);assert.deepEqual(resent,refusedRequest.body,'a founder resend replays the same Resend operation');
 assert.deepEqual(await problems(),[]);
 await assert.rejects(admin(db,'select admin_resend_launch_mail($1)',[refusedMail]),/mail not resendable/,'a sent mail is never resent');
 console.log('PASS #489 Resend outage: 401/403/429 retried and sent after the fix, 422 stops until a founder resend with the same idempotency key');
 // Corrected recipient: one current summary; the old address gets no new mail.
 const corrected=await paidMailFixture();
 await admin(db,"select admin_correct_launch_email($1,'holder@example.com','Verified corrected email')",[corrected.id]);
 const oldAddressCount=emailRequests.length;await post('process',{limit:1},'a'.repeat(64));assert.equal(emailRequests.length,oldAddressCount,'corrected address outside preview allowlist is not sent');
 // Correct back to the allowed address. Only the newest correction can send.
 await admin(db,"select admin_correct_launch_email($1,'guest@example.com','Verified recipient again')",[corrected.id]);
 const summary=await sendNext();assert.match(summary.text,/updated reservation for/i);assert.deepEqual(summary.to,['guest@example.com']);assert.deepEqual(summary.attachments.map(a=>a.content_id),['amourette-logo','reservation-qr']);
 const matches=summary.text.match(/reservations\/access#([a-f0-9-]+)\.([a-f0-9]{64})/);assert.ok(matches);
 const exchange=await post('access',{action:'exchange',id:matches[1],token:matches[2]});assert.equal(exchange.status,200);
 const correctedCredential=openCredential((await exchange.json()).access,'access');
 assert.equal(correctedCredential.arrival,corrected.arrival);corrected.management=correctedCredential.management;
 await cancel(db,corrected);
 await admin(db,"select admin_correct_launch_email($1,'holder@example.com','Verified recipient')",[corrected.id]);
 await admin(db,"select admin_correct_launch_email($1,'guest@example.com','Verified recipient')",[corrected.id]);
 const cancelledSummary=await sendNext();assert.match(cancelledSummary.text,/arrival QR is no longer valid/);logoOnly(cancelledSummary);assert.match(cancelledSummary.text,/reservations\/access#/);
 await writeFile('/tmp/launch-mail-corrected-cancelled.html',inlineLogo(cancelledSummary));
 console.log('PASS lifecycle HTTP/provider: EN/FR/ES complete confirmation and decoded CID QR, cutoff copy, cancellation/retention, organizer cancel/postpone, actual refund success, no reminders/attendance/failure mail, corrected summary and QR-preserving access');
 console.log('PASS isolated mail HTTP: provider response loss, identical retry, one accepted email, preview recipient restriction, Stripe failure independence');
 console.log('PASS guest HTTP: generic recovery, strict inputs/origin, proof exchange, original access revoked by recovery, QR preserved, free waitlist deduplication');
 console.log('PASS private arrival QR HTTP: paid-only delivery, exact body, origin, expiry, ownership, independent PNG decoding, read-only replay and cancellation');
 console.log(`PASS ${process.env.LAUNCH_HTTP_DEV==='1'?'development':'production'} Next HTTP: origin, body bounds/shapes, guest capabilities, expiry/tamper, email non-authorization, immutable price input, no-store, untrusted return, worker auth and independent per-purpose rate limits`);
}finally{
 if(next){next.kill('SIGTERM');await new Promise(resolve=>next.once('exit',resolve));}
 if(adapter)await new Promise(resolve=>adapter.close(resolve));await pg.close();await rm(directory,{recursive:true,force:true});
}
