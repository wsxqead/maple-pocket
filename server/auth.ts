import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
const TTL=7*24*60*60;
export const validAccessCode=(code:string|undefined):code is string => !!code && code.length>=32 && code.length<=256 && !/\s/.test(code);
function digest(value:string){return createHash('sha256').update(value).digest();}
function sign(value:string,code:string){return createHmac('sha256',code).update('maple-pocket/session/v1:'+value).digest('base64url');}
export function verifyCode(candidate:unknown,code:string){
  return typeof candidate==='string'&&candidate.length<=256&&timingSafeEqual(digest(candidate),digest(code));
}
function secure(request:Request){return new URL(request.url).protocol==='https:'||process.env.VERCEL==='1';}
function cookieName(request:Request){return secure(request)?'__Host-maple-session':'maple-session';}
export function sessionCookie(request:Request,code:string,now=Date.now()){
  const value=`${Math.floor(now/1000)+TTL}.${randomBytes(16).toString('base64url')}`;
  return `${cookieName(request)}=${value}.${sign(value,code)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${TTL}${secure(request)?'; Secure':''}`;
}
export function clearCookie(request:Request){
  return `${cookieName(request)}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure(request)?'; Secure':''}`;
}
export function authenticated(request:Request,code:string,now=Date.now()){
  const cookie=request.headers.get('cookie')?.split(';').map(c=>c.trim()).find(c=>c.startsWith(cookieName(request)+'='))?.split('=')[1];
  if(!cookie||cookie.length>200)return false;
  const [expiry,nonce,signature,...rest]=cookie.split('.');
  if(!expiry||!nonce||!signature||rest.length||!/^\d{10}$/.test(expiry)||!/^[-\w]{22}$/.test(nonce)||!/^[-\w]{43}$/.test(signature))return false;
  const expiryTime=Number(expiry);const seconds=Math.floor(now/1000);
  if(expiryTime<=seconds||expiryTime>seconds+TTL)return false;
  return timingSafeEqual(digest(signature),digest(sign(expiry+'.'+nonce,code)));
}
export function sameOriginMutation(request:Request){
  return request.headers.get('origin')===new URL(request.url).origin && request.headers.get('x-maple-request')==='1';
}
