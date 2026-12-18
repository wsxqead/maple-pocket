import type { Character, Collection, Note, SavedState } from './model.ts';
import { EMPTY_COLLECTION } from './model.ts';
const sample: [string, string, string, number, Note['category'], string, boolean, number?][] = [
  ['달빛의기억', '아델', '스카니아', 285, '본캐', '주력 아델', true, 290],
  ['겨울의노래', '비숍', '스카니아', 275, '부캐', '파티 비숍', true, 280],
  ['푸른하늘빛', '나이트로드', '루나', 260, '보스돌이', '', false, 265],
  ['별빛하나', '메르세데스', '스카니아', 250, '유니온', '경험치 링크', false, 250],
  ['작은여우', '아란', '스카니아', 242, '부캐', '', false, 250],
  ['오늘도맑음', '은월', '루나', 235, '유니온', '', false, 250],
  ['구름조각', '윈드브레이커', '스카니아', 220, '보스돌이', '', true, 260],
  ['그냥만든캐릭', '데몬어벤져', '루나', 200, '육성 예정', '링크용', false, 210],
  ['새벽편지', '팬텀', '스카니아', 141, '유니온', '', false, 200],
  ['봄비한방울', '라라', '스카니아', 120, '미분류', '', false, 200],
];
export function makeDemo(): Collection {
  const notes: Record<string, Note> = {};
  const characters: Character[] = sample.map(([name, job, world, level, category, alias, favorite, targetLevel], i) => {
    const id = 'demo-' + i;
    notes[id] = { category, alias, memo: i === 0 ? '예시: 다음 목표 290레벨. 주력 캐릭터.' : '', favorite, targetLevel };
    return { id, accountId: 'demo', ocid: id, name, job, world, level,
      basic: { expRate: Number((64.3 - i * 4.31).toFixed(2)), guild: i < 2 ? '예시 길드' : undefined, fetchedAt: new Date().toISOString() } };
  });
  return { characters, notes, syncedAt: null };
}
export function initialState(): SavedState {
  return {version: 1, mode: 'demo', theme: 'light', demo: makeDemo(), live: {...EMPTY_COLLECTION, characters: [], notes: {}}};
}
