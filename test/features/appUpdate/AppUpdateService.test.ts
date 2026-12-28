import { describe, expect, it, vi } from 'vitest';
import { AppUpdateService } from '../../../src/features/appUpdate/AppUpdateService.ts';
import type { UpdaterAdapter } from '../../../src/platform/index.ts';

function fakeUpdater(): UpdaterAdapter {
  return {
    appVersion: vi.fn(async () => '1.4.2'),
    check: vi.fn(async () => ({ version: '1.5.0' })),
    download: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
  } as unknown as UpdaterAdapter;
}

describe('AppUpdateService portable mode', () => {
  it('starts in portable state and never checks for updates', async () => {
    const updater = fakeUpdater();
    const svc = new AppUpdateService(updater, true, true);
    expect(svc.store.get().state).toBe('portable');
    svc.start();
    await svc.check();
    expect(svc.store.get().state).toBe('portable');
    expect(updater.check).not.toHaveBeenCalled();
  });

  it('still checks for updates in regular packaged installs', async () => {
    const updater = fakeUpdater();
    const svc = new AppUpdateService(updater, true, false);
    expect(svc.store.get().state).toBe('idle');
    await svc.check();
    expect(svc.store.get().state).toBe('available');
    expect(updater.check).toHaveBeenCalledTimes(1);
  });
});
