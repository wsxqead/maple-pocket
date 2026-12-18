import type { SavedState } from './model';
const KEY = 'maple-pocket-demo-v1';
export async function readState(): Promise<SavedState | undefined> {
  const raw = localStorage.getItem(KEY);
  if (!raw) return;
  const value = JSON.parse(raw);
  return value?.version === 1 ? value as SavedState : undefined;
}
export async function writeState(state: SavedState): Promise<void> {
  localStorage.setItem(KEY, JSON.stringify(state));
}
// Web is a demo preview only. Never persist credentials there.
export async function readKey(): Promise<string | null> { return null; }
export async function writeKey(_value: string): Promise<void> { throw new Error('API Key는 모바일 앱에서만 저장할 수 있습니다.'); }
export async function removeKey(): Promise<void> {}
