// Boots the Live Client API does not report. Since the 2026 role quests the bot lane quest
// reserves an extra slot for boots: boots owned when it completes move there, boots bought later
// go straight there, and the API lists only slots 0–6 (the Magical Footwear rune's boots land
// there too). Per match this remembers the boots once seen, assumes the rune's boots once granted,
// and reads gold the visible inventory does not explain (hiddenSpend.ts) as boots bought or
// upgraded in that slot.
import type { Db } from '../data/types.ts';
import { isFinishedBoots } from '../engine/live/purchases.ts';
import { hiddenSpend } from './hiddenSpend.ts';
import type { HiddenBoots, LiveGame } from './types.ts';

const BOOTS = 1001;
const RUNE_BOOTS = 2422;
const MAGICAL_FOOTWEAR = 8304;
// The rune grants its boots at 12:00, 45 s earlier per champion takedown.
const RUNE_GRANT_AT = 12 * 60;
const RUNE_TAKEDOWN_BONUS = 45;
// Unexplained gold: plain Boots cost 300; an upgrade costs 600 or more, a whole pair 900 or more.
// Elixirs (500, drunk on purchase) and Control Wards (stored in the support quest slot) fall
// outside these ranges; income between polls only lowers the amount.
const PLAIN = { min: 200, max: 450 };
const UPGRADE_MIN = 540;
const WHOLE_PAIR_MIN = 900;

export function runeBootsGranted(game: LiveGame): boolean {
  const me = game.me;
  if (!me || !me.runes || !me.runes.selectedPerkIds.includes(MAGICAL_FOOTWEAR)) return false;
  const takedowns = (me.scores.kills || 0) + (me.scores.assists || 0);
  return game.gameTime >= RUNE_GRANT_AT - RUNE_TAKEDOWN_BONUS * takedowns;
}

// What the boots slot holds after `spent` gold went into it.
function afterHiddenPurchase(seen: HiddenBoots | null, spent: number): HiddenBoots | null {
  if (seen?.finished) return seen;
  if (seen) return spent >= UPGRADE_MIN ? { id: null, finished: true } : seen;
  if (spent >= WHOLE_PAIR_MIN) return { id: null, finished: true };
  if (spent >= PLAIN.min && spent <= PLAIN.max) return { id: BOOTS, finished: false };
  return null;
}

export class BootsTracker {
  private seen: HiddenBoots | null = null;
  private last: { t: number; gold: number; items: number[] } | null = null;

  reset() { this.seen = null; this.last = null; }

  track(game: LiveGame, db: Db): LiveGame {
    const me = game.me;
    if (!me) return game;
    if (this.last && game.gameTime < this.last.t - 30) this.reset();
    const visible = me.items.find((id) => isFinishedBoots(db, id)) ?? me.items.find((id) => id === BOOTS || id === RUNE_BOOTS);
    const prev = this.last;
    this.last = { t: game.gameTime, gold: me.gold, items: me.items.slice() };
    if (visible !== undefined) {
      this.seen = { id: visible, finished: isFinishedBoots(db, visible) };
      return game;
    }
    if (!this.seen && runeBootsGranted(game)) this.seen = { id: RUNE_BOOTS, finished: false };
    if (prev) this.seen = afterHiddenPurchase(this.seen, hiddenSpend(db, prev, this.last));
    return this.seen ? { ...game, me: { ...me, hiddenBoots: { ...this.seen } } } : game;
  }
}
