// Actionable post-match takeaways ("what to improve next game") derived from real match stats,
// enemy team composition, and final itemization.
import type { Db } from '../../data/types.ts';
import type { CompactGame, CompactPlayer } from '../../matches/types.ts';
import type { TextKey } from '../../shared/json.ts';
import { hasArchetype as has } from '../archetypes.ts';

export interface Takeaway extends TextKey {
  tone: 'plus' | 'warn' | 'info';
}

export function matchTakeaways(db: Db, game: CompactGame, me: CompactPlayer): Takeaway[] {
  const out: Takeaway[] = [];
  const mins = Math.max(1, game.duration / 60);
  const csm = me.cs / mins;
  const enemies = game.players.filter((p) => p.team !== me.team && p.champ);
  const myItems = (me.items || []).map((id) => db.itemById[id]).filter(Boolean);
  const enemyChamps = enemies.map((p) => (p.champ ? db.byId[p.champ] : undefined)).filter((c): c is NonNullable<typeof c> => Boolean(c));

  // 1. Healing check vs anti-heal
  const healers = enemyChamps.filter((c) => c.traits.heal >= 2 || has(c, ['ENCHANTER'])).length;
  const hasAntiHeal = myItems.some((it) => it.features.flags.grievous);
  const allyHasAntiHeal = game.players
    .filter((p) => p.team === me.team)
    .some((p) => (p.items || []).some((id) => !!db.itemById[id]?.features.flags.grievous));
  if (healers >= 2 && !hasAntiHeal && !allyHasAntiHeal && !me.win) {
    out.push({ tone: 'warn', key: 'takeaway.noAntiHeal' });
  }

  // 2. Survivability / deaths check
  if (me.d >= 8 && game.duration < 2100) {
    out.push({ tone: 'warn', key: 'takeaway.highDeaths', params: { d: me.d } });
  } else if (me.d <= 2 && me.k + me.a >= 8) {
    out.push({ tone: 'plus', key: 'takeaway.lowDeaths' });
  }

  // 3. Skewed enemy damage type with zero matching resistance
  const adCount = enemyChamps.filter((c) => c.damageType === 'AD').length;
  const apCount = enemyChamps.filter((c) => c.damageType === 'AP').length;
  const hasArmor = myItems.some((it) => (it.features.stats.armor || 0) >= 20);
  const hasMr = myItems.some((it) => (it.features.stats.mr || 0) >= 20);
  if (adCount >= 4 && !hasArmor && me.d >= 5) {
    out.push({ tone: 'warn', key: 'takeaway.noArmorVsAd', params: { n: adCount } });
  } else if (apCount >= 4 && !hasMr && me.d >= 5) {
    out.push({ tone: 'warn', key: 'takeaway.noMrVsAp', params: { n: apCount } });
  }

  // 4. CS / min check for non-support roles on SR
  const isSupport = me.pos === 'SUPPORT';
  const isAram = game.type === 'aram';
  if (!isSupport && !isAram && game.duration >= 600) {
    if (csm < 5.5) out.push({ tone: 'info', key: 'takeaway.lowCs', params: { csm: csm.toFixed(1) } });
    else if (csm >= 8.0) out.push({ tone: 'plus', key: 'takeaway.greatCs', params: { csm: csm.toFixed(1) } });
  }

  // 5. Fallback positive summary if everything looked solid
  if (!out.length) {
    out.push({
      tone: me.win ? 'plus' : 'info',
      key: me.win ? 'takeaway.solidWin' : 'takeaway.reviewMatchup',
    });
  }

  return out.slice(0, 3);
}
