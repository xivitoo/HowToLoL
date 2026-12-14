// What the widget's build depends on: position, lane opponent override, items, level, gold (by 50),
// the enemies' ranks and all that the build itself reads from both teams.
import type { PlayingGame } from '../../core/live/types.ts';
import { buildInputs } from '../liveGame/index.ts';

export function widgetKey(game: PlayingGame, oppOverride: string | null = null): string {
  return JSON.stringify([game.me.position, oppOverride, game.me.items, game.me.hiddenBoots, game.me.level, Math.floor(game.me.gold / 50), game.enemies.map((e) => e.rank), buildInputs(game)]);
}
