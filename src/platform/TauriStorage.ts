// The core Storage over the Rust file commands (paths relative to the app data folder).
// Uses localStorage when running in a browser preview outside Tauri.
import { isTauri } from '@tauri-apps/api/core';
import type { Storage } from '../core/shared/storage.ts';
import { commands } from './commands.ts';

const LS_PREFIX = 'howtolol:fs:';
const LS_MTIME_PREFIX = 'howtolol:mtime:';
const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\/+/, '');

export class TauriStorage implements Storage {
  async read(path: string): Promise<string | null> {
    if (isTauri()) return commands.dataReadText(path);
    return localStorage.getItem(LS_PREFIX + norm(path));
  }

  async write(path: string, text: string): Promise<void> {
    if (isTauri()) return commands.dataWriteText(path, text);
    const key = norm(path);
    localStorage.setItem(LS_PREFIX + key, text);
    localStorage.setItem(LS_MTIME_PREFIX + key, String(Date.now()));
  }

  async exists(path: string): Promise<boolean> {
    if (isTauri()) return commands.dataExists(path);
    return localStorage.getItem(LS_PREFIX + norm(path)) !== null;
  }

  async rename(from: string, to: string): Promise<void> {
    if (isTauri()) return commands.dataRename(from, to);
    const src = norm(from);
    const dst = norm(to);
    const val = localStorage.getItem(LS_PREFIX + src);
    if (val !== null) {
      localStorage.setItem(LS_PREFIX + dst, val);
      localStorage.setItem(LS_MTIME_PREFIX + dst, String(Date.now()));
      localStorage.removeItem(LS_PREFIX + src);
      localStorage.removeItem(LS_MTIME_PREFIX + src);
    }
  }

  async list(dir: string): Promise<string[]> {
    if (isTauri()) return commands.dataList(dir);
    const base = norm(dir).replace(/\/+$/, '');
    const prefix = LS_PREFIX + (base ? `${base}/` : '');
    const out = new Set<string>();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const rest = k.slice(prefix.length);
      const first = rest.split('/')[0];
      if (first) out.add(first);
    }
    return [...out];
  }

  async modified(path: string): Promise<number | null> {
    if (isTauri()) return commands.dataModified(path);
    const key = norm(path);
    if (localStorage.getItem(LS_PREFIX + key) === null) return null;
    const raw = localStorage.getItem(LS_MTIME_PREFIX + key);
    return raw ? Number(raw) : Date.now();
  }
}
