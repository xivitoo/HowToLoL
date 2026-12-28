// Every enemy: a picker row and the chosen one in detail (the lane opponent by default).
import type { RuneGuide } from '../../../core/engine/runes.ts';
import type { PlayingGame } from '../../../core/live/types.ts';
import { fmtGold } from '../../../shared/lib/format.ts';
import { RoleIcon } from '../../../shared/ui/icons.tsx';
import { RankBadge } from '../../../shared/ui/RankBadge.tsx';
import { ChampIcon, useGameData } from '../../database/index.ts';
import { playerKey, type GameBuild } from '../gameModel.ts';
import { EnemyDetail } from './EnemyDetail.tsx';

interface Props {
  game: PlayingGame;
  data: GameBuild & { guide: RuneGuide };
  focus: string | null;
  oppOverride: string | null;
  onFocus: (name: string) => void;
  onSetOpponent: (key: string | null) => void;
}

export function EnemiesTab({ game, data: model, focus: focusName, oppOverride, onFocus, onSetOpponent }: Props) {
  const data = useGameData();
  const focus = game.enemies.find((e) => e.name === focusName) || model.opp || game.enemies[0];
  const focusKey = focus ? playerKey(focus) : '';
  return (
    <div className="tab-body">
      <div className="enemy-picker">
        {game.enemies.map((e) => {
          const isOpp = !!model.opp && playerKey(e) === playerKey(model.opp);
          const primaryRank = e.ranks?.solo || e.rank || e.ranks?.flex || null;
          return (
            <button key={playerKey(e)} className={`enemy-pick ${e === focus ? 'active' : ''} ${isOpp ? 'opp' : ''} ${e.dead ? 'dead' : ''}`} onClick={() => onFocus(e.name)}>
              <ChampIcon id={e.championId} size="sm" />
              <span>{e.position ? <RoleIcon role={e.position} /> : null}{data.champ(e.championId) ? data.champName(e.championId) : ''}</span>
              {primaryRank ? <span className="enemy-pick-rank"><RankBadge rank={primaryRank} compact /></span> : null}
              <span className="muted small">{fmtGold(e.itemGold)}</span>
            </button>
          );
        })}
      </div>
      {focus ? (
        <EnemyDetail
          player={focus}
          game={game}
          opp={model.opp}
          isOverride={!!oppOverride && focusKey === oppOverride}
          keystone={model.guide.enemies.find((e) => e.championId === focus.championId)}
          onSetOpponent={onSetOpponent}
        />
      ) : null}
    </div>
  );
}
