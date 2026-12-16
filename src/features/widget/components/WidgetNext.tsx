// The widget's primary slot: starting items before the first purchase, or the next item
// with remaining gold, affordable sub-component alert, and main reason.
import type { PlayingGame } from '../../../core/live/types.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { ItemIcon, useGameData } from '../../database/index.ts';
import { needsStarters, startersCost, type GameBuild } from '../../liveGame/index.ts';

export type PurchaseTier = 'none' | 'part' | 'full';

export interface PurchaseAlert {
  key: string;
  tier: PurchaseTier;
}

export function WidgetNext({ game, model }: { game: PlayingGame; model: GameBuild }) {
  const t = useT();
  const data = useGameData();
  const { build } = model;
  if (needsStarters(data, game)) {
    const cost = startersCost(data, build);
    return (
      <div className={`w-next ${cost <= game.me.gold ? 'afford' : ''}`}>
        <div className="w-starters">
          {build.starters.map((s) => <ItemIcon key={s.id} id={s.id} count={s.count} nameOnly />)}
        </div>
        <div className="w-next-info">
          <div className="w-next-head">
            <span className="w-next-name">{t('live.starters')}</span>
            <span className={`chip ${cost <= game.me.gold ? 'plus' : ''}`}>{t('common.gold', { n: cost })}</span>
          </div>
        </div>
      </div>
    );
  }
  const next = build.next;
  const it = next ? data.item(next.id) : null;
  if (!next || !it) return <div className="w-muted">{t('live.buildDone')}</div>;
  const missing = next.cost - game.me.gold;
  const buy = next.buy && next.buy.id !== next.id ? data.item(next.buy.id) : null;
  const why = next.reasons && next.reasons[0];
  return (
    <div className={`w-next ${missing <= 0 ? 'afford' : ''}`}>
      <ItemIcon id={it.id} nameOnly />
      <div className="w-next-info">
        <div className="w-next-head">
          <span className="w-next-name">{it.name}</span>
          <span className={`chip ${missing <= 0 ? 'plus' : ''}`}>
            {missing <= 0 ? t('overlay.canAfford') : t('live.missingGold', { n: missing })}
          </span>
        </div>
        {buy && next.buy ? (
          <div className="w-buy-inline">
            <ItemIcon id={buy.id} nameOnly />
            <span>{buy.name}</span>
            <span className="gold-text">{String(next.buy.cost)}</span>
            <span className="chip plus">{t('overlay.partReady')}</span>
          </div>
        ) : (
          <div className="w-next-sub">
            <span className="gold-text">{t('live.remaining', { n: next.cost })}</span>
            {why ? <span className="w-why">· {t(why.key, why.params)}</span> : null}
          </div>
        )}
      </div>
    </div>
  );
}

export function purchaseAlert(data: ReturnType<typeof useGameData>, game: PlayingGame, model: GameBuild): PurchaseAlert {
  if (needsStarters(data, game)) {
    return startersCost(data, model.build) <= game.me.gold ? { key: 'starters', tier: 'full' } : { key: '', tier: 'none' };
  }
  const next = model.build.next;
  if (!next || !data.item(next.id)) return { key: '', tier: 'none' };
  if (next.cost - game.me.gold <= 0) return { key: `full:${next.id}`, tier: 'full' };
  if (next.buy && next.buy.id !== next.id) return { key: `part:${next.id}:${next.buy.id}`, tier: 'part' };
  return { key: '', tier: 'none' };
}