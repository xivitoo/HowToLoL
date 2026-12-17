// The account's champion pool per role (it raises those champions in the counter-picks)
// and preferred pick/ban champions per role for automatic preselection in Draft.
import { ROLES, type Role } from '../../../core/data/types.ts';
import { useService, useStore } from '../../../shared/hooks/services.tsx';
import { useT } from '../../../shared/i18n/useT.ts';
import { RoleIcon } from '../../../shared/ui/icons.tsx';
import { AccountService } from '../../account/index.ts';
import { ChampIcon, useChampionPicker, useGameData } from '../../database/index.ts';
import { useSaveSettings } from '../hooks/useSaveSettings.ts';
import { SettingsService } from '../SettingsService.ts';

export function PoolSection() {
  const t = useT();
  const data = useGameData();
  const { settings } = useStore(useService(SettingsService).store);
  const { profile } = useStore(useService(AccountService).store);
  const save = useSaveSettings();
  const pick = useChampionPicker();
  const pool = settings.pool;
  const preferredPicks = settings.preferredPicks || {};
  const preferredBans = settings.preferredBans || {};

  const choosePick = async (r: Role) => {
    const id = await pick({ role: r, allowClear: true });
    if (id !== null) save({ preferredPicks: { ...preferredPicks, [r]: id || null } });
  };

  const chooseBan = async (r: Role) => {
    const id = await pick({ role: null, allowClear: true });
    if (id !== null) save({ preferredBans: { ...preferredBans, [r]: id || null } });
  };

  return (
    <section className="panel">
      <h2>{t('settings.pool')}</h2>
      <p className="muted small">{t('settings.poolHint')}</p>
      <p className="muted small">{profile && profile.gameName ? t('settings.profileNote', { name: `${profile.gameName}#${profile.tagLine}` }) : t('settings.noProfileNote')}</p>
      <div className="pool">
        {ROLES.map((r) => {
          const ids = pool[r] || [];
          const add = async () => {
            const id = await pick({ role: r, exclude: ids, allowClear: false });
            if (id) save({ pool: { ...pool, [r]: [...ids, id] } });
          };
          return (
            <div className="pool-row" key={r}>
              <div className="role-badge"><RoleIcon role={r} />{t(`role.${r}`)}</div>
              <div className="pool-champs">
                {ids.map((id) => <ChampIcon key={id} id={id} size="sm" onClick={() => save({ pool: { ...pool, [r]: ids.filter((x) => x !== id) } })} />)}
                <button className="btn small ghost" onClick={() => { void add(); }}>{`+ ${t('settings.add')}`}</button>
              </div>
            </div>
          );
        })}
      </div>

      <h3 className="sub">{t('settings.preselectTitle')}</h3>
      <p className="muted small">{t('settings.preselectHint')}</p>
      <div className="pool">
        {ROLES.map((r) => {
          const pickId = preferredPicks[r] || null;
          const banId = preferredBans[r] || null;
          return (
            <div className="pool-row" key={r}>
              <div className="role-badge"><RoleIcon role={r} />{t(`role.${r}`)}</div>
              <div className="pool-champs">
                {pickId ? (
                  <button className="chip filter" title={t('settings.pickSlotHint')} onClick={() => { void choosePick(r); }}>
                    <ChampIcon id={pickId} size="sm" />
                    <span>{`${t('settings.pickLabel')}: ${data.champName(pickId)}`}</span>
                  </button>
                ) : (
                  <button className="btn small ghost" onClick={() => { void choosePick(r); }}>{`+ ${t('settings.pickLabel')}`}</button>
                )}
                {banId ? (
                  <button className="chip filter" title={t('settings.banSlotHint')} onClick={() => { void chooseBan(r); }}>
                    <ChampIcon id={banId} size="sm" />
                    <span>{`${t('settings.banLabel')}: ${data.champName(banId)}`}</span>
                  </button>
                ) : (
                  <button className="btn small ghost" onClick={() => { void chooseBan(r); }}>{`+ ${t('settings.banLabel')}`}</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
