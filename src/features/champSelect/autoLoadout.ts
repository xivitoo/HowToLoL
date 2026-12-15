// Automatically injects recommended runes and summoner spells into the League client
// once the player locks in a champion during champion select (when enabled in settings).
import type { I18nService } from '../../shared/i18n/I18nService.ts';
import type { ToastController } from '../../shared/ui/overlays/ToastController.ts';
import type { BuildService } from '../builds/index.ts';
import type { ExportService } from '../builds/ExportService.ts';
import type { ClientService } from '../client/index.ts';
import type { DatabaseService } from '../database/index.ts';
import type { SettingsService } from '../settings/index.ts';
import type { ChampSelectService } from './ChampSelectService.ts';
import { liveModel, opponentOf } from './draftModel.ts';

export interface AutoLoadoutDeps {
  client: ClientService;
  builds: BuildService;
  exports: ExportService;
  database: DatabaseService;
  settings: SettingsService;
  manual: ChampSelectService;
  i18n: I18nService;
  toast: ToastController;
}

export function setupAutoLoadout({
  client,
  builds,
  exports,
  database,
  settings,
  manual,
  i18n,
  toast,
}: AutoLoadoutDeps) {
  let lastRunesKey = '';
  let lastSpellsKey = '';
  let inFlightKey = '';

  const evaluate = async () => {
    const { lcu, phase, draft } = client.store.get();
    if (!lcu.connected || phase !== 'ChampSelect' || !draft) {
      lastRunesKey = '';
      lastSpellsKey = '';
      inFlightKey = '';
      return;
    }

    const { autoImportRunes, autoImportSpells } = settings.value;
    if (!autoImportRunes && !autoImportSpells) return;

    const data = database.data;
    if (!data) return;

    const me = draft.myTeam.find((m) => m.isMe);
    const myChamp = me && data.champ(me.championId) ? me.championId : null;
    const isLocked = !!me && !!myChamp && (me.locked || draft.phase === 'FINALIZATION');
    if (!isLocked || !myChamp) return;

    const manualState = manual.store.get();
    const model = liveModel(draft, manualState);
    const opponent = opponentOf(data, model, manualState.opponent);
    const targetKey = `${draft.gameId}:${myChamp}:${model.myRole}:${opponent ?? ''}`;

    const needRunes = autoImportRunes && lastRunesKey !== targetKey;
    const needSpells = autoImportSpells && lastSpellsKey !== targetKey;
    if (!needRunes && !needSpells) return;
    if (inFlightKey === targetKey) return;

    inFlightKey = targetKey;
    try {
      const enemyIds = model.enemies.map((e) => e.championId).filter((id): id is string => !!id);
      const build = await builds.build({
        championId: myChamp,
        enemyId: opponent,
        role: model.myRole,
        enemyIds,
      });

      const current = client.store.get();
      if (!current.lcu.connected || current.phase !== 'ChampSelect' || current.draft?.gameId !== draft.gameId) return;

      if (needRunes && build.runes) {
        lastRunesKey = targetKey;
        try {
          const res = await exports.runePage(build.runes, data.champName(myChamp), false, true);
          if (res.status === 'ok') {
            toast.show(i18n.t('loadout.autoRunesApplied', { champ: myChamp }));
          } else {
            toast.show(i18n.t('loadout.autoRunesNoSlot'), { error: true });
          }
        } catch {
          // Ignore transient LCU errors during phase transitions.
        }
      }

      if (needSpells && build.spells.ids.length === 2) {
        lastSpellsKey = targetKey;
        try {
          await exports.spells(build.spells.ids);
          toast.show(i18n.t('loadout.autoSpellsApplied', { champ: myChamp }));
        } catch {
          // Ignore transient LCU errors during phase transitions.
        }
      }
    } finally {
      if (inFlightKey === targetKey) inFlightKey = '';
    }
  };

  client.store.subscribe(() => { void evaluate(); });
  settings.store.subscribe(() => { void evaluate(); });
  manual.store.subscribe(() => { void evaluate(); });
}