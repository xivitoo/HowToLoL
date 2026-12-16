// Compact primitive cache key for the widget's build inputs (avoids JSON.stringify allocations).
import type { PlayingGame } from '../../core/live/types.ts';

export function widgetKey(game: PlayingGame, oppOverride: string | null = null): string {
  const hb = game.me.hiddenBoots ? `${game.me.hiddenBoots.id ?? ''}:${game.me.hiddenBoots.finished ? 1 : 0}` : '';
  const enemies = game.enemies.map((e) => `${e.championId}:${e.position || ''}:${e.level}:${e.rank || ''}:${e.items.join(',')}:${e.scores?.kills ?? 0}/${e.scores?.deaths ?? 0}/${e.scores?.assists ?? 0}`).join(';');
  const allies = game.allies.map((a) => `${a.championId}:${a.items.join(',')}`).join(';');
  return `${game.me.championId}|${game.me.position || ''}|${oppOverride || ''}|${game.me.items.join(',')}|${hb}|${game.me.level}|${Math.floor(game.me.gold / 50)}|${enemies}|${allies}`;
}