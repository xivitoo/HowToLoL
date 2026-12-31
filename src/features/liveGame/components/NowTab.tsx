// What to do now: next item and buy order, skills, the player's figures, the lane duel,
// situational items and the skill table.
import { buildMatchupBrief } from '../../../core/engine/live/matchupBrief.ts';
import type { BuildFocus } from '../../../core/engine/types.ts';
import type { PlayingGame } from '../../../core/live/types.ts';
import { kdaRatio, kdaText } from '../../../shared/lib/format.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { BuildOrder, ChampNoteBox, FocusSelector, SkillsPanel, TeamAlertsBar } from '../../builds/index.ts';
import { ItemIcon, useGameData } from '../../database/index.ts';
import { StatTile } from '../../matchHistory/index.ts';
import { csPerMin, needsStarters, type GameBuild } from '../gameModel.ts';
import { DuelCard } from './DuelCard.tsx';
import { EnemyRanksCard } from './EnemyRanksCard.tsx';
import { NextItemCard } from './NextItemCard.tsx';
import { SkillCard } from './SkillCard.tsx';

interface Props {
  game: PlayingGame;
  data: GameBuild;
  oppOverride: string | null;
  pinnedItemId: number | null;
  onOpponent: () => void;
  onSelectEnemy: (name: string) => void;
  onSetOpponent: (key: string | null) => void;
  onSetFocus: (focus: BuildFocus) => void;
  onSetPinned: (id: number | null) => void;
}

export function NowTab({
  game,
  data: model,
  oppOverride,
  pinnedItemId,
  onOpponent,
  onSelectEnemy,
  onSetOpponent,
  onSetFocus,
  onSetPinned,
}: Props) {
  const t = useT();
  const data = useGameData();
  const { build, fullIds, opp, adapted, momentum } = model;
  const s = game.me.scores;
  const [k, d, a] = [s.kills || 0, s.deaths || 0, s.assists || 0];
  const brief = opp ? buildMatchupBrief(data.db, game.me.championId, opp.championId) : [];
  const laneDiff = momentum ? Math.round(momentum.laneDiff) : 0;
  const laneDiffLabel = laneDiff > 0 ? `+${laneDiff}g` : `${laneDiff}g`;
  const isPinnedNext = Boolean(pinnedItemId && build.next?.id === pinnedItemId);

  return (
    <div className="tab-body">
      <div className="live-focus-row">
        <FocusSelector
          value={build.focus ?? 'balanced'}
          suggested={build.suggestedFocus}
          onChange={onSetFocus}
          compact
        />
        {momentum && momentum.state !== 'even' ? (
          <span className={`chip ${momentum.state === 'ahead' ? 'plus' : 'minus'}`}>
            {t(momentum.state === 'ahead' ? 'live.momentumAhead' : 'live.momentumBehind')} ({laneDiffLabel})
          </span>
        ) : null}
      </div>
      <TeamAlertsBar alerts={build.teamAlerts} />
      <div className="now-grid">
        <div className="now-col">
          <NextItemCard
            build={build}
            gold={game.me.gold}
            starting={needsStarters(data, game)}
            pinned={isPinnedNext}
            onUnpin={isPinnedNext ? () => onSetPinned(null) : undefined}
          />
          <div className="card">
            <div className="duel-top">
              <div className="card-kicker">{t('live.recommended')}</div>
              {adapted ? <span className="chip plus">{t('live.adaptedToPurchases')}</span> : null}
            </div>
            <BuildOrder ids={fullIds} owned={model.owned} pinnedId={pinnedItemId} onPin={onSetPinned} />
            {build.threats.length ? <div className="chips live-threats">{build.threats.map((x, i) => <span key={i} className="chip minus">{t(x.key, x.params)}</span>)}</div> : null}
          </div>
          {brief.length ? (
            <div className="card matchup-brief">
              <div className="card-kicker">{t('live.matchupBrief')}</div>
              <ul className="matchup-brief-list">
                {brief.map((tip, i) => <li key={i}>{t(tip.key, tip.params)}</li>)}
              </ul>
            </div>
          ) : null}
        </div>
        <div className="now-col">
          <SkillCard build={build} game={game} />
          <div className="stat-tiles">
            <StatTile label="KDA" value={kdaText(k, d, a)} sub={kdaRatio(k, d, a)} />
            <StatTile label="CS" value={String(s.creepScore || 0)} sub={t('live.perMin', { n: csPerMin(s.creepScore, game) })} />
            <StatTile label={t('live.gold')} value={String(game.me.gold)} sub={t('live.inItems', { n: game.me.itemGold })} />
            <StatTile label={t('live.vision')} value={String(Math.round(s.wardScore || 0))} />
          </div>
          <DuelCard game={game} opp={opp} oppOverride={oppOverride} onOpen={onOpponent} onSetOpponent={onSetOpponent} />
          {game.me.championId ? (
            <div className="card">
              <ChampNoteBox championId={game.me.championId} />
            </div>
          ) : null}
        </div>
      </div>
      <EnemyRanksCard enemies={game.enemies} opp={opp} onSelectEnemy={onSelectEnemy} />
      {build.situational.length ? (
        <div className="card">
          <div className="card-kicker">{t('build.situational')}</div>
          <div className="chips">
            {build.situational.map((it) => {
              const pinned = pinnedItemId === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  className={`sit-item sit-item-btn ${pinned ? 'pinned' : ''}`}
                  title={t(pinned ? 'live.unpinItem' : 'live.pinItem')}
                  onClick={() => onSetPinned(pinned ? null : it.id)}
                >
                  <ItemIcon id={it.id} size="sm" />
                  <span>{data.item(it.id)?.name}</span>
                  {it.reasons.map((r) => <span key={r.key} className="chip">{t(r.key, r.params)}</span>)}
                  <span className={`chip ${pinned ? 'teal' : ''}`}>
                    {t(pinned ? 'live.pinnedItem' : 'live.pinItem')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <SkillsPanel build={build} level={game.me.level} />
    </div>
  );
}
