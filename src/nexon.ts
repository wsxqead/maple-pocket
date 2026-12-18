import type { Character } from './model.ts';
const BASE = 'https://open.api.nexon.com/maplestory/v1';
export const DETAIL_REQUEST_SPACING_MS=350;
export const DEFAULT_RATE_PAUSE_MS=30_000;
export type DetailReason='rate-limit'|'permission'|'invalid'|'preparing'|'maintenance'|'network'|'upstream'|'timeout';
export type DetailSummary={failed:number;deferred?:number;blocked?:DetailReason;reasons?:Partial<Record<DetailReason,number>>;retryAfterMs?:number};
export class NexonError extends Error {
  constructor(message:string,readonly status?:number,readonly code?:string,readonly retryAfterMs?:number){super(message);this.name='NexonError';}
}
export function detailReason(error:unknown):DetailReason {
  if(!(error instanceof NexonError))return 'network';
  if(error.status===429||error.code==='OPENAPI00007')return 'rate-limit';
  if(error.status===401||error.status===403||['OPENAPI00005','OPENAPI00006'].includes(error.code??''))return 'permission';
  if(error.code==='OPENAPI00003'||error.code==='OPENAPI00004'||error.status===404)return 'invalid';
  if(error.code==='OPENAPI00009')return 'preparing';
  if(error.status===503||['OPENAPI00010','OPENAPI00011','OPENAPI000010','OPENAPI000011'].includes(error.code??''))return 'maintenance';
  return error.status===undefined?'network':'upstream';
}
function parseRetryAfter(value:string|null):number|undefined {
  if(!value)return undefined;
  const ms=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-Date.now();
  return Number.isFinite(ms)&&ms>0?Math.min(ms,24*60*60*1000):undefined;
}
type Obj = Record<string, unknown>;
function object(data: unknown): Obj {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new NexonError('응답 형식이 예상과 다릅니다.');
  return data as Obj;
}
function string(data: unknown): string | undefined {
  return typeof data === 'string' && data.trim() ? data : undefined;
}
function requiredString(data: unknown): string {
  const value = string(data);
  if (!value) throw new NexonError('캐릭터 목록에 필수 정보가 없습니다.');
  return value;
}
function level(data: unknown): number {
  if (typeof data !== 'number' || !Number.isInteger(data) || data < 1) throw new NexonError('캐릭터 레벨 정보가 올바르지 않습니다.');
  return data;
}
export function parseRoster(raw: unknown): Character[] {
  const accounts = object(raw).account_list;
  if (!Array.isArray(accounts)) throw new NexonError('계정 목록을 읽을 수 없습니다.');
  const characters = new Map<string, Character>();
  for (const item of accounts) {
    const account = object(item);
    const accountId = requiredString(account.account_id);
    if (!Array.isArray(account.character_list)) throw new NexonError('캐릭터 목록을 읽을 수 없습니다.');
    for (const row of account.character_list) {
      const c = object(row);
      const ocid = requiredString(c.ocid);
      const id = JSON.stringify([accountId, ocid]);
      characters.set(id, {
        id, accountId, ocid, name: requiredString(c.character_name),
        world: requiredString(c.world_name), job: requiredString(c.character_class),
        level: level(c.character_level)
      });
    }
  }
  return [...characters.values()];
}
export function parseBasic(raw: unknown): NonNullable<Character['basic']> {
  const data = object(raw);
  const rate = typeof data.character_exp_rate === 'string' && data.character_exp_rate.trim() ? Number(data.character_exp_rate) : NaN;
  const image = string(data.character_image);
  return {
    image: image?.startsWith('https://') ? image : undefined,
    expRate: Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : undefined,
    guild: string(data.character_guild_name),
    createdAt: string(data.character_date_create),
    lastLogin: string(data.access_flag),
    liberation: string(data.liberation_quest_clear),
    fetchedAt: new Date().toISOString()
  };
}
async function request(path: string, key: string, params?: Record<string, string>): Promise<unknown> {
  const query = params ? '?' + new URLSearchParams(params).toString() : '';
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const response = await fetch(BASE + path + query, { headers: { 'x-nxopen-api-key': key.trim() }, signal: abort.signal });
    if (!response.ok) {
      // Only keep the documented error identifier, never the upstream error body.
      let code:string|undefined;
      try{
        const raw=await response.json();
        const name=raw?.error?.name;
        if(typeof name==='string'&&/^OPENAPI[0-9]{5,6}$/.test(name))code=name;
      }catch{}
      const reason=detailReason(new NexonError('',response.status,code));
      const message=reason==='permission'?'API Key 또는 조회 권한을 확인해 주세요.'
        :reason==='rate-limit'?'넥슨 API 조회 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.'
        :reason==='preparing'?'넥슨에서 캐릭터 정보를 준비 중입니다.'
        :reason==='maintenance'?'넥슨 API 점검 중입니다.'
        :'넥슨 API 조회에 실패했습니다. (HTTP '+response.status+')';
      throw new NexonError(message,response.status,code,parseRetryAfter(response.headers.get('retry-after')));
    }
    return await response.json();
  } catch (error) {
    if (error instanceof NexonError) throw error;
    throw new NexonError('네트워크 연결 또는 API 응답을 확인해 주세요.');
  } finally { clearTimeout(timer); }
}
export async function fetchRoster(key: string): Promise<Character[]> {
  if (!key.trim()) throw new NexonError('API Key를 입력해 주세요.');
  return parseRoster(await request('/character/list', key));
}
export async function fetchBasic(key: string, ocid: string) {
  return parseBasic(await request('/character/basic', key, { ocid }));
}
export async function enrichRoster(
  characters:Character[], key:string,
  onProgress?:(done:number,total:number)=>void,
  getBasic:typeof fetchBasic=fetchBasic,
  wait:(ms:number)=>Promise<void>=ms=>new Promise(resolve=>setTimeout(resolve,ms))
):Promise<{characters:Character[]}&DetailSummary>{
  const result=[...characters];
  const reasons:Partial<Record<DetailReason,number>>={};
  const started=Date.now();
  let failed=0,deferred=0,blocked:DetailReason|undefined,retryAfterMs:number|undefined;
  for(let i=0;i<characters.length;i++){
    // Sequential spacing also keeps requests crossing batch boundaries under
    // development-key limits. Preserve time for persisting the successful batch.
    if(Date.now()-started>=85_000){blocked='timeout';deferred=characters.length-i;break;}
    await wait(DETAIL_REQUEST_SPACING_MS);
    const c=characters[i]!;
    try{
      result[i]={...c,basic:await getBasic(key,c.ocid)};
      onProgress?.(i+1,characters.length);
    }catch(error){
      const reason=detailReason(error);
      if(reason==='rate-limit'||reason==='permission'||reason==='maintenance'){
        blocked=reason;deferred=characters.length-i;
        if(reason==='rate-limit')retryAfterMs=Math.max(DEFAULT_RATE_PAUSE_MS,error instanceof NexonError?error.retryAfterMs??0:0);
        break;
      }
      failed++;reasons[reason]=(reasons[reason]??0)+1;
      onProgress?.(i+1,characters.length);
    }
  }
  return {characters:result,failed,deferred,blocked,reasons,retryAfterMs};
}
