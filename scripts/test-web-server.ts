// Test-only integration server with synthetic account and an in-memory store.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { createHandler } from '../server/handler.ts';
import { MemoryStore } from '../server/store.ts';
import type { Character } from '../src/model.ts';
const testCode='TEST_ONLY_MAPLE_ACCESS_CODE_DO_NOT_USE_123456';
const characters:Character[]=[
  {id:'["test-account","test1"]',accountId:'test-account',ocid:'test1',name:'연동테스트',world:'테스트 월드',job:'아델',level:270},
  {id:'["test-account","test2"]',accountId:'test-account',ocid:'test2',name:'연동부캐',world:'테스트 월드',job:'비숍',level:250},
];
const handle=createHandler({code:testCode,key:'test-key',store:new MemoryStore(),roster:async()=>characters,
  enrich:async roster=>({characters:roster.map(c=>({...c,basic:{image:"https://avatar.example.test/"+c.ocid+".png",expRate:42.1,fetchedAt:new Date().toISOString()}})),failed:0})});
const root=resolve('dist');
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
createServer(async(req,res)=>{
  try{
    const url=new URL(req.url??'/','http://127.0.0.1:4173');
    if(url.pathname==='/api/pocket'){
      const chunks:Buffer[]=[];let size=0;
      for await(const chunk of req){const buffer=Buffer.from(chunk);size+=buffer.length;if(size>16384){res.writeHead(413).end();return;}chunks.push(buffer);}
      const headers=new Headers();for(const [key,val] of Object.entries(req.headers)){if(typeof val==='string')headers.set(key,val);}
      const response=await handle(new Request(url,{method:req.method,headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}));
      res.writeHead(response.status,Object.fromEntries(response.headers.entries()));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
    if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
    const data=await readFile(path);
    res.writeHead(200,{'content-type':mime[extname(path)]??'application/octet-stream','cache-control':'no-store'}).end(data);
  }catch{res.writeHead(404).end();}
}).listen(4173,'127.0.0.1');
