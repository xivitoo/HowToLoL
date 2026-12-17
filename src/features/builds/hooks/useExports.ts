// Export actions with their feedback: a toast on success or failure, and direct overwrite of
// the active rune page so the player never hits the rune page limit.
import type { Build } from '../../../core/engine/types.ts';
import { errorMessage } from '../../../platform/index.ts';
import { useService } from '../../../shared/hooks/services.tsx';
import { useT } from '../../../shared/i18n/useT.ts';
import { ToastController } from '../../../shared/ui/overlays/ToastController.ts';
import { useGameData } from '../../database/index.ts';
import { ExportService } from '../ExportService.ts';

export function useExports() {
  const t = useT();
  const data = useGameData();
  const exports = useService(ExportService);
  const toast = useService(ToastController);
  const fail = (key: string, e: unknown) => toast.show(t(key, { error: errorMessage(e) }), { error: true });

  return {
    async itemSet(build: Build) {
      const c = data.champ(build.championId);
      const e = data.champ(build.enemyId);
      if (!c) return;
      const title = e ? t('build.setTitle', { champ: data.champName(c.id), enemy: data.champName(e.id) }) : t('build.setTitleBlind', { champ: data.champName(c.id) });
      const blockNames = { start: t('build.start'), boots: t('build.boots'), core: t('build.core'), situational: t('build.situational'), full: t('build.full') };
      try {
        await exports.itemSet(build, title, blockNames);
        toast.show(t('build.exported'));
      } catch (err) { fail('build.exportFailed', err); }
    },

    async runes(build: Build) {
      if (!build.runes) return;
      const name = data.champName(build.championId);
      try {
        const res = await exports.runePage(build.runes, name, true, true);
        if (res.status === 'noSlot') {
          toast.show(t('loadout.autoRunesNoSlot'), { error: true });
          return;
        }
        toast.show(t('loadout.runesExported'));
      } catch (err) { fail('loadout.exportFailed', err); }
    },

    async spells(build: Build) {
      try {
        await exports.spells(build.spells.ids);
        toast.show(t('loadout.spellsExported'));
      } catch (err) { fail('loadout.exportFailed', err); }
    },
  };
}
