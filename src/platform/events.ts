// Tauri events: from Rust to the windows, and between the main window and the widget.
// Falls back to an in-memory event bus when running in a browser preview.
import { isTauri } from '@tauri-apps/api/core';
import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { LcuEvent, LcuStatus } from '../core/lcu/types.ts';

export type Unlisten = UnlistenFn;

const browserListeners = new Map<string, Set<(payload: unknown) => void>>();

const on = <T>(name: string, fn: (payload: T) => void): Promise<Unlisten> => {
  if (!isTauri()) {
    let set = browserListeners.get(name);
    if (!set) {
      set = new Set();
      browserListeners.set(name, set);
    }
    const cb = fn as (payload: unknown) => void;
    set.add(cb);
    return Promise.resolve(() => { set?.delete(cb); });
  }
  return listen<T>(name, (e) => fn(e.payload));
};

export const nativeEvents = {
  lcuStatus: (fn: (s: LcuStatus) => void) => on<LcuStatus>('lcu://status', fn),
  lcuEvent: (fn: (e: LcuEvent) => void) => on<LcuEvent>('lcu://event', fn),
  downloadTick: (fn: (t: { done: number; total: number }) => void) => on('db://download', fn),
  overlayMoved: (fn: (p: { x: number; y: number }) => void) => on('overlay://moved', fn),
  overlayCursor: (fn: (c: { inside: boolean; x: number; y: number }) => void) => on('overlay://cursor', fn),
  overlayClick: (fn: (c: { x: number; y: number }) => void) => on('overlay://click', fn),
  overlayMoveButton: (fn: () => void) => on('overlay://move-button', fn),
};

// Messages between the two webviews; `window` is the label of the receiving window.
export const windowMessages = {
  send: <T>(target: 'main' | 'overlay', name: string, payload: T): Promise<void> => {
    if (!isTauri()) {
      browserListeners.get(name)?.forEach((cb) => cb(payload));
      return Promise.resolve();
    }
    return emitTo(target, name, payload);
  },
  listen: <T>(name: string, fn: (payload: T) => void) => on<T>(name, fn),
};
