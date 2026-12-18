import type { Character } from './model.ts';
const BASE = 'https://open.api.nexon.com/maplestory/v1';
export class NexonError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) { super(message); this.name = 'NexonError'; this.status = status; }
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
      const message = response.status === 401 || response.status === 403
        ? 'API Key를 확인해 주세요. 본인 계정에서 발급한 키가 필요합니다.'
        : response.status === 429 ? 'API 조회 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.'
        : '넥슨 API 조회에 실패했습니다. (HTTP ' + response.status + ')';
      throw new NexonError(message, response.status);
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
  characters: Character[], key: string,
  onProgress?: (done: number, total: number) => void,
  getBasic: typeof fetchBasic = fetchBasic
): Promise<{characters: Character[]; failed: number}> {
  let index = 0;
  let done = 0;
  let stop = false;
  let failed = 0;
  const result = [...characters];
  async function worker() {
    while (!stop && index < characters.length) {
      const i = index++;
      const c = characters[i]!;
      try {
        result[i] = { ...c, basic: await getBasic(key, c.ocid) };
      } catch (e) {
        failed++;
        if (e instanceof NexonError && (e.status === 429 || e.status === 401 || e.status === 403)) stop = true;
      } finally {
        done++;
        onProgress?.(done, characters.length);
      }
    }
  }
  await Promise.all(Array.from({length: Math.min(3, characters.length)}, worker));
  return { characters: result, failed: failed + characters.length - done };
}
