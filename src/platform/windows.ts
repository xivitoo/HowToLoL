// Window actions: the frameless main window (its title bar adapter is windowFrame.ts), and the
// widget window (drawn by Rust: shown without focus, click-through outside move mode, dragged by Rust in it).
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { commands } from './commands.ts';

export const mainWindow = {
  show: () => (isTauri() ? getCurrentWindow().show() : Promise.resolve()),
  setAlwaysOnTop: (on: boolean) => (isTauri() ? getCurrentWindow().setAlwaysOnTop(on) : Promise.resolve()),
};

export const widgetWindow = {
  apply: (visible: boolean, interactive: boolean) => (isTauri() ? commands.overlayApply(visible, interactive) : Promise.resolve()),
  place: (x: number, y: number) => (isTauri() ? commands.overlayPlace(x, y) : Promise.resolve()),
  resize: (height: number, dragHeight: number, button: [number, number, number, number]) =>
    isTauri() ? commands.overlayResize(height, dragHeight, button) : Promise.resolve(),
  scale: (scale: number) => (isTauri() ? commands.overlayScale(scale) : Promise.resolve()),
  reload: () => (isTauri() ? commands.overlayReload() : Promise.resolve()),
};

// Only https links leave the app, in the default browser.
export function openExternal(url: string) {
  if (!/^https:\/\//.test(url)) return;
  if (isTauri()) {
    void openUrl(url);
    return;
  }
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.click();
}
