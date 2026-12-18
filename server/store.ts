import { get, head, put, BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import { EMPTY_COLLECTION } from '../src/model';
import type { Collection } from '../src/model';

export class ConflictError extends Error {}
export interface Snapshot { collection: Collection; etag: string | null }
export interface Store {
  read(): Promise<Snapshot>;
  write(collection: Collection, etag: string | null): Promise<void>;
}
const PATH = 'maple-pocket/private/collection-v1.json';
type BlobClient = { get: typeof get; head: typeof head; put: typeof put };
export class PrivateBlobStore implements Store {
  constructor(private readonly blob:BlobClient={get,head,put}) {}
  private async readContent():Promise<Snapshot>{
    const result=await this.blob.get(PATH,{access:'private',useCache:false,headers:{'accept-encoding':'identity'}});
    if(!result)return {collection:structuredClone(EMPTY_COLLECTION),etag:null};
    if(result.statusCode!==200||result.blob.size>3_000_000)throw new Error('저장 데이터 확인 실패');
    const data=await new Response(result.stream).json();
    if(data?.version!==1||!Array.isArray(data.collection?.characters)||!data.collection?.notes)
      throw new Error('저장 데이터 형식 오류');
    return {collection:data.collection as Collection,etag:result.blob.etag};
  }
  private async revision():Promise<string|null>{
    try{
      const metadata=await this.blob.head(PATH);
      // Only accept a real version token; never fall back to an unconditional overwrite.
      if(typeof metadata.etag!=='string'||!metadata.etag.trim())throw new Error('저장 버전 확인 실패');
      return metadata.etag;
    }catch(e){if(e instanceof BlobNotFoundError)return null;throw e;}
  }
  async read():Promise<Snapshot>{
    // The HTTP GET ETag can differ from the Blob API metadata ETag (e.g. HTTP
    // encoding/proxy transformations). Only the metadata token is used for CAS.
    let before=await this.revision();
    for(let attempt=0;attempt<4;attempt++){
      const content=await this.readContent();
      const after=await this.revision();
      // Origin read is bracketed by metadata reads. Never pair an old body
      // with a newer metadata token or overwrite a note written by another device.
      if(before===after && (after===null?content.etag===null:content.etag!==null))
        return {collection:content.collection,etag:after};
      before=after;
    }
    throw new ConflictError('저장 데이터가 변경되었습니다.');
  }
  async write(collection: Collection, etag: string | null): Promise<void> {
    try {
      await this.blob.put(PATH, JSON.stringify({version:1,collection}), {
        access:'private', contentType:'application/json', addRandomSuffix:false,
        allowOverwrite:etag!==null, ...(etag===null?{}:{ifMatch:etag})
      });
    } catch(e) {
      // First-write race: after a failed create, check whether another writer created the object.
      if(e instanceof BlobPreconditionFailedError) throw new ConflictError();
      if(etag===null){
        const current=await this.revision();
        if(current!==null) throw new ConflictError();
      }
      throw e;
    }
  }
}
// For local integration tests only, never used by a deployed instance.
export class MemoryStore implements Store {
  private snapshot:Snapshot={collection: structuredClone(EMPTY_COLLECTION),etag:null};
  private revision=0;
  async read(){return structuredClone(this.snapshot);}
  async write(collection:Collection,etag:string|null){
    if(this.snapshot.etag!==etag)throw new ConflictError();
    this.snapshot={collection:structuredClone(collection),etag:String(++this.revision)};
  }
}
export async function updateStore(store:Store, updater:(collection:Collection)=>Collection):Promise<Collection> {
  for(let attempt=0;attempt<4;attempt++){
    try{
      const snapshot=await store.read();
      const collection=updater(snapshot.collection);
      await store.write(collection,snapshot.etag);
      return collection;
    }catch(e){
      if(!(e instanceof ConflictError))throw e;
      if(attempt<3)await new Promise(resolve=>setTimeout(resolve,100*(2**attempt)));
    }
  }
  throw new ConflictError('다른 기기에서 변경되었습니다. 다시 시도해 주세요.');
}
