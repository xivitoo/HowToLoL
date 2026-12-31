// Build view: recommended items for a champion against the lane opponent and enemy team, with
// an export to the in-game shop as an item set, ARAM support, fallback meta patch badge,
// and shareable PNG build card.
import { useState } from 'react';
import { BUILD_MODES, type BuildMode } from '../../../core/data/types.ts';
import { isMetaPatchFallback, toMajorMinorPatch } from '../../../core/engine/builds/itemScoring.ts';
import { useService, useStore } from '../../../shared/hooks/services.tsx';
import { useAsync } from '../../../shared/hooks/useAsync.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { shareBuildCard } from '../../../shared/lib/shareCard.ts';
import { RoleIcon } from '../../../shared/ui/icons.tsx';
import { ClientService } from '../../client/index.ts';
import { ChampIcon, useChampionPicker, useGameData } from '../../database/index.ts';
import { BuildService } from '../BuildService.ts';
import { BuildOrder } from '../components/BuildOrder.tsx';
import { BuildSections } from '../components/BuildSections.tsx';
import { ChampNoteBox } from '../components/ChampNoteBox.tsx';
import { FocusSelector } from '../components/FocusSelector.tsx';
import { LoadoutPanels } from '../components/LoadoutPanels.tsx';
import { TeamAlertsBar } from '../components/TeamAlertsBar.tsx';
import { useExports } from '../hooks/useExports.ts';

