import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { EMPTY_COLLECTION } from '../src/model.ts';
import type { Collection } from '../src/model.ts';

export class ConflictError extends Error {}
export interface Snapshot { collection: Collection; etag: string | null }
export interface Store {
  read(): Promise<Snapshot>;
  write(collection: Collection, etag: string | null): Promise<void>;
}
const PATH = 'maple-pocket/private/collection-v1.json';
export class PrivateBlobStore implements Store {
  async read(): Promise<Snapshot> {
    const result = await get(PATH, { access: 'private', useCache: false });
    if (!result) return {collection: structuredClone(EMPTY_COLLECTION), etag: null};
    if (result.statusCode !== 200 || result.blob.size > 3_000_000) throw new Error('저장 데이터 확인 실패');
    const data = await new Response(result.stream).json();
    if (data?.version !== 1 || !Array.isArray(data.collection?.characters) || !data.collection?.notes)
      throw new Error('저장 데이터 형식 오류');
    return { collection: data.collection as Collection, etag: result.blob.etag };
  }
  async write(collection: Collection, etag: string | null): Promise<void> {
    try {
      await put(PATH, JSON.stringify({version:1,collection}), {
        access:'private', contentType:'application/json', addRandomSuffix:false,
        allowOverwrite:etag!==null, ...(etag===null?{}:{ifMatch:etag})
      });
    } catch(e) {
      // First-write race: after a failed create, check whether another writer created the object.
      if(e instanceof BlobPreconditionFailedError) throw new ConflictError();
      if(etag===null){
        const current=await this.read();
        if(current.etag!==null) throw new ConflictError();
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
    const snapshot=await store.read();
    const collection=updater(snapshot.collection);
    try{await store.write(collection,snapshot.etag);return collection;}
    catch(e){if(!(e instanceof ConflictError))throw e;}
  }
  throw new ConflictError('다른 기기에서 변경되었습니다. 다시 시도해 주세요.');
}
