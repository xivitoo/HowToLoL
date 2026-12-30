// Build focus (playstyle lens): Balanced keeps the default meta/algorithm recommendation unchanged;
// Offensive, Defensive, and Utility gently shift stat and passive weights to match how the player
// wants to play against the full enemy team or live match momentum.
import type { Item } from '../../data/types.ts';
import type { TextKey } from '../../shared/json.ts';
import type { BuildClass, BuildFocus, Threats } from '../types.ts';

const OFFENSE_STATS = new Set(['ad', 'ap', 'as', 'crit', 'lethality', 'armorPen', 'magicPen', 'magicPenFlat']);
const DEFENSE_STATS = new Set(['hp', 'armor', 'mr', 'tenacity', 'hpRegen']);
const UTILITY_STATS = new Set(['hsp', 'haste', 'manaRegen', 'hp', 'armor', 'mr']);

export function normalizeFocus(value: unknown): BuildFocus {
  if (value === 'offensive' || value === 'defensive' || value === 'utility') return value;
  return 'balanced';
}

export function applyFocusWeights(base: Record<string, number>, focus: BuildFocus): Record<string, number> {
  if (focus === 'balanced') return base;
  const out: Record<string, number> = {};
  for (const [stat, weight] of Object.entries(base)) {
    if (focus === 'offensive') {
      if (OFFENSE_STATS.has(stat)) out[stat] = weight * 1.32;
      else if (DEFENSE_STATS.has(stat)) out[stat] = weight * 0.52;
      else out[stat] = weight;
    } else if (focus === 'defensive') {
      if (DEFENSE_STATS.has(stat)) out[stat] = weight * 1.55;
      else if (OFFENSE_STATS.has(stat)) out[stat] = weight * 0.72;
      else out[stat] = weight * 1.1;
    } else {
      // utility
      if (UTILITY_STATS.has(stat)) out[stat] = weight * 1.38;
      else if (OFFENSE_STATS.has(stat)) out[stat] = weight * 0.76;
      else out[stat] = weight;
    }
  }
  // Ensure defensive/utility builds can still value armor/MR/HP even on carries whose default weights omit them.
  if (focus === 'defensive') {
    out.hp = Math.max(out.hp || 0, 0.55);
    out.armor = Math.max(out.armor || 0, 0.5);
    out.mr = Math.max(out.mr || 0, 0.5);
    out.tenacity = Math.max(out.tenacity || 0, 0.25);
  } else if (focus === 'utility') {
    out.haste = Math.max(out.haste || 0, 0.85);
    out.hp = Math.max(out.hp || 0, 0.45);
    out.hsp = Math.max(out.hsp || 0, 0.4);
  }
  return out;
}

export function focusEffectBonus(item: Item, focus: BuildFocus): number {
  if (focus === 'balanced') return 0;
  const f = item.features.flags;
  const s = item.features.stats;
  let bonus = 0;
  if (focus === 'offensive') {
    if (s.lethality || s.armorPen || s.magicPen || s.magicPenFlat) bonus += 0.45;
    if (f.maxHpDamage || f.armorShred || f.mrShred) bonus += 0.35;
    if (f.lifeline || f.stasis || f.revive) bonus -= 0.4;
  } else if (focus === 'defensive') {
    if (f.lifeline || f.stasis || f.revive || f.spellshield || f.cleanse) bonus += 1.05;
    if (f.thorns || f.antiAttackSpeed || f.blockAttacks || f.antiCrit) bonus += 0.65;
    if (s.armor || s.mr) bonus += 0.4;
    if (s.hp >= 350) bonus += 0.35;
  } else if (focus === 'utility') {
    if (f.grievous || f.antiShield || f.armorShred || f.mrShred || f.healSelf) bonus += 0.7;
    if (s.hsp || s.manaRegen) bonus += 0.55;
    if (s.haste >= 15) bonus += 0.3;
  }
  return bonus;
}

export function suggestBuildFocus(
  cls: BuildClass,
  t: Threats,
  momentum: 'ahead' | 'even' | 'behind' | null = null,
): { focus: BuildFocus; reason: TextKey } | null {
  if (t.empty) return null;
  if (momentum === 'ahead' && !['support-tank', 'enchanter'].includes(cls)) {
    return { focus: 'offensive', reason: { key: 'focus.suggest.ahead' } };
  }
  if (momentum === 'behind' && !['enchanter'].includes(cls)) {
    return { focus: 'defensive', reason: { key: 'focus.suggest.behind' } };
  }
  if (t.burstAD + t.burstAP >= 0.35 || (t.cc >= 2.0 && ['marksman', 'mage-burst', 'mage-artillery', 'assassin-ad'].includes(cls))) {
    return { focus: 'defensive', reason: { key: 'focus.suggest.burst' } };
  }
  if (t.ad >= 0.8 && ['bruiser', 'ap-bruiser', 'tank', 'support-tank'].includes(cls)) {
    return { focus: 'defensive', reason: { key: 'focus.suggest.heavyAd' } };
  }
  if (t.ap >= 0.7 && ['bruiser', 'ap-bruiser', 'tank', 'support-tank'].includes(cls)) {
    return { focus: 'defensive', reason: { key: 'focus.suggest.heavyAp' } };
  }
  if (t.healing >= 0.55 && ['enchanter', 'support-tank'].includes(cls)) {
    return { focus: 'utility', reason: { key: 'focus.suggest.utility' } };
  }
  if (t.tanks >= 0.45 && ['marksman', 'mage-battle', 'mage-burst', 'assassin-ad', 'bruiser'].includes(cls)) {
    return { focus: 'offensive', reason: { key: 'focus.suggest.tanks' } };
  }
  return null;
}
