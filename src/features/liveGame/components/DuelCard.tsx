// Me against the lane opponent: gold in items, CS, level and kills side by side; opens the
// opponent in the Enemies tab and lets the player switch lane opponent quickly (anti lane-swap).
import type { LivePlayer, PlayingGame } from '../../../core/live/types.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { RankPair } from '../../../shared/ui/RankBadge.tsx';
import { ChampIcon, useGameData } from '../../database/index.ts';
import { playerKey } from '../gameModel.ts';
import { DuelRow } from './DuelRow.tsx';

interface Props {
  game: PlayingGame;
  opp: LivePlayer | null;
  oppOverride: string | null;
  onOpen: () => void;
  onSetOpponent: (key: string | null) => void;
}

export function DuelCard({ game, opp, oppOverride, onOpen, onSetOpponent }: Props) {
  const t = useT();
  const data = useGameData();
  if (!opp) return null;
  const me = game.me;
  const oppKey = playerKey(opp);
  return (
    <div className="card duel">
      <div className="duel-top">
        <div className="card-kicker">{t('live.laneDuel')}</div>
        {oppOverride ? (
          <button type="button" className="btn small ghost" onClick={() => onSetOpponent(null)}>{t('live.resetOpponent')}</button>
        ) : null}
      </div>
      <button type="button" className="duel-main" onClick={onOpen}>
        <div className="duel-head">
          <ChampIcon id={me.championId} size="sm" /><span className="vs">vs</span><ChampIcon id={opp.championId} size="sm" />
          <strong className="opp-name">{data.champ(opp.championId) ? data.champName(opp.championId) : ''}</strong>
          <RankPair ranks={opp.ranks} fallback={opp.rank} compact />
        </div>
        <DuelRow label={t('live.itemGoldShort')} a={me.itemGold} b={opp.itemGold} />
        <DuelRow label="CS" a={me.scores.creepScore || 0} b={opp.scores.creepScore || 0} />
        <DuelRow label={t('live.level')} a={me.level} b={opp.level} />
        <DuelRow label={t('live.kills')} a={me.scores.kills || 0} b={opp.scores.kills || 0} />
      </button>
      {game.enemies.length > 1 ? (
        <div className="duel-swap">
          <span className="muted small">{t('live.changeOpponent')}:</span>
          <div className="duel-swap-list">
            {game.enemies.map((e) => {
              const k = playerKey(e);
              const active = k === oppKey;
              return (
                <button
                  key={k}
                  type="button"
                  className={`duel-swap-btn ${active ? 'active' : ''}`}
                  title={data.champ(e.championId) ? data.champName(e.championId) : e.championId || undefined}
                  onClick={() => onSetOpponent(active ? null : k)}
                >
                  <ChampIcon id={e.championId} size="xs" />
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
