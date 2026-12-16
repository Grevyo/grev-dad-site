// Run with a bundled grev-home-play module as the first argument.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
const {playRoute,cleanJoin,PENDING_SECONDS,STEP_SECONDS}=await import(pathToFileURL(process.argv[2]));
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,status TEXT,display_name TEXT);
CREATE TABLE grev_home_friendships(user_low_id TEXT,user_high_id TEXT);
CREATE TABLE profile_blocks(owner_user_id TEXT,blocked_user_id TEXT);`);
sqlite.exec(readFileSync(new URL('../migrations/20261216_grev_home_play_invites.sql',import.meta.url),'utf8'));
const db={prepare(sql){let values=[];return {bind(...args){values=args;return this},async first(){return sqlite.prepare(sql).get(...values)??null},async all(){return {results:sqlite.prepare(sql).all(...values)}},async run(){return sqlite.prepare(sql).run(...values)}}},async batch(list){const out=[];for(const s of list)out.push(await s.run());return out}};
const ann='10000000-0000-4000-8000-000000000001',bob='20000000-0000-4000-8000-000000000002',eve='30000000-0000-4000-8000-000000000003';
for(const [id,name] of [[ann,'Ann'],[bob,'Bob'],[eve,'Eve']]) sqlite.prepare('INSERT INTO users VALUES (?,?,?)').run(id,'active',name);
sqlite.prepare('INSERT INTO grev_home_friendships VALUES (?,?)').run(ann,bob);
let clock=1_800_000_000;
async function call(actor,method,sub='',body,headers={}){
  const request=new Request('https://grev.dad/api/grev-home/play/invites'+sub,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined});
  const response=await playRoute(request,db,actor,sub,clock);
  return {status:response.status,...await response.json()};
}
let n=0;
const uuid=()=>`a0000000-0000-4000-8000-${String(++n).padStart(12,'0')}`;
const invite=(over={})=>({inviteId:uuid(),userId:bob,system:'retroarch',platform:'SuperNintendo',gameTitle:'My Game',gameKey:'a'.repeat(64),core:'snes9x',coreKey:'b'.repeat(64),emulatorVersion:'1.22.2',...over});
const join={relay:'madrid',session:'AAECAwQFBgcICQoL'};

// The whole journey.
let sent=await call(ann,'POST','',invite());
assert.equal(sent.status,201); const id=sent.invite.id;
assert.equal(sent.invite.role,'host'); assert.equal(sent.invite.friendName,'Bob');
let seen=await call(bob,'GET');
assert.equal(seen.invites.length,1); assert.equal(seen.invites[0].role,'guest'); assert.equal(seen.invites[0].friendName,'Ann');
assert.equal(seen.invites[0].join,null);
assert.equal((await call(ann,'POST',`/${id}/ready`,{join})).status,409,'host cannot skip acceptance');
assert.equal((await call(ann,'POST',`/${id}/accept`)).status,403,'host cannot accept');
assert.equal((await call(bob,'POST',`/${id}/accept`)).invite.status,'accepted');
assert.equal((await call(bob,'POST',`/${id}/accept`)).status,409,'second accept rejected');
assert.equal((await call(bob,'POST',`/${id}/ready`,{join})).status,403,'guest cannot post join details');
assert.equal((await call(ann,'POST',`/${id}/ready`,{join:{relay:'evil.example',session:join.session}})).status,400);
assert.equal((await call(ann,'POST',`/${id}/ready`,{join})).invite.status,'ready');
assert.deepEqual((await call(bob,'GET',`/${id}`)).invite.join,join);

// Nobody else can see or touch it.
assert.equal((await call(eve,'GET')).invites.length,0);
for(const [m,s] of [['GET',''],['POST','/accept'],['POST','/cancel']]) assert.equal((await call(eve,m,`/${id}${s}`)).status,404);
assert.equal((await call(eve,'POST','',invite())).status,403,'strangers rejected');
assert.equal((await call(ann,'POST','',invite({userId:ann}))).status,403,'self rejected');

// Join details disappear when it ends or expires.
clock+=STEP_SECONDS+1;
let late=await call(bob,'GET',`/${id}`); assert.equal(late.invite.status,'expired'); assert.equal(late.invite.join,null);
sent=await call(ann,'POST','',invite());
assert.equal((await call(bob,'POST',`/${sent.invite.id}/decline`)).invite.status,'declined');
assert.equal((await call(bob,'POST',`/${sent.invite.id}/accept`)).status,409);
sent=await call(ann,'POST','',invite()); clock+=PENDING_SECONDS;
assert.equal((await call(bob,'POST',`/${sent.invite.id}/accept`)).status,409,'expired invite rejected');
assert.equal((await call(bob,'GET')).invites.length,0);

// A new invite replaces the host's last one; repeating a request is harmless; IDs can't be stolen.
const first=invite(), second=invite();
await call(ann,'POST','',first); assert.equal((await call(ann,'POST','',first)).status,201);
await call(ann,'POST','',second);
assert.equal((await call(ann,'GET',`/${first.inviteId}`)).invite.status,'cancelled');
assert.equal((await call(bob,'POST','',invite({inviteId:second.inviteId,userId:ann}))).status,409);
assert.equal((await call(ann,'GET',`/${second.inviteId}`)).invite.status,'pending');

// Blocking hides it immediately.
sqlite.prepare('INSERT INTO profile_blocks VALUES (?,?)').run(bob,ann);
assert.equal((await call(bob,'GET')).invites.length,0);
assert.equal((await call(bob,'POST',`/${second.inviteId}/accept`)).status,403);
assert.equal((await call(ann,'POST','',invite())).status,403);
sqlite.exec('DELETE FROM profile_blocks');

// Bad input, other sites and floods.
for(const bad of [{gameKey:'x'},{coreKey:''},{core:'../x'},{gameTitle:' '},{inviteId:'1'},{system:'dolphin'}]) assert.equal((await call(ann,'POST','',invite(bad))).status,400);
assert.equal((await call(ann,'POST','',invite(),{Origin:'https://evil.example'})).status,403);
clock+=120; let last; for(let i=0;i<7;i++) last=await call(ann,'POST','',invite());
assert.equal(last.status,429);
assert.equal(cleanJoin('retroarch',{relay:'nyc',session:'short'}),null);
assert.equal(cleanJoin('dolphin',join),null);
console.log('PASS: play invite journey, access, expiry, replacement, blocking, validation and rate limit');