export function BuildView() {
  const t = useT();
  const data = useGameData();
  const service = useService(BuildService);
  const { target } = useStore(service.store);
  const connected = useStore(useService(ClientService).store).lcu.connected;
  const pick = useChampionPicker();
  const exports = useExports();
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [focusRev, setFocusRev] = useState(0);
  const me = data.champ(target.championId);
  const enemy = data.champ(target.enemyId);
  const role: BuildMode | null = target.role || (me ? me.positions[0] : null);
  const isAram = role === 'ARAM';
  const enemyIds = [...new Set([...(target.enemyIds || []), ...(enemy ? [enemy.id] : [])])];
  const savedFocus = me ? service.savedFocus(me.id) : 'balanced';
  const query = me ? { championId: me.id, enemyId: enemy ? enemy.id : null, enemyIds, role, focus: savedFocus } : null;
  const { value: build } = useAsync(() => (query ? service.build(query) : Promise.resolve(null)), [query, connected, focusRev]);
  const shown = build && query && build.championId === query.championId ? build : null;

  const currentPatch = toMajorMinorPatch(data.meta?.version);
  const metaFallbackPatch = isMetaPatchFallback(data.db) && shown?.metaPatch ? shown.metaPatch : null;
  const iconUrl = (rel: string | null | undefined) => (rel ? data.asset(rel) : '');

  const choose = async (key: 'championId' | 'enemyId') => {
    const id = await pick({ role: key === 'championId' && !isAram ? role : null, allowClear: key === 'enemyId' });
    if (id !== null) {
      const nextEnemyIds = !id
        ? []
        : (target.enemyIds && target.enemyIds.length > 1 && target.enemyIds.includes(id)
            ? target.enemyIds
            : [id]);
      service.setTarget({
        ...target,
        [key]: id || null,
        ...(key === 'enemyId' ? { enemyIds: nextEnemyIds } : {}),
      });
    }
  };

  const onShareCard = async () => {
    if (!me || !shown) return;
    try {
      const keystoneId = shown.runes?.selectedPerkIds[0] ?? null;
      const subStyleId = shown.runes?.subStyleId ?? null;
      const status = await shareBuildCard({
        championName: data.champName(me.id),
        championIcon: iconUrl(me.icon),
        enemyName: enemy ? data.champName(enemy.id) : null,
        enemyIcon: enemy ? iconUrl(enemy.icon) : null,
        modeLabel: t(`role.${shown.role}`),
        classLabel: t(`class.${shown.cls}`),
        patchLabel: currentPatch ? `v${currentPatch}` : '',
        metaFallbackLabel: metaFallbackPatch ? t('build.metaFallbackPatch', { patch: metaFallbackPatch }) : null,
        keystoneIcon: keystoneId ? iconUrl(data.rune(keystoneId)?.icon) : null,
        subTreeIcon: subStyleId ? iconUrl(data.rune(subStyleId)?.icon) : null,
        spellIcons: shown.spells.ids.map((id) => iconUrl(data.summoner(id)?.icon)),
        starters: shown.starters.map((s) => ({ url: iconUrl(data.item(s.id)?.icon), label: data.item(s.id)?.name || '' })),
        boots: shown.boots ? { url: iconUrl(data.item(shown.boots.id)?.icon), label: data.item(shown.boots.id)?.name || '' } : null,
        core: shown.core.map((c) => ({ url: iconUrl(data.item(c.id)?.icon), label: data.item(c.id)?.name || '' })),
        full: shown.order.filter((id) => !shown.boots || id !== shown.boots.id).map((id) => ({ url: iconUrl(data.item(id)?.icon), label: data.item(id)?.name || '' })),
        labels: {
          vs: t('build.vs'),
          starters: t('build.start'),
          boots: t('build.boots'),
          core: t('build.core'),
          full: t('build.full'),
        },
      });
      setShareNote(t(status === 'copied' ? 'build.cardCopied' : 'build.cardDownloaded'));
      setTimeout(() => setShareNote(null), 3500);
    } catch {
      setShareNote(t('build.cardFailed'));
      setTimeout(() => setShareNote(null), 3500);
    }
  };

  const picker = (id: string | null, key: 'championId' | 'enemyId', label: string) => (
    <button className="build-picker" onClick={() => { void choose(key); }}>
      <ChampIcon id={id} size="lg" />
      <div><div className="muted">{label}</div><h3>{data.champ(id) ? data.champName(id) : t('build.choose')}</h3></div>
    </button>
  );

  return (
    <>
      <div className="view-head">
        <h1>{t('build.title')}</h1>
        <div className="spacer" />
        <div className="tabs">
          {BUILD_MODES.map((r: BuildMode) => (
            <button key={r} className={`tab ${role === r ? 'active' : ''}`} title={t(`role.${r}`)} onClick={() => service.setTarget({ ...target, role: r })}>
              <RoleIcon role={r} />
            </button>
          ))}
        </div>
      </div>
      <div className="panel gold versus">
        {picker(target.championId, 'championId', t('build.champion'))}
        <div className="vs">{t('build.vs')}</div>
        {picker(target.enemyId, 'enemyId', isAram ? t('build.enemyAram') : t('build.enemy'))}
        {shown ? (
          <>
            <div className="spacer" />
            <div className="versus-side">
              <span className="chip teal">{t('build.class', { cls: t(`class.${shown.cls}`) })}</span>
              {metaFallbackPatch ? (
                <span className="chip" title={t('build.metaFallbackHint', { patch: metaFallbackPatch, current: currentPatch || '' })}>
                  {t('build.metaFallbackPatch', { patch: metaFallbackPatch })}
                </span>
              ) : null}
              <button className="btn" onClick={() => { void onShareCard(); }}>{t('build.shareCard')}</button>
              <button className="btn primary" disabled={!connected} title={connected ? undefined : t('build.needClient')} onClick={() => { void exports.itemSet(shown); }}>{t('build.export')}</button>
            </div>
          </>
        ) : null}
      </div>
      {shareNote ? <p className="muted small">{shareNote}</p> : null}
      {!me ? <p className="muted">{t('build.pickChampion')}</p> : null}
      {me && shown ? (
        <>
          <div className="build-controls-row">
            <FocusSelector
              value={shown.focus ?? savedFocus}
              suggested={shown.suggestedFocus}
              onChange={(next) => {
                service.setSavedFocus(me.id, next);
                setFocusRev((r) => r + 1);
              }}
            />
          </div>
          <TeamAlertsBar alerts={shown.teamAlerts} />
          {shown.threats.length ? (
            <div className="threats"><span className="muted">{t('build.threats')}</span>{shown.threats.map((x, i) => <span key={i} className="chip minus">{t(x.key, x.params)}</span>)}</div>
          ) : null}
          <div className="build-full panel gold">
            <h2>{t('build.order')}</h2>
            <p className="muted small">{t('build.orderHint')}</p>
            <BuildOrder ids={shown.order} names />
          </div>
          <div className="panel champ-note-panel">
            <ChampNoteBox championId={me.id} />
          </div>
          <LoadoutPanels build={shown} />
          <BuildSections build={shown} />
        </>
      ) : null}
    </>
  );
}
