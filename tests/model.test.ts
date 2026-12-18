import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDemo } from '../src/demo.ts';
import { filterCharacters, freshCollection, getStats, isFresh, MAX_AGE_MS, mergeRoster, validateTargetLevel, pendingDetails, DETAIL_REFRESH_MS } from '../src/model.ts';
import { enrichRoster, fetchRoster, fetchBasic, NexonError, parseBasic, parseRoster, DETAIL_REQUEST_SPACING_MS } from '../src/nexon.ts';
test('roster flattens multiple maple accounts and deduplicates account/ocid',()=>{
  const character = {ocid:'id1',character_name:'test',world_name:'루나',character_class:'비숍',character_level:260};
  const list=parseRoster({account_list:[{account_id:'a',character_list:[character,character]},{account_id:'b',character_list:[character]}]});
  assert.equal(list.length,2);
  assert.notEqual(list[0]!.id,list[1]!.id);
  assert.equal(list[0]!.level,260);
  assert.deepEqual(parseRoster({account_list:[]}),[]);
});
test('rejects malformed account/character response',()=>{
  assert.throws(()=>parseRoster({}),NexonError);
  assert.throws(()=>parseRoster({account_list:[{account_id:'a',character_list:[{ocid:'id1'}]}]}),NexonError);
});
test('basic response maps exp and HTTPS image',()=>{
  const basic=parseBasic({character_exp_rate:'25.45',character_image:'https://open.api.nexon.com/a.png',character_guild_name:'길드'});
  assert.equal(basic.expRate,25.45);
  assert.equal(basic.image,'https://open.api.nexon.com/a.png');
  assert.equal(parseBasic({character_exp_rate:'101',character_image:'http://bad'}).expRate,undefined);
  assert.equal(parseBasic({character_exp_rate:'',character_image:'http://bad'}).image,undefined);
});
test('search works for nickname, job, alias and memo',()=>{
  const c=makeDemo();
  assert.equal(filterCharacters(c,{query:'주력 아델'}).length,1);
  assert.equal(filterCharacters(c,{query:'비숍'}).length,1);
  assert.equal(filterCharacters(c,{query:'다음 목표'}).length,1);
});
test('combined filters and sorted levels',()=>{
  const c=makeDemo();
  assert.equal(filterCharacters(c,{world:'루나',category:'유니온'}).length,1);
  assert.equal(filterCharacters(c,{favorites:true}).length,3);
  const asc=filterCharacters(c,{sort:'level-asc'});
  assert.equal(asc[0]!.level,120);
  assert.equal(asc.at(-1)!.level,285);
  assert.equal(filterCharacters(c,{query:'never'}).length,0);
});
test('stats and target validation',()=>{
  assert.deepEqual(getStats(makeDemo().characters),{count:10,highest:285,worlds:2,level200:8,jobs:10});
  assert.equal(validateTargetLevel(' 260 '),260);
  assert.equal(validateTargetLevel(''),undefined);
  for(const value of ['0','301','-1','1.2','2e2','abc']) assert.throws(()=>validateTargetLevel(value));
});
test('sync preserves notes and removes disappeared roster records',()=>{
  const c=makeDemo();
  const first=c.characters[0]!;
  const merged=mergeRoster(c,[{...first,level:286}],new Date().toISOString());
  assert.equal(merged.characters.length,1);
  assert.equal(merged.characters[0]!.level,286);
  assert.equal(merged.notes[first.id]!.alias,'주력 아델');
});
test('expired API data is hidden but private notes are preserved',()=>{
  const c=makeDemo();
  const now=Date.now();
  assert.equal(isFresh(new Date(now-MAX_AGE_MS).toISOString(),now),false);
  assert.equal(isFresh(new Date(now-MAX_AGE_MS+1).toISOString(),now),true);
  assert.equal(isFresh(new Date(now+1).toISOString(),now),false);
  assert.equal(freshCollection({...c,syncedAt:new Date(now-MAX_AGE_MS).toISOString()},now).characters.length,0);
  const recent=freshCollection({...c,syncedAt:new Date(now).toISOString(),characters:[{...c.characters[0]!,basic:{fetchedAt:new Date(now-MAX_AGE_MS).toISOString()}}]},now);
  assert.equal(recent.characters[0]!.basic,undefined);
  assert.equal(recent.notes[c.characters[0]!.id]!.favorite,true);
});
test('API uses official paths and header, never query string key',async()=>{
  const original=globalThis.fetch;
  const calls:{url:string;key:string|null}[]=[];
  globalThis.fetch=async (input,init)=>{
    const url=String(input);calls.push({url,key:new Headers(init?.headers).get('x-nxopen-api-key')});
    return new Response(JSON.stringify(url.includes('/basic')?{character_exp_rate:'42.1'}:{account_list:[]}),{status:200});
  };
  try {
    assert.deepEqual(await fetchRoster('sample-key'),[]);
    assert.equal((await fetchBasic('sample-key','oc id')).expRate,42.1);
    assert.deepEqual(calls.map(c=>c.key),['sample-key','sample-key']);
    assert.match(calls[0]!.url,/\/character\/list$/);
    assert.match(calls[1]!.url,/\/character\/basic\?ocid=oc\+id$/);
    assert.equal(calls.some(c=>c.url.includes('sample-key')),false);
  } finally {globalThis.fetch=original;}
});
test('invalid key and rate-limit get safe messages',async()=>{
  const original=globalThis.fetch;
  try {
    for(const status of [401,403,429]){
      globalThis.fetch=async()=>new Response('{}',{status});
      await assert.rejects(fetchRoster('secret'),e=>e instanceof NexonError&&e.status===status&&!e.message.includes('secret'));
    }
  } finally {globalThis.fetch=original;}
});
test('detail enrichment serializes and spaces reads, does not discard partial results',async()=>{
  const roster=makeDemo().characters;
  let active=0;
  let maximum=0;
  let done=0;const waits:number[]=[];
  const result=await enrichRoster(roster,'key',(d)=>done=d,async(_key,ocid)=>{
    active++;maximum=Math.max(maximum,active);
    await new Promise(r=>setTimeout(r,3));active--;
    if(ocid==='demo-1')throw new NexonError('test',500);
    return {expRate:50,fetchedAt:new Date().toISOString()};
  },async ms=>{waits.push(ms);});
  assert.equal(maximum,1);
  assert.deepEqual(waits,Array(10).fill(DETAIL_REQUEST_SPACING_MS));
  assert.equal(done,10);
  assert.equal(result.failed,1);
  assert.equal(result.characters[0]!.basic?.expRate,50);
});
test('rate-limit stops new detail requests',async()=>{
  let calls=0;
  const roster=makeDemo().characters;
  const result=await enrichRoster(roster,'key',undefined,async()=>{
    calls++;if(calls===3)throw new NexonError('limit',429,'OPENAPI00007',45_000);
    return {expRate:42,fetchedAt:new Date().toISOString()};
  },async()=>{});
  assert.equal(calls,3);
  assert.equal(result.failed,0);
  assert.equal(result.deferred,roster.length-2);
  assert.equal(result.blocked,'rate-limit');
  assert.equal(result.retryAfterMs,45_000);
  assert.equal(result.characters.filter(c=>c.basic?.expRate===42).length,2);
});

test('pending details omit recently successful lookups and prioritize missing over stale',()=>{
  const now=Date.now(),roster=makeDemo().characters;
  const recent={...roster[0]!,basic:{fetchedAt:new Date(now-10_000).toISOString()}};
  const stale={...roster[1]!,basic:{fetchedAt:new Date(now-DETAIL_REFRESH_MS).toISOString()}};
  const missing={...roster[2]!,basic:undefined};
  assert.deepEqual(pendingDetails([recent,stale,missing],now).map(c=>c.id),[missing.id,stale.id]);
});
test('documented Nexon error codes are distinguished without exposing upstream message',async()=>{
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>new Response(JSON.stringify({error:{name:'OPENAPI00009',message:'PRIVATE upstream body'}}),{status:400});
    await assert.rejects(fetchBasic('secret','character'),e=>e instanceof NexonError&&e.code==='OPENAPI00009'&&!e.message.includes('PRIVATE'));
  }finally{globalThis.fetch=original;}
});
