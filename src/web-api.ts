import type { Collection, Note } from './model';
import type { DetailSummary } from './nexon';
export type WebSession={configured:boolean;authenticated:boolean;collection?:Collection};
export class WebApiError extends Error{
  readonly status:number;
  constructor(message:string,status:number){super(message);this.status=status;}
}
async function api<T>(body?:Record<string,unknown>):Promise<T>{
  const response=await fetch('/api/pocket',body?{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'content-type':'application/json','x-maple-request':'1'},
    body:JSON.stringify(body)
  }:{credentials:'same-origin',cache:'no-store'});
  let data;
  try{data=await response.json();}catch{throw new WebApiError('웹 서버가 아직 연결되지 않았습니다.',response.status);}
  if(!response.ok)throw new WebApiError(typeof data.error==='string'?data.error:'서버 요청에 실패했습니다.',response.status);
  return data as T;
}
export const getWebSession=()=>api<WebSession>();
export const loginWeb=(code:string)=>api<WebSession>({action:'login',code});
export const logoutWeb=()=>api<{authenticated:boolean}>({action:'logout'});
export const refreshWeb=()=>api<{collection:Collection}>({action:'refresh'});
export const detailsWeb=(ids:string[],syncedAt:string)=>api<{collection:Collection}&DetailSummary>({action:'details',ids,syncedAt});
export const saveWebNote=(id:string,note:Note)=>api<{collection:Collection}>({action:'note',id,note});
