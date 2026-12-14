// The current window for the shared title bar (src/shared/ui/titlebar): its buttons, and the sizes
// that tell whether it is maximized and whether Windows draws its border.
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

export const windowFrame = {
  minimize: () => (isTauri() ? getCurrentWindow().minimize() : Promise.resolve()),
  toggleMaximize: () => (isTauri() ? getCurrentWindow().toggleMaximize() : Promise.resolve()),
  close: () => (isTauri() ? getCurrentWindow().close() : Promise.resolve()),
  async measure() {
    if (!isTauri()) {
      return { maximized: false, outerWidth: window.outerWidth, innerWidth: window.innerWidth };
    }
    const win = getCurrentWindow();
    const [maximized, outer, inner] = await Promise.all([win.isMaximized(), win.outerSize(), win.innerSize()]);
    return { maximized, outerWidth: outer.width, innerWidth: inner.width };
  },
  onResized: (handler: () => void) => {
    if (!isTauri()) {
      window.addEventListener('resize', handler);
      return Promise.resolve(() => window.removeEventListener('resize', handler));
    }
    return getCurrentWindow().onResized(() => handler());
  },
};
