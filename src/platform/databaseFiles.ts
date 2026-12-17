// The database files on disk: the downloaded copy in the app data folder ('user', under
// data/) and the snapshot bundled with the installer. Icons load through the asset protocol.
// In a browser preview (!isTauri()), JSON database files persist in IndexedDB and icons load
// directly from Data Dragon CDN.
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { DDRAGON, type BuilderIo } from '../core/data/builder/buildDatabase.ts';
import type { DataReader } from '../core/data/store.ts';
import type { RawJson } from '../core/shared/json.ts';
import { commands, type DataFolders } from './commands.ts';
import { nativeEvents } from './events.ts';

export type DatabaseSource = 'user' | 'bundled';
export const USER_DATA_DIR = 'data';
const BUILD_DIR = 'data-tmp';

const IDB_NAME = 'howtolol-db';
const IDB_STORE = 'files';
const DB_VER_KEY = 'howtolol:dbVersion';
let browserCdnVersion = '';

function recordMetaVersion(text: string | null) {
  if (!text) return;
  try {
    const parsed = JSON.parse(text) as { version?: string };
    if (parsed.version) {
      browserCdnVersion = parsed.version;
      localStorage.setItem(DB_VER_KEY, parsed.version);
    }
  } catch { /* ignore invalid meta */ }
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: string): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbKeys(prefix: string): Promise<string[]> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).getAllKeys();
    req.onsuccess = () => resolve((req.result as string[]).filter((k) => String(k).startsWith(prefix)));
    req.onerror = () => reject(req.error);
  });
}

async function idbDeletePrefix(prefix: string): Promise<void> {
  const keys = await idbKeys(prefix);
  if (!keys.length) return;
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    keys.forEach((k) => store.delete(k));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function databaseReader(source: DatabaseSource): DataReader {
  if (!isTauri()) {
    if (source === 'bundled') return async () => null;
    return async (file) => {
      const val = await idbGet(`${USER_DATA_DIR}/${file}`);
      if (file === 'meta.json') recordMetaVersion(val);
      return val;
    };
  }
  return source === 'user' ? (file) => commands.dataReadText(`${USER_DATA_DIR}/${file}`) : (file) => commands.bundledReadText(file);
}

export const dataFolders = (): Promise<DataFolders> => {
  if (!isTauri()) return Promise.resolve({ root: 'browser', bundled: 'browser' });
  return commands.dataFolders();
};

// The URL of a database file (an icon) for <img src>.
export function assetUrl(folders: DataFolders, source: DatabaseSource, rel: string): string {
  if (!isTauri()) {
    if (rel.startsWith('img/perk-images')) return `${DDRAGON}/cdn/${rel}`;
    const ver = browserCdnVersion || localStorage.getItem(DB_VER_KEY) || '15.1.1';
    return `${DDRAGON}/cdn/${ver}/${rel}`;
  }
  const base = source === 'user' ? `${folders.root}\\${USER_DATA_DIR}` : folders.bundled;
  return convertFileSrc(`${base}\\${rel.replace(/\//g, '\\')}`);
}

async function getJson(url: string): Promise<RawJson> {
  const res = isTauri() ? await tauriFetch(url) : await window.fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

// Builds a new database next to the current one; `commitDatabase` swaps it in.
export function builderIo(): BuilderIo {
  if (!isTauri()) {
    return {
      getJson,
      async writeText(rel, text) {
        if (rel === 'meta.json') recordMetaVersion(text);
        await idbPut(`${BUILD_DIR}/${rel}`, text);
      },
      async download(files, onTick) {
        onTick(files.length, files.length);
        return [];
      },
    };
  }
  return {
    getJson,
    writeText: (rel, text) => commands.dataWriteText(`${BUILD_DIR}/${rel}`, text),
    async download(files, onTick) {
      const off = await nativeEvents.downloadTick((t) => onTick(t.done, t.total));
      try { return await commands.downloadFiles(BUILD_DIR, files); } finally { off(); }
    },
  };
}

export const startDatabaseBuild = async () => {
  if (!isTauri()) {
    await idbDeletePrefix(`${BUILD_DIR}/`);
    return;
  }
  return commands.dataRemoveDir(BUILD_DIR);
};

export const commitDatabase = async () => {
  if (!isTauri()) {
    await idbDeletePrefix(`${USER_DATA_DIR}/`);
    const tmpKeys = await idbKeys(`${BUILD_DIR}/`);
    for (const k of tmpKeys) {
      const val = await idbGet(k);
      if (val !== null) await idbPut(USER_DATA_DIR + k.slice(BUILD_DIR.length), val);
    }
    await idbDeletePrefix(`${BUILD_DIR}/`);
    return;
  }
  return commands.dataReplaceDir(BUILD_DIR, USER_DATA_DIR);
};

export const META_BUILDS_FILE = 'meta-builds.json';
export const META_BUILDS_URL = 'https://github.com/xivitoo/howtolol/releases/download/meta-latest/meta-builds.json';

export async function fetchText(url: string): Promise<string> {
  const res = isTauri()
    ? await tauriFetch(url, { cache: 'no-store' })
    : await window.fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

export async function readUserMetaBuilds(): Promise<string | null> {
  if (!isTauri()) return idbGet(`${USER_DATA_DIR}/${META_BUILDS_FILE}`).catch(() => null);
  return commands.dataReadText(`${USER_DATA_DIR}/${META_BUILDS_FILE}`).catch(() => null);
}

export async function readBundledMetaBuilds(): Promise<string | null> {
  if (!isTauri()) return null;
  return commands.bundledReadText(META_BUILDS_FILE).catch(() => null);
}

export async function writeUserMetaBuilds(text: string): Promise<void> {
  if (!isTauri()) {
    await idbPut(`${USER_DATA_DIR}/${META_BUILDS_FILE}`, text);
    return;
  }
  await commands.dataWriteText(`${USER_DATA_DIR}/${META_BUILDS_FILE}`, text);
}

export { getJson as fetchJson };
