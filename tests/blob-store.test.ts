import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import type { get, head, put } from '@vercel/blob';
import { PrivateBlobStore, updateStore } from '../server/store.ts';
import { createHandler } from '../server/handler.ts';
import { EMPTY_COLLECTION, EMPTY_NOTE } from '../src/model.ts';
import type { Character, Collection } from '../src/model.ts';

type Client = { get:typeof get; head:typeof head; put:typeof put };
function fakeBlob(initial?:Collection){
  let body=initial?JSON.stringify({version:1,collection:initial}):null;
  let revision=initial?1:0;
  let duringGet:(()=>void)|undefined;
  const writes:string[]=[];
  const client={
    async head(){if(body===null)throw new BlobNotFoundError();return {etag:'"metadata-'+revision+'"'};},
    async get(_path:string,opts:Parameters<typeof get>[1]){
      assert.equal(opts.access,'private');assert.equal(opts.useCache,false);
      assert.equal((opts.headers as Record<string,string>)['accept-encoding'],'identity');
      if(body===null)return null;
      const saved=body; const etag='W/"http-'+revision+'"';
      duringGet?.();duringGet=undefined;
      return {statusCode:200,blob:{size:saved.length,etag},stream:new Response(saved).body};
    },
    async put(_path:string,data:string,opts:Parameters<typeof put>[2]){
      assert.equal(opts.access,'private');
      if(body===null){assert.equal(opts.allowOverwrite,false);}
      else if(!opts.allowOverwrite||opts.ifMatch!==('"metadata-'+revision+'"'))throw new BlobPreconditionFailedError();
      body=data;revision++;writes.push(opts.ifMatch??'create');
      return {etag:'"metadata-'+revision+'"'};
    }
  } as unknown as Client;
  return {client,writes,changeDuringNextRead(updater:(c:Collection)=>Collection){
    duringGet=()=>{body=JSON.stringify({version:1,collection:updater(JSON.parse(body!).collection)});revision++;}
  }};
}

test('private blob uses metadata ETag, not HTTP ETag, for existing record',async()=>{
  const f=fakeBlob(structuredClone(EMPTY_COLLECTION));const store=new PrivateBlobStore(f.client);
  await updateStore(store,c=>({...c,notes:{entry:{...EMPTY_NOTE,alias:'preserve'}}}));
  assert.deepEqual(f.writes,['"metadata-1"']);
  assert.equal((await store.read()).collection.notes.entry?.alias,'preserve');
});
test('private blob creates record with overwrite disabled when absent',async()=>{
  const f=fakeBlob();const store=new PrivateBlobStore(f.client);
  assert.equal((await store.read()).etag,null);
  await updateStore(store,c=>({...c,syncedAt:new Date().toISOString()}));
  assert.deepEqual(f.writes,['create']);
});
test('revision change during origin read cannot discard concurrent edits',async()=>{
  const f=fakeBlob(structuredClone(EMPTY_COLLECTION));const store=new PrivateBlobStore(f.client);
  f.changeDuringNextRead(c=>({...c,notes:{external:{...EMPTY_NOTE,alias:'다른 기기'}}}));
  await updateStore(store,c=>({...c,notes:{...c.notes,local:{...EMPTY_NOTE,alias:'내 기기'}}}));
  const result=(await store.read()).collection;
  assert.equal(result.notes.external?.alias,'다른 기기');
  assert.equal(result.notes.local?.alias,'내 기기');
  assert.deepEqual(f.writes,['"metadata-2"']);
});
test('53-character sync stores all five image/experience batches with real metadata CAS behavior',async()=>{
  const f=fakeBlob();const store=new PrivateBlobStore(f.client);
  const chars:Character[]=Array.from({length:53},(_,i)=>({id:'fixture-'+i,accountId:'account',ocid:'ocid-'+i,name:'Character '+i,world:'테스트',job:'아델',level:200}));
  const code='TEST_ONLY_MAPLE_ACCESS_CODE_DO_NOT_USE_123456';
  const handler=createHandler({code,key:'test-key',store,roster:async()=>chars,enrich:async roster=>({characters:roster.map(c=>({...c,basic:{image:'https://avatar.example.test/'+c.ocid+'.png',expRate:42.1,fetchedAt:new Date().toISOString()}})),failed:0})});
  let cookie='';
  const request=(body:unknown)=>handler(new Request('https://maple.example/api/pocket',{method:'POST',headers:{'content-type':'application/json','x-maple-request':'1',origin:'https://maple.example',...(cookie?{cookie}:{})},body:JSON.stringify(body)}));
  const login=await request({action:'login',code});assert.equal(login.status,200);cookie=login.headers.get('set-cookie')!.split(';')[0]!;
  let r=await request({action:'refresh'});assert.equal(r.status,200);
  let data=await r.json();const syncedAt=data.collection.syncedAt;
  for(let i=0;i<chars.length;i+=12){
    r=await request({action:'details',ids:chars.slice(i,i+12).map(c=>c.id),syncedAt});assert.equal(r.status,200);data=await r.json();assert.equal(data.failed,0);
  }
  assert.equal(data.collection.characters.filter((c:Character)=>c.basic?.image&&c.basic.expRate===42.1).length,53);
  assert.equal((await store.read()).collection.characters.filter(c=>c.basic?.image).length,53);
  assert.equal(f.writes.length,6);
});
