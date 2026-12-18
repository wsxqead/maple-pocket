import { createHandler } from '../server/handler';
import { PrivateBlobStore } from '../server/store';

function handle(request:Request){
  const store=process.env.BLOB_READ_WRITE_TOKEN||process.env.BLOB_STORE_ID ? new PrivateBlobStore():undefined;
  return createHandler({code:process.env.MAPLE_ACCESS_CODE,key:process.env.NEXON_API_KEY,store})(request);
}
export const GET=handle;
export const POST=handle;
