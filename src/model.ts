export const CATEGORIES = ['미분류', '본캐', '부캐', '보스돌이', '유니온', '육성 예정'] as const;
export type Category = typeof CATEGORIES[number];
export type Sort = 'level-desc' | 'level-asc' | 'name' | 'job';
export type Character = {
  id: string;
  accountId: string;
  ocid: string;
  name: string;
  world: string;
  job: string;
  level: number;
  basic?: {
    image?: string;
    expRate?: number;
    guild?: string;
    createdAt?: string;
    lastLogin?: string;
    liberation?: string;
    fetchedAt: string;
  };
};
export type Note = { alias: string; category: Category; memo: string; favorite: boolean; targetLevel?: number };
export type Collection = {
  characters: Character[];
  notes: Record<string, Note>;
  syncedAt: string | null;
  detailPauseUntil?: string;
};
export type SavedState = { version: 1; mode: 'demo' | 'live'; theme: 'light' | 'dark'; demo: Collection; live: Collection };
export const EMPTY_NOTE: Note = { alias: '', category: '미분류', memo: '', favorite: false };
export const EMPTY_COLLECTION: Collection = { characters: [], notes: {}, syncedAt: null };
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const DETAIL_REFRESH_MS = 15 * 60 * 1000;
export function needsBasicRefresh(c:Character,now=Date.now()):boolean {
  const fetched=Date.parse(c.basic?.fetchedAt??'');
  return !Number.isFinite(fetched)||fetched>now||now-fetched>=DETAIL_REFRESH_MS;
}
export function pendingDetails(characters:Character[],now=Date.now()):Character[] {
  // First finish missing details, then update older successful results.
  return characters.filter(c=>needsBasicRefresh(c,now)).sort((a,b)=>Number(!!a.basic)-Number(!!b.basic));
}
export function remainingDetailPause(c:Collection,now=Date.now()):number{
  const until=Date.parse(c.detailPauseUntil??'');
  return Number.isFinite(until)?Math.max(0,until-now):0;
}
export function isFresh(date: string | null | undefined, now = Date.now()): boolean {
  if (!date) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && time <= now && now - time < MAX_AGE_MS;
}
export function freshCollection(collection: Collection, now = Date.now()): Collection {
  if (!isFresh(collection.syncedAt, now)) return { ...collection, characters: [] };
  return { ...collection, characters: collection.characters.map(c => isFresh(c.basic?.fetchedAt, now) ? c : { ...c, basic: undefined }) };
}
export function noteFor(collection: Collection, id: string): Note {
  return collection.notes[id] ?? EMPTY_NOTE;
}
export function mergeRoster(previous: Collection, characters: Character[], syncedAt: string): Collection {
  const old = new Map(previous.characters.map(c => [c.id, c]));
  return {
    ...previous,
    notes: previous.notes,
    syncedAt,
    characters: characters.map(c => {
      const basic = old.get(c.id)?.basic;
      return { ...c, basic: isFresh(basic?.fetchedAt) ? basic : undefined };
    }),
  };
}
export function filterCharacters(collection: Collection, options: {
  query?: string; world?: string; category?: Category | '전체'; account?: string;
  favorites?: boolean; sort?: Sort;
}): Character[] {
  const search = options.query?.trim().toLocaleLowerCase('ko') || '';
  return collection.characters.filter(c => {
    const note = noteFor(collection, c.id);
    return (!options.world || c.world === options.world)
      && (!options.account || c.accountId === options.account)
      && (!options.category || options.category === '전체' || note.category === options.category)
      && (!options.favorites || note.favorite)
      && (!search || [c.name, c.job, c.world, note.alias, note.memo].some(value => value.toLocaleLowerCase('ko').includes(search)));
  }).sort((a, b) => {
    const nameOrder = a.name.localeCompare(b.name, 'ko');
    switch (options.sort) {
      case 'level-asc': return a.level - b.level || nameOrder;
      case 'name': return nameOrder;
      case 'job': return a.job.localeCompare(b.job, 'ko') || b.level - a.level || nameOrder;
      default: return b.level - a.level || nameOrder;
    }
  });
}
export function getStats(characters: Character[]) {
  return {
    count: characters.length,
    highest: characters.reduce((highest, c) => Math.max(highest, c.level), 0),
    worlds: new Set(characters.map(c => c.world)).size,
    level200: characters.filter(c => c.level >= 200).length,
    jobs: new Set(characters.map(c => c.job)).size,
  };
}
export function validateTargetLevel(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const n = Number(value);
  if (!/^\d+$/.test(value.trim()) || !Number.isInteger(n) || n < 1 || n > 300) throw new Error('목표 레벨은 1~300 사이의 정수로 입력해 주세요.');
  return n;
}
