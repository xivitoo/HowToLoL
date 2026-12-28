// Language, League folder and window behaviour.
import { normalizeLanguage } from '../../../core/data/locales.ts';
import type { SettingsData, ThemeMode } from '../../../core/settings/defaults.ts';
import { useService, useStore } from '../../../shared/hooks/services.tsx';
import { LANGUAGE_CODES } from '../../../shared/i18n/Translator.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { useSaveSettings } from '../hooks/useSaveSettings.ts';
import { SettingsService } from '../SettingsService.ts';
import { SettingRow } from './SettingRow.tsx';

const LANGUAGE_NAMES: Record<string, string> = { en: 'English', es: 'Español' };
type Flag =
  | 'alwaysOnTop'
  | 'autoOpenDraft'
  | 'autoOpenLive'
  | 'autoAcceptQueue'
  | 'autoPreselectPick'
  | 'autoPreselectBan'
  | 'autoImportRunes'
  | 'autoImportSpells'
  | 'flashOnD';

export function GeneralSection() {
  const t = useT();
  const { settings: s } = useStore(useService(SettingsService).store);
  const save = useSaveSettings();
  const toggle = (key: Flag) => <input type="checkbox" className="toggle" checked={!!s[key]} onChange={(e) => save({ [key]: e.target.checked } as Partial<SettingsData>)} />;
  return (
    <section className="panel">
      <h2>{t('settings.general')}</h2>
      <SettingRow label={t('settings.language')}>
        <select className="select" value={normalizeLanguage(s.language)} onChange={(e) => save({ language: e.target.value })}>
          {LANGUAGE_CODES.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l] || l}</option>)}
        </select>
      </SettingRow>
      <SettingRow label={t('settings.theme')}>
        <select className="select" value={s.theme === 'light' ? 'light' : 'dark'} onChange={(e) => save({ theme: e.target.value as ThemeMode })}>
          <option value="dark">{t('settings.themeDark')}</option>
          <option value="light">{t('settings.themeLight')}</option>
        </select>
      </SettingRow>
      <SettingRow label={t('settings.leagueDir')} hint={t('settings.leagueDirHint')}>
        <input className="input wide" defaultValue={s.leagueDir} placeholder="T:\Riot Games\League of Legends" onBlur={(e) => { if (e.target.value.trim() !== s.leagueDir) save({ leagueDir: e.target.value.trim() }); }} />
      </SettingRow>
      <SettingRow label={t('settings.alwaysOnTop')}>{toggle('alwaysOnTop')}</SettingRow>
      <SettingRow label={t('settings.autoOpenDraft')}>{toggle('autoOpenDraft')}</SettingRow>
      <SettingRow label={t('settings.autoOpenLive')}>{toggle('autoOpenLive')}</SettingRow>
      <SettingRow label={t('settings.autoAcceptQueue')} hint={t('settings.autoAcceptQueueHint')}>{toggle('autoAcceptQueue')}</SettingRow>
      <SettingRow label={t('settings.autoPreselectPick')} hint={t('settings.autoPreselectPickHint')}>{toggle('autoPreselectPick')}</SettingRow>
      <SettingRow label={t('settings.autoPreselectBan')} hint={t('settings.autoPreselectBanHint')}>{toggle('autoPreselectBan')}</SettingRow>
      <SettingRow label={t('settings.autoImportRunes')} hint={t('settings.autoImportRunesHint')}>{toggle('autoImportRunes')}</SettingRow>
      <SettingRow label={t('settings.autoImportSpells')} hint={t('settings.autoImportSpellsHint')}>{toggle('autoImportSpells')}</SettingRow>
      <SettingRow label={t('settings.flashOnD')} hint={t('settings.flashOnDHint')}>{toggle('flashOnD')}</SettingRow>
    </section>
  );
}
