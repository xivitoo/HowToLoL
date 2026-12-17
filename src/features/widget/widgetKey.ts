// Compact primitive cache key for the widget's build inputs (avoids JSON.stringify allocations).
import type { Rank } from '../../core/lcu/types.ts';
import type { PlayingGame } from '../../core/live/types.ts';

function rankKey(r: Rank | null | undefined): string {
  if (!r) return '';
  const prev = r.previous ? `${r.previous.tier}:${r.previous.division ?? ''}` : '';
  return `${r.tier ?? ''}:${r.division ?? ''}:${r.lp ?? ''}:${r.wins}/${r.losses}:${prev}`;
}

export function widgetKey(game: PlayingGame, oppOverride: string | null = null): string {
  const hb = game.me.hiddenBoots ? `${game.me.hiddenBoots.id ?? ''}:${game.me.hiddenBoots.finished ? 1 : 0}` : '';
  const enemies = game.enemies.map((e) => `${e.championId}:${e.position || ''}:${e.level}:${rankKey(e.rank)}:${rankKey(e.ranks?.solo)}:${rankKey(e.ranks?.flex)}:${e.items.join(',')}:${e.scores?.kills ?? 0}/${e.scores?.deaths ?? 0}/${e.scores?.assists ?? 0}`).join(';');
  const allies = game.allies.map((a) => `${a.championId}:${a.items.join(',')}`).join(';');
  return `${game.me.championId}|${game.me.position || ''}|${oppOverride || ''}|${game.me.items.join(',')}|${hb}|${game.me.level}|${Math.floor(game.me.gold)}|${enemies}|${allies}`;
}
