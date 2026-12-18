import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import type { SavedState } from './model';
let dbPromise: Promise<SQLite.SQLiteDatabase> | undefined;
async function db() {
  if (!dbPromise) dbPromise = (async () => {
    const database = await SQLite.openDatabaseAsync('maple-pocket.sqlite');
    await database.execAsync('CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL);');
    return database;
  })();
  return dbPromise;
}
export async function readState(): Promise<SavedState | undefined> {
  const row = await (await db()).getFirstAsync<{ payload: string }>('SELECT payload FROM app_state WHERE id=1');
  if (!row) return;
  const value = JSON.parse(row.payload);
  return value?.version === 1 ? value as SavedState : undefined;
}
export async function writeState(state: SavedState): Promise<void> {
  await (await db()).runAsync('INSERT INTO app_state(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload', JSON.stringify(state));
}
const KEY = 'maple_pocket_nexon_key';
export const readKey = () => SecureStore.getItemAsync(KEY);
export const writeKey = (value: string) => SecureStore.setItemAsync(KEY, value);
export const removeKey = () => SecureStore.deleteItemAsync(KEY);
