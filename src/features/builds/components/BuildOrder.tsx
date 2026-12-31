// Items in buy order, numbered, each with its direct parts below (what to buy towards it).
// owned: item ids the player has (finished items and parts are ticked).
import { useT } from '../../../shared/i18n/useT.ts';
import { ItemIcon, useGameData } from '../../database/index.ts';

export function BuildOrder({
  ids,
  owned = [],
  names = false,
  pinnedId = null,
  onPin,
}: {
  ids: number[];
  owned?: number[];
  names?: boolean;
  pinnedId?: number | null;
  onPin?: (id: number | null) => void;
}) {
  const t = useT();
  const data = useGameData();
  const have = new Set(owned);
  return (
    <div className={`buy-order ${names ? 'named' : ''}`}>
      {ids.map((id, i) => {
        const it = data.item(id);
        if (!it) return null;
        const isOwned = have.has(id);
        const isPinned = Boolean(pinnedId && pinnedId === id && !isOwned);
        const canPin = Boolean(onPin && !isOwned);
        const content = (
          <>
            <div className="buy-main"><span className="buy-n">{String(i + 1)}</span><ItemIcon id={id} size={names ? 'lg' : ''} /></div>
            {names ? <div className="buy-name">{it.name}<span className="gold-text">{` ${it.gold.total}`}</span></div> : null}
            {(it.from || []).length && !isOwned ? (
              <div className="buy-parts">{it.from.map((c, j) => <div key={`${c}-${j}`} className={have.has(c) ? 'owned' : ''}><ItemIcon id={c} size="xs" /></div>)}</div>
            ) : null}
          </>
        );
        if (canPin) {
          return (
            <button
              key={`${id}-${i}`}
              type="button"
              className={`buy-step buy-step-btn ${isPinned ? 'pinned' : ''}`}
              title={t(isPinned ? 'live.unpinItem' : 'live.pinItem')}
              onClick={() => onPin?.(isPinned ? null : id)}
            >
              {content}
            </button>
          );
        }
        return (
          <div key={`${id}-${i}`} className={`buy-step ${isOwned ? 'owned' : ''} ${isPinned ? 'pinned' : ''}`}>
            {content}
          </div>
        );
      })}
    </div>
  );
}
