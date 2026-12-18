import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../server/handler.ts';
import { MemoryStore, updateStore } from '../server/store.ts';
import { authenticated, sessionCookie } from '../server/auth.ts';
import { NexonError } from '../src/nexon.ts';
import { EMPTY_NOTE, MAX_AGE_MS } from '../src/model.ts';
import type { Character } from '../src/model.ts';
const CODE='TEST_ONLY_MAPLE_ACCESS_CODE_DO_NOT_USE_123456';
const URI='https://maple.example/api/pocket';
const first:Character={id:'["account","ocid-1"]',accountId:'account',ocid:'ocid-1',name:'Fixture',world:'루나',job:'아델',level:260};
const second:Character={...first,id:'["account","ocid-2"]',ocid:'ocid-2',name:'Fixture2',level:200};
const config=()=>({code:CODE,key:'test-key',store:new MemoryStore(),roster:async()=>[first,second],enrich:async (characters:Character[])=>({characters:characters.map(c=>({...c,basic:{expRate:55,fetchedAt:new Date().toISOString()}})),failed:0})});
const req=(body?:unknown,cookie?:string,origin='https://maple.example')=>new Request(URI,body===undefined?{headers:cookie?{cookie}:{}}:{method:'POST',headers:{'content-type':'application/json','x-maple-request':'1',origin,...(cookie?{cookie}:{})},body:JSON.stringify(body)});
const cookieOf=(r:Response)=>r.headers.get('set-cookie')!.split(';')[0]!;
async function login(handle:ReturnType<typeof createHandler>){const r=await handle(req({action:'login',code:CODE}));assert.equal(r.status,200);return cookieOf(r);}
test('unconfigured API is fail closed; no data or login',async()=>{
 const h=createHandler({}); const r=await h(req());assert.deepEqual(await r.json(),{configured:false,authenticated:false});
 assert.equal((await h(req({action:'login',code:CODE}))).status,503);
});
test('private roster cannot be read or updated anonymously',async()=>{
 const h=createHandler(config());const r=await h(req());assert.deepEqual(await r.json(),{configured:true,authenticated:false});assert.equal(r.headers.get('cache-control'),'private, no-store');
 for(const action of ['refresh','details','note'])assert.equal((await h(req({action}))).status,401);
});
test('rejects wrong code and cross-origin mutation; cookie is secure and opaque',async()=>{
 const h=createHandler(config());assert.equal((await h(req({action:'login',code:'wrong'}))).status,401);
 assert.equal((await h(req({action:'login',code:CODE},undefined,'https://evil.example'))).status,403);
 const r=await h(req({action:'login',code:CODE}));
 const raw=r.headers.get('set-cookie')!;
 for(const name of ['__Host-maple-session','HttpOnly','SameSite=Strict','Secure','Path=/'])assert.ok(raw.includes(name));
 assert.ok(!raw.includes(CODE));assert.equal((await h(req({action:'refresh'},cookieOf(r),'https://evil.example'))).status,403);
});
test('session rejects tampering, expiry, and secret rotation',()=>{
 const now=Date.now();const raw=sessionCookie(req(),CODE,now).split(';')[0]!;
 assert.ok(authenticated(req(undefined,raw),CODE,now));
 assert.ok(!authenticated(req(undefined,raw+'a'),CODE,now));
 assert.ok(!authenticated(req(undefined,raw),CODE+'changed',now));
 assert.ok(!authenticated(req(undefined,raw),CODE,now+8*24*60*60*1000));
});
test('sync and detail requests are scoped to loaded characters only',async()=>{
 const h=createHandler(config());const cookie=await login(h);
 let r=await h(req({action:'refresh'},cookie));let data=await r.json();assert.equal(data.collection.characters.length,2);
 const syncedAt=data.collection.syncedAt;
 assert.equal((await h(req({action:'details',ids:['unowned'],syncedAt},cookie))).status,400);
 assert.equal((await h(req({action:'details',ids:[first.id],syncedAt:'old'},cookie))).status,409);
 r=await h(req({action:'details',ids:[first.id],syncedAt},cookie));data=await r.json();assert.equal(data.collection.characters[0].basic.expRate,55);
});
test('notes survive refresh and are visible across sessions',async()=>{
 const h=createHandler(config());const a=await login(h),b=await login(h);
 await h(req({action:'refresh'},a));
 const note={...EMPTY_NOTE,alias:'내 본캐',memo:'보스 준비',favorite:true};
 assert.equal((await h(req({action:'note',id:first.id,note},a))).status,200);
 await h(req({action:'refresh'},b));
 const r=await h(req(undefined,b));const data=await r.json();assert.equal(data.collection.notes[first.id].alias,note.alias);
});
test('concurrent note updates survive optimistic compare and swap',async()=>{
 const c=config();const h=createHandler(c);const a=await login(h),b=await login(h);await h(req({action:'refresh'},a));
 const responses=await Promise.all([h(req({action:'note',id:first.id,note:{...EMPTY_NOTE,alias:'A'}},a)),h(req({action:'note',id:second.id,note:{...EMPTY_NOTE,alias:'B'}},b))]);
 assert.ok(responses.every(r=>r.status===200));
 const current=(await c.store.read()).collection;assert.equal(current.notes[first.id]!.alias,'A');assert.equal(current.notes[second.id]!.alias,'B');
});
test('reject invalid or oversized notes and unknown IDs',async()=>{
 const h=createHandler(config());const cookie=await login(h);await h(req({action:'refresh'},cookie));
 assert.equal((await h(req({action:'note',id:first.id,note:{...EMPTY_NOTE,targetLevel:301}},cookie))).status,400);
 assert.equal((await h(req({action:'note',id:'__proto__',note:EMPTY_NOTE},cookie))).status,409);
 assert.equal((await h(req({action:'note',id:first.id,note:{...EMPTY_NOTE,memo:'x'.repeat(20000)}},cookie))).status,413);
});
test('old cache removed on authenticated GET, notes retained',async()=>{
 const c=config();const h=createHandler(c);const cookie=await login(h);await h(req({action:'refresh'},cookie));await h(req({action:'note',id:first.id,note:{...EMPTY_NOTE,alias:'keep'}},cookie));
 await updateStore(c.store,old=>({...old,syncedAt:new Date(Date.now()-MAX_AGE_MS-1000).toISOString()}));
 const r=await h(req(undefined,cookie));const data=await r.json();assert.deepEqual(data.collection.characters,[]);assert.equal(data.collection.notes[first.id].alias,'keep');assert.equal((await c.store.read()).collection.characters.length,0);
});
test('upstream bad key does not present as app logout',async()=>{
 const c=config();c.roster=async()=>{throw new NexonError('넥슨 API Key 오류',401);};
 const h=createHandler(c);const cookie=await login(h);const r=await h(req({action:'refresh'},cookie));assert.equal(r.status,502);
 assert.ok(!(await r.text()).includes(c.key));
});
test('logout expires the HttpOnly cookie',async()=>{
 const h=createHandler(config());const cookie=await login(h);const r=await h(req({action:'logout'},cookie));assert.equal(r.status,200);assert.match(r.headers.get('set-cookie')!,/Max-Age=0/);
});

