import type { SavedState } from './model';
import { EMPTY_COLLECTION } from './model';
const KEY = 'maple-pocket-demo-v1';
export async function readState(): Promise<SavedState | undefined> {
  const raw = localStorage.getItem(KEY);
  if (!raw) return;
  const value = JSON.parse(raw);
  return value?.version === 1 ? {...value,mode:'demo',live:EMPTY_COLLECTION} as SavedState : undefined;
}
export async function writeState(state: SavedState): Promise<void> {
  // Never persist actual character data, login codes, or API keys in browser storage.
  localStorage.setItem(KEY, JSON.stringify({...state,mode:'demo',live:EMPTY_COLLECTION}));
}
export async function readKey(): Promise<string | null> { return null; }
export async function writeKey(_value: string): Promise<void> { throw new Error('API Key는 서버에서 관리합니다.'); }
export async function removeKey(): Promise<void> {}
