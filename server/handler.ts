import { authenticated, clearCookie, sameOriginMutation, sessionCookie, validAccessCode, verifyCode } from './auth';
import { ConflictError, updateStore } from './store';
import type { Store } from './store';
import { CATEGORIES, freshCollection, isFresh, mergeRoster, needsBasicRefresh, remainingDetailPause } from '../src/model';
import type { Collection, Note } from '../src/model';
import { enrichRoster, fetchRoster, NexonError, DEFAULT_RATE_PAUSE_MS, detailReason } from '../src/nexon';

export type Config={
  code?:string;
  key?:string;
  store?:Store;
  roster?:typeof fetchRoster;
  enrich?:typeof enrichRoster;
};
class RequestError extends Error {readonly status:number;constructor(message:string,status:number){super(message);this.status=status;}}
const reply=(body:unknown,status=200,cookie?:string)=>new Response(JSON.stringify(body),{status,headers:{
  'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff',
  'referrer-policy':'no-referrer',...(cookie?{'set-cookie':cookie}:{})
}});
function validateNote(raw:unknown):Note{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new RequestError('메모 형식이 잘못되었습니다.',400);
  const note=raw as Record<string,unknown>;
  if(typeof note.alias!=='string'||note.alias.length>30||typeof note.memo!=='string'||note.memo.length>500
    ||!CATEGORIES.includes(note.category as Note['category'])||typeof note.favorite!=='boolean'
    ||(note.targetLevel!==undefined&&(typeof note.targetLevel!=='number'||!Number.isInteger(note.targetLevel)||note.targetLevel<1||note.targetLevel>300)))
      throw new RequestError('메모 값이 올바르지 않습니다.',400);
  return {alias:note.alias.trim(),memo:note.memo.trim(),category:note.category as Note['category'],favorite:note.favorite,targetLevel:note.targetLevel as number|undefined};
}
async function requestBody(request:Request){
  if(!request.headers.get('content-type')?.startsWith('application/json'))throw new RequestError('잘못된 요청입니다.',400);
  const reader=request.body?.getReader();
  if(!reader)throw new RequestError('요청 본문이 없습니다.',400);
  let length=0;const chunks:Uint8Array[]=[];
  while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;
    if(length>16_384){await reader.cancel();throw new RequestError('요청이 너무 큽니다.',413);}chunks.push(part.value);}
  const content=Buffer.concat(chunks);
  try{const value=JSON.parse(content.toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value as Record<string,unknown>;}
  catch{throw new RequestError('잘못된 JSON입니다.',400);}
}
const fail=(message:string,status:number)=>{throw new RequestError(message,status);};
function assertCurrent(c:Collection,syncedAt:unknown){if(typeof syncedAt!=='string'||!isFresh(c.syncedAt)||c.syncedAt!==syncedAt)throw new RequestError('다른 기기에서 캐릭터를 갱신했습니다. 다시 불러와 주세요.',409);}
export function createHandler(config:Config){
  const configured=validAccessCode(config.code)&&!!config.key?.trim()&&!!config.store;
  const code=config.code??'',key=config.key??'',store=config.store;
  const roster=config.roster??fetchRoster,enrich=config.enrich??enrichRoster;
  return async function handle(request:Request):Promise<Response>{
    try{
      if(request.method==='GET'){
        const signedIn=configured&&authenticated(request,code);
        if(!signedIn)return reply({configured,authenticated:false});
        const snapshot=await store!.read();
        const collection=freshCollection(snapshot.collection);
        // If the official roster is stale, purge its stored API fields; keep personal notes.
        if(snapshot.collection.characters.length&&!isFresh(snapshot.collection.syncedAt)){
          const current=await updateStore(store!,c=>freshCollection(c));
          return reply({configured,authenticated:true,collection:current});
        }
        return reply({configured,authenticated:true,collection});
      }
      if(request.method!=='POST')return reply({error:'지원하지 않는 요청입니다.'},405);
      if(!sameOriginMutation(request))return reply({error:'허용되지 않는 요청입니다.'},403);
      const body=await requestBody(request);
      if(!configured)return reply({error:'서버 설정을 완료해야 합니다.'},503);
      if(body.action==='login'){
        if(!verifyCode(body.code,code))return reply({error:'접속 코드가 올바르지 않습니다.'},401);
        const snapshot=await store!.read();
        return reply({configured:true,authenticated:true,collection:freshCollection(snapshot.collection)},200,sessionCookie(request,code));
      }
      if(body.action==='logout')return reply({authenticated:false},200,clearCookie(request));
      if(!authenticated(request,code))return reply({error:'다시 로그인해 주세요.'},401);
      if(body.action==='refresh'){
        const cached=await store!.read();
        if(remainingDetailPause(cached.collection)>0)return reply({collection:freshCollection(cached.collection)});
        const requestedAt=new Date().toISOString();
        let characters;
        try{characters=await roster(key);}
        catch(e){
          if(!(e instanceof NexonError)||detailReason(e)!=='rate-limit')throw e;
          const pauseUntil=new Date(Date.now()+Math.max(DEFAULT_RATE_PAUSE_MS,e.retryAfterMs??0)).toISOString();
          const collection=await updateStore(store!,c=>({...c,detailPauseUntil:c.detailPauseUntil&&c.detailPauseUntil>pauseUntil?c.detailPauseUntil:pauseUntil}));
          console.warn('Maple Pocket API: roster lookup rate limit');
          return reply({collection:freshCollection(collection)});
        }
        if(characters.length>1000)return reply({error:'캐릭터 목록이 너무 큽니다.'},422);
        const collection=await updateStore(store!,c=>{
          // A newer refresh has already committed; return its data instead of overwriting it.
          if(c.syncedAt&&c.syncedAt>requestedAt)return c;
          return mergeRoster(c,characters,requestedAt);
        });
        return reply({collection:freshCollection(collection)});
      }
      if(body.action==='details'){
        const ids=body.ids;
        if(!Array.isArray(ids)||ids.length===0||ids.length>12||ids.some(id=>typeof id!=='string'||id.length>1024))return reply({error:'상세 조회 요청이 올바르지 않습니다.'},400);
        const snapshot=await store!.read();assertCurrent(snapshot.collection,body.syncedAt);
        const set=new Set(ids);
        const selected=snapshot.collection.characters.filter(c=>set.has(c.id));
        if(selected.length!==set.size)return reply({error:'등록된 캐릭터만 조회할 수 있습니다.'},400);
        const pending=selected.filter(c=>needsBasicRefresh(c));
        const pause=remainingDetailPause(snapshot.collection);
        if(pause>0)return reply({collection:freshCollection(snapshot.collection),failed:0,deferred:pending.length,blocked:'rate-limit',retryAfterMs:pause});
        if(!pending.length)return reply({collection:freshCollection(snapshot.collection),failed:0,deferred:0});
        const result=await enrich(pending,key);
        const detailMap=new Map(result.characters.map(c=>[c.id,c.basic]));
        const pauseUntil=result.blocked==='rate-limit'?new Date(Date.now()+Math.max(DEFAULT_RATE_PAUSE_MS,result.retryAfterMs??0)).toISOString():undefined;
        const collection=await updateStore(store!,c=>{
          assertCurrent(c,body.syncedAt);
          // Never replace newer successful details from another device.
          return {...c,...(pauseUntil?{detailPauseUntil:c.detailPauseUntil&&c.detailPauseUntil>pauseUntil?c.detailPauseUntil:pauseUntil}:{}),characters:c.characters.map(c=>{
            const detail=detailMap.get(c.id);
            return detail&&(!c.basic||detail.fetchedAt>=c.basic.fetchedAt)?{...c,basic:detail}:c;
          })};
        });
        if(result.failed||result.blocked)console.warn('Maple Pocket API: detail lookup summary',JSON.stringify({failed:result.failed,deferred:result.deferred??0,blocked:result.blocked,reasons:result.reasons}));
        return reply({collection:freshCollection(collection),failed:result.failed,deferred:result.deferred??0,blocked:result.blocked,reasons:result.reasons,retryAfterMs:result.retryAfterMs});
      }
      if(body.action==='note'){
        const id=body.id;
        if(typeof id!=='string'||id.length>1024)return reply({error:'캐릭터 식별 정보가 올바르지 않습니다.'},400);
        const note=validateNote(body.note);
        const collection=await updateStore(store!,c=>{
          if(!isFresh(c.syncedAt)||!c.characters.some(c=>c.id===id))return fail('캐릭터를 다시 불러와 주세요.',409);
          return {...c,notes:{...c.notes,[id]:note}};
        });
        return reply({collection:freshCollection(collection)});
      }
      return reply({error:'지원하지 않는 요청입니다.'},400);
    }catch(e){
      if(e instanceof RequestError)return reply({error:e.message},e.status);
      if(e instanceof ConflictError){console.warn('Maple Pocket API: storage version conflict after retry');return reply({error:'저장소 변경이 감지되었습니다. 잠시 후 다시 동기화해 주세요.'},409);}
      if(e instanceof NexonError)return reply({error:e.message},e.status===429?429:502);
      // Never include upstream error bodies or environment values in responses/logs.
      console.error('Maple Pocket API: internal storage/request failure');
      return reply({error:'서버 저장소 또는 네트워크에 문제가 있습니다. 잠시 후 다시 시도해 주세요.'},503);
    }
  };
}