test('repeat same roster sync only fetches missing or stale details',async()=>{
 const c=config();let calls=0;const original=c.enrich;
 c.enrich=async characters=>{calls+=characters.length;return original(characters);};
 const h=createHandler(c),cookie=await login(h);
 let r=await h(req({action:'refresh'},cookie)),data=await r.json();
 await h(req({action:'details',ids:[first.id],syncedAt:data.collection.syncedAt},cookie));
 assert.equal(calls,1);
 r=await h(req({action:'refresh'},cookie));data=await r.json();
 r=await h(req({action:'details',ids:[first.id,second.id],syncedAt:data.collection.syncedAt},cookie));
 assert.equal(r.status,200);data=await r.json();
 assert.equal(calls,2);
 assert.equal(data.collection.characters.filter((x:Character)=>x.basic?.expRate===55).length,2);
 r=await h(req({action:'details',ids:[first.id,second.id],syncedAt:data.collection.syncedAt},cookie));
 assert.equal(r.status,200);assert.equal(calls,2);
});
test('rate-limit cooldown is shared across sessions and retains successful details',async()=>{
 const c=config();let rosterCalls=0,detailCalls=0;
 c.roster=async()=>{rosterCalls++;return[first,second];};
 const h=createHandler({...c,enrich:async characters=>{
   detailCalls++;return{characters:characters.map((x,i)=>i===0?{...x,basic:{expRate:55,fetchedAt:new Date().toISOString()}}:x),failed:0,deferred:1,blocked:'rate-limit',retryAfterMs:40_000};
 }});
 const a=await login(h),b=await login(h);
 let r=await h(req({action:'refresh'},a)),data=await r.json();
 r=await h(req({action:'details',ids:[first.id,second.id],syncedAt:data.collection.syncedAt},a));data=await r.json();
 assert.equal(data.blocked,'rate-limit');assert.equal(data.deferred,1);
 assert.equal(data.collection.characters[0].basic.expRate,55);
 r=await h(req({action:'refresh'},b));data=await r.json();
 assert.equal(rosterCalls,1);
 r=await h(req({action:'details',ids:[first.id,second.id],syncedAt:data.collection.syncedAt},b));data=await r.json();
 assert.equal(data.blocked,'rate-limit');assert.equal(data.deferred,1);assert.equal(detailCalls,1);
 assert.equal(data.collection.characters[0].basic.expRate,55);
});
