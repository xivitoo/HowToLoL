// Full enemy team ranked overview inside the Live Match view (not shown in the widget).
import { ROLES } from '../../../core/data/types.ts';
import type { LivePlayer } from '../../../core/live/types.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { RoleIcon } from '../../../shared/ui/icons.tsx';
import { RankPair } from '../../../shared/ui/RankBadge.tsx';
import { ChampIcon, useGameData } from '../../database/index.ts';
import { playerKey } from '../gameModel.ts';

interface Props {
  enemies: LivePlayer[];
  opp: LivePlayer | null;
  onSelectEnemy: (name: string) => void;
}

export function EnemyRanksCard({ enemies, opp, onSelectEnemy }: Props) {
  const t = useT();
  const data = useGameData();
  if (!enemies.length) return null;
  const sorted = enemies.slice().sort((a, b) => ROLES.indexOf(a.position as never) - ROLES.indexOf(b.position as never));
  return (
    <section className="card enemy-ranks-card">
      <div className="enemy-ranks-head">
        <div className="card-kicker">{t('live.enemyRanks')}</div>
        <span className="muted small">{t('live.enemyRanksHint')}</span>
      </div>
      <div className="enemy-ranks-list">
        {sorted.map((e) => {
          const isOpp = !!opp && playerKey(opp) === playerKey(e);
          const hasRank = !!(e.ranks?.solo || e.ranks?.flex || e.rank);
          const champName = data.champ(e.championId) ? data.champName(e.championId) : (e.championId || '');
          return (
            <button
              key={playerKey(e)}
              type="button"
              className={`erank-row ${isOpp ? 'opp' : ''} ${e.dead ? 'dead' : ''}`}
              onClick={() => onSelectEnemy(e.name)}
            >
              <span className="role-badge">{e.position ? <RoleIcon role={e.position} /> : null}</span>
              <ChampIcon id={e.championId} size="sm" />
              <span className="erank-who">
                <strong>{champName}{isOpp ? ` · ${t('draft.laneOpponent')}` : ''}</strong>
                <span className="muted">{e.dead ? t('live.respawn', { n: e.respawn }) : (e.name || '')}</span>
              </span>
              <span className="erank-ranks">
                {hasRank ? <RankPair ranks={e.ranks} fallback={e.rank} compact /> : <span className="muted erank-empty">{t('live.noRank')}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
