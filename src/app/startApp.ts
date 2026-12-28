// Start-up of the main window: settings, language and database first, then the last played
// account, the League client, the widget and the update check; settings changes are wired to
// their side effects here.
import { devOptions, mainWindow, UpdaterAdapter } from '../platform/index.ts';
import type { ServiceRegistry } from '../shared/hooks/services.tsx';
import { I18nService } from '../shared/i18n/I18nService.ts';
import { Navigator } from '../shared/lib/Navigator.ts';
import { ToastController } from '../shared/ui/overlays/ToastController.ts';
import { AccountService } from '../features/account/index.ts';
import { AppUpdateService } from '../features/appUpdate/index.ts';
import { BuildService, ExportService } from '../features/builds/index.ts';
import { ChampSelectService } from '../features/champSelect/index.ts';
import { setupAutoDraft } from '../features/champSelect/autoDraft.ts';
import { setupAutoLoadout } from '../features/champSelect/autoLoadout.ts';
import { ClientService } from '../features/client/index.ts';
import { DatabaseService } from '../features/database/index.ts';
import { LiveGameService } from '../features/liveGame/index.ts';
import { SettingsService } from '../features/settings/index.ts';
import { OverlayService } from '../features/widget/index.ts';
import { createServices } from './services.ts';

export interface StartedApp { registry: ServiceRegistry; version: string }

const BACKGROUND_SYNC_DELAY_MS = 3000;

export async function startApp(): Promise<StartedApp> {
  const dev = await devOptions();
  const r = createServices(dev);
  const settings = r.get(SettingsService);
  const i18n = r.get(I18nService);
  const navigator = r.get(Navigator);
  const database = r.get(DatabaseService);
  const client = r.get(ClientService);
  const account = r.get(AccountService);
  const overlay = r.get(OverlayService);
  const exporter = r.get(ExportService);
  const builds = r.get(BuildService);
  const champSelect = r.get(ChampSelectService);
  const toast = r.get(ToastController);

  await settings.load();
  const { language, theme, leagueDir, alwaysOnTop } = settings.value;
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
  i18n.setLanguage(language);
  try {
    await Promise.all([
      database.load(language),
      account.restoreLastPlayed().catch(() => undefined),
    ]);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Database failed to load (${language}): ${detail}`);
  }

  const bgTimer = setTimeout(() => {
    void database.refreshMetaBuilds().then((updated) => {
      if (updated) overlay.refresh();
    });
    void database.autoUpdate().then((updated) => {
      if (updated) overlay.refresh();
    });
  }, BACKGROUND_SYNC_DELAY_MS);
  if (typeof bgTimer === 'object' && 'unref' in bgTimer && typeof bgTimer.unref === 'function') {
    bgTimer.unref();
  }

  // Automatically syncs the adapted Item Set into the LoL client shop at match start, on lane-swap, or when build adapts.
  let syncedItemSetKey = '';
  overlay.onGameBuild((game, model) => {
    const data = database.data;
    if (!client.connected || !data || !game.me.championId) return;
    const key = `${game.me.championId}:${model.opp?.championId || ''}:${model.fullIds.join(',')}`;
    if (key === syncedItemSetKey) return;
    syncedItemSetKey = key;
    const champ = data.champName(game.me.championId);
    const enemy = model.opp ? data.champName(model.opp.championId) : '';
    const title = i18n.t(enemy ? 'build.setTitle' : 'build.setTitleBlind', { champ, enemy });
    const blockNames = {
      start: i18n.t('build.start'),
      boots: i18n.t('build.boots'),
      core: i18n.t('build.core'),
      situational: i18n.t('build.situational'),
      full: i18n.t('build.full'),
    };
    void exporter.itemSet(model.build, title, blockNames).catch(() => { syncedItemSetKey = ''; });
  });

  setupAutoDraft({ client, database, settings, manual: champSelect, i18n, toast });
  setupAutoLoadout({ client, builds, exports: exporter, database, settings, manual: champSelect, i18n, toast });

  navigator.store.subscribe(() => {
    if (navigator.current.name !== 'settings' && overlay.store.get().preview) overlay.setPreview(false);
  });
  client.onPhase((phase) => {
    if (phase === 'None' || phase === 'Lobby') syncedItemSetKey = '';
    if (!client.connected && overlay.store.get().preview) overlay.setPreview(false);
  });
  client.onConnected(() => { void account.loadAccount(); });
  settings.onChange((patch, next) => {
    if ('alwaysOnTop' in patch) void mainWindow.setAlwaysOnTop(!!next.alwaysOnTop);
    if ('leagueDir' in patch) client.start(next.leagueDir);
    if ('theme' in patch) {
      document.documentElement.dataset.theme = next.theme === 'light' ? 'light' : 'dark';
      overlay.refresh();
    }
    if ('language' in patch) {
      i18n.setLanguage(next.language);
      void database.load(next.language).then(() => overlay.refresh());
    }
  });

  champSelect.init();
  try {
    await overlay.init();
  } catch (err) {
    console.warn('[overlay] init failed:', err);
  }
  r.get(AppUpdateService).start();
  client.start(leagueDir);
  if (dev.live) r.get(LiveGameService).start();
  if (alwaysOnTop) {
    try { await mainWindow.setAlwaysOnTop(true); } catch { /* ignore */ }
  }
  let version = '0.0.0';
  try {
    version = await new UpdaterAdapter().appVersion();
  } catch { /* ignore */ }
  return { registry: r, version };
}
