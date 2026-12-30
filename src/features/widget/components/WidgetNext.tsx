// The widget's primary slot: starting items before the first purchase, or the next item
// with remaining gold, affordable sub-component alert, and main reason.
import { useT } from '../../../shared/i18n/useT.ts';
import type { WidgetPayload } from '../types.ts';
import { WidgetItemBadge } from './WidgetDetails.tsx';

export function WidgetNext({ payload }: { payload: WidgetPayload }) {
  const t = useT();
  if (payload.needsStarters) {
    return (
      <div className={`w-next ${payload.startersCost <= payload.gold ? 'afford' : ''}`}>
        <div className="w-starters">
          {payload.starters.map((s) => <WidgetItemBadge key={s.id} item={s} />)}
        </div>
        <div className="w-next-info">
          <div className="w-next-head">
            <span className="w-next-name">{t('live.starters')}</span>
            <span className={`chip ${payload.startersCost <= payload.gold ? 'plus' : ''}`}>{t('common.gold', { n: payload.startersCost })}</span>
          </div>
        </div>
      </div>
    );
  }
  const next = payload.nextItem;
  if (!next) return <div className="w-muted">{t('live.buildDone')}</div>;
  const missing = payload.missingGold;
  const buy = payload.buyPart;
  const why = payload.why;
  const momentum = payload.momentum && payload.momentum !== 'even' ? payload.momentum : null;
  return (
    <div className={`w-next ${missing <= 0 ? 'afford' : ''}`}>
      <WidgetItemBadge item={next} />
      <div className="w-next-info">
        <div className="w-next-head">
          <span className="w-next-name">{next.name}</span>
          {payload.pinned ? <span className="chip teal w-pin-chip">{t('overlay.pinned')}</span> : null}
          {momentum ? (
            <span className={`chip ${momentum === 'ahead' ? 'plus' : 'minus'} w-momentum`}>
              {t(momentum === 'ahead' ? 'live.momentumAhead' : 'live.momentumBehind')}
            </span>
          ) : null}
          <span className={`chip ${missing <= 0 ? 'plus' : ''}`}>
            {missing <= 0 ? t('overlay.canAfford') : t('live.missingGold', { n: missing })}
          </span>
        </div>
        {buy ? (
          <div className="w-buy-inline">
            <WidgetItemBadge item={buy.item} />
            <span>{buy.item.name}</span>
            <span className="gold-text">{String(buy.cost)}</span>
            <span className="chip plus">{t('overlay.partReady')}</span>
          </div>
        ) : why ? (
          <div className="w-next-sub">
            <span className="w-why">{t(why.key, why.params)}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
