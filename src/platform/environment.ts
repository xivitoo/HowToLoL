// Where the app runs: inside Tauri or in a plain browser (vite dev server / web preview, where
// the native side is missing), plus the development switches read by Rust.
import { isTauri } from '@tauri-apps/api/core';
import { commands, type DevOptions } from './commands.ts';

export const insideTauri = () => isTauri();

// A release build without the debug switches; development builds report `import.meta.env.DEV`.
export const isPackaged = () => !import.meta.env.DEV;

export async function devOptions(): Promise<DevOptions> {
  if (!insideTauri()) return { live: false, roster: null, portable: false };
  try { return await commands.devOptions(); } catch { return { live: false, roster: null, portable: false }; }
}

export async function liveGameData() {
  if (!insideTauri()) return null;
  return commands.liveGameData();
}
