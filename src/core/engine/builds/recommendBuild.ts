// Item build recommendation. Items are scored from their parsed stats against the
// champion's class weights and from what their passives do, blended with real high-elo
// patch statistics (when available), and adjusted for the enemy laner, enemy team threats,
// personal history, and live purchases.
import type { Champion, Db, Item, MetaItemStat, MetaRoleBuild } from '../../data/types.ts';
import type { TextKey } from '../../shared/json.ts';
import { recommendLoadout } from '../loadout/recommendLoadout.ts';
import { itemLessons } from '../history/learning.ts';
import { applyEnemyItems, threatWeights } from '../live/enemyItems.ts';
import { enemyDefence } from '../live/enemyProfile.ts';
import { nextPurchase, purchaseOrder } from '../live/purchases.ts';
import type { Build, BuildClass, BuildRequest, ItemStyle, Threats } from '../types.ts';
import { classOf } from './classOf.ts';
import { effectScore } from './itemEffects.ts';
import { itemStyle } from './itemStyle.ts';
import {
  baseScore,
  blendMetaScore,
  conflicts,
  coreBonus,
  getMetaRoleBuild,
  lateItem,
  metaItemValue,
  situational,
  WEIGHTS,
  type SituationalReason,
} from './itemScoring.ts';
import { pickBoots, pickStarters } from './starters.ts';
import { synergy, synergyScore } from './synergy.ts';
import { analyzeThreats, threatLines } from './threats.ts';

interface Scored {
  item: Item;
  base: number;
  top: string[];
  sit: SituationalReason[];
  learned: TextKey[];
  sitScore: number;
  isMetaCore: boolean;
  metaOrder: number;
}

function scoreItems(
  db: Db,
  champ: Champion,
  cls: ItemStyle,
  t: Threats,
  req: BuildRequest,
  metaRole: MetaRoleBuild | null,
): Scored[] {
  const lessons = itemLessons(req.history || null, { championId: req.championId, enemyId: req.enemyId || null, enemyIds: req.enemyIds || [] });
  const metaById = new Map<number, { stat: MetaItemStat; order: number }>();
  if (metaRole) {
    metaRole.coreItems.forEach((stat, idx) => { metaById.set(stat.id, { stat, order: idx }); });
  }
  return db.items.filter((i) => i.category === 'legendary').map((item) => {
    const base = baseScore(item, WEIGHTS[cls], champ);
    const sit = situational(item, cls, t);
    const lesson = lessons[item.id];
    // The player's own results with this champion in similar matches nudge item values.
    const learned = lesson && Math.abs(lesson.bonus) >= 0.1
      ? [{ key: lesson.bonus > 0 ? 'build.historyWin' : 'build.historyLoss', params: { wins: lesson.wins, games: lesson.games } }] : [];
    // Heal and shield power and mana regeneration mark an enchanter's item: its effects serve allies.
    const forAllies = cls !== 'enchanter' && (item.features.stats.hsp || item.features.stats.manaRegen) ? 1.5 : 0;
    // Crit chance is paid for and unused by a style that does not build crit.
    const wasted = (WEIGHTS[cls].crit || 0) < 0.5 && 'crit' in item.features.stats ? 1 : 0;
    const algoOwn = base.score + effectScore(item, cls).score + coreBonus(item, cls) - forAllies - wasted;
    const metaEntry = metaById.get(item.id);
    // Keep non-meta situational items on their algorithmic score instead of penalizing them with 0.
    const metaVal = metaRole && metaEntry ? metaItemValue(metaEntry.stat, metaRole.winRate) : null;
    const own = blendMetaScore(algoOwn, metaVal) + (lesson ? lesson.bonus : 0);
    const isMetaCore = Boolean(metaEntry && metaEntry.stat.pickRate >= 0.12 && metaEntry.order < 5);
    return {
      item,
      base: own,
      top: base.top,
      sit,
      learned,
      sitScore: sit.reduce((s, r) => s + r.v, 0),
      isMetaCore,
      metaOrder: metaEntry ? metaEntry.order : 99,
    };
  });
}

// Adds items to `chosen` up to `size`: each time the one worth the most next to what is
// already there, never one whose passive is already in the build.
function grow(scored: Scored[], chosen: Item[], size: number, sitWeight: number, cls: ItemStyle): Item[] {
  const out = [...chosen];
  while (out.length < size) {
    let best: Scored | null = null;
    let bestValue = -Infinity;
    for (const s of scored) {
      if (out.includes(s.item) || conflicts(s.item, out)) continue;
      const value = s.base + s.sitScore * sitWeight + synergyScore(s.item, out, cls);
      if (value > bestValue) { best = s; bestValue = value; }
    }
    if (!best) break;
    out.push(best.item);
  }
  return out;
}

// Crit items only for the styles that build crit (no Yun Tal on Garen).
function pickSituational(scored: Scored[], taken: Item[], cls: ItemStyle): Scored[] {
  const situ: Scored[] = [];
  const candidates = scored.filter((x) => x.sitScore > 0 && x.base > 0.6 && ((WEIGHTS[cls].crit || 0) >= 0.5 || !('crit' in x.item.features.stats)));
  for (const s of [...candidates].sort((a, b) => (b.sitScore + b.base * 0.4) - (a.sitScore + a.base * 0.4))) {
    if (situ.length >= 5) break;
    if (!taken.includes(s.item) && !conflicts(s.item, [...taken, ...situ.map((x) => x.item)])) situ.push(s);
  }
  return situ;
}

// The threats of a request: static champion traits, then what the match shows.
function threatsOf(db: Db, req: BuildRequest, laner: Champion | null, weights: Record<string, number>): Threats {
  const enemies = (req.enemyIds || []).map((id) => (id ? db.byId[id] : undefined)).filter((c): c is Champion => !!c);
  const t = applyEnemyItems(db, analyzeThreats(laner, enemies, (e) => weights[e.id] || 1), req.enemyItems || null, weights);
  const allies = Object.values(req.allyItems || {}).flat();
  return { ...t, defence: enemyDefence(db, req), allyGrievous: allies.some((id) => !!db.itemById[id]?.features.flags.grievous) };
}

// Boots follow the item style where it changes what the champion needs: Akali (an assassin who
// builds AP) wants Sorcerer's Shoes, Ezreal (a marksman casting spells) wants haste.
function bootsClass(cls: BuildClass, style: ItemStyle): BuildClass {
  if (style === 'caster-ad') return 'assassin-ad';
  return ['onhit', 'crit-fighter', 'ap-attacker', 'caster-ad'].includes(style) ? cls : style as BuildClass;
}

export function recommendBuild(db: Db, req: BuildRequest): Build {
  const effectiveDb = req.metaBuilds !== undefined ? { ...db, metaBuilds: req.metaBuilds } : db;
  const champ = effectiveDb.byId[req.championId];
  if (!champ) throw new Error(`Unknown champion ${req.championId}`);
  const enemyId = req.enemyId || null;
  const role = req.role || champ.positions[0];
  const laner = enemyId ? effectiveDb.byId[enemyId] || null : null;
  const cls = classOf(champ, role);
  const weights = threatWeights(effectiveDb, req.enemyStats || null, req.enemyItems || null);
  const t = threatsOf(effectiveDb, req, laner, weights);
  const owned = new Set((req.ownedItems || []).filter((id) => effectiveDb.itemById[id] && effectiveDb.itemById[id].category === 'legendary'));
  const inMatch = Boolean(t.live || Object.keys(req.enemyLevels || {}).length > 0);
  const metaRole = getMetaRoleBuild(effectiveDb, champ.id, role);

  // Items follow the champion's own style where its kit differs from the class.
  const style = itemStyle(champ, cls, role);
  const scored = scoreItems(effectiveDb, champ, style, t, req, metaRole);
  const byItem = new Map(scored.map((s) => [s.item, s]));
  // Items already bought in game stay in the build (first) and are never replaced. From 0:00 in a
  // running match, enemy composition threats already carry full situational weight.
  const have = scored.filter((s) => owned.has(s.item.id)).map((s) => s.item);
  const start = grow(scored, have, 3, inMatch ? 0.75 : 0.55, style);
  // Buy order of the core: owned items first, then % penetration and multiplier items last,
  // with ties broken by high-elo appearance order when meta data is available.
  const core = start.slice(0, 3).sort((a, b) =>
    (Number(owned.has(b.id)) - Number(owned.has(a.id)))
    || (lateItem(a) - lateItem(b))
    || ((byItem.get(a)?.metaOrder ?? 99) - (byItem.get(b)?.metaOrder ?? 99)),
  );
  const taken = [...core, ...start.slice(3)];
  const situ = pickSituational(scored, taken, style);
  // Boots in the slot the game does not report (role quest) leave room for a sixth item.
  const size = req.hiddenBoots ? 6 : 5;
  const full = grow(scored, taken, size, inMatch ? 1.0 : 0.85, style).slice(0, size);
  // Why an item: the enemy situation, high-elo meta backing, personal history, and synergy.
  const reasonsOf = (item: Item): TextKey[] => {
    const s = byItem.get(item);
    const own = s ? [...s.sit, ...synergy(item, full.filter((x) => x !== item), style)].filter((r) => r.v > 0).sort((a, b) => b.v - a.v) : [];
    const list: TextKey[] = own.map((r) => ({ key: r.key, ...(r.params ? { params: r.params } : {}) }));
    if (s?.isMetaCore) list.push({ key: 'reason.metaCore' });
    if (s) list.push(...s.learned);
    return list;
  };

  const build: Build = {
    championId: champ.id, enemyId, role, cls, style, threats: threatLines(t, weights),
    starters: pickStarters(effectiveDb, cls, role, laner, metaRole),
    boots: pickBoots(effectiveDb, bootsClass(cls, style), t, (WEIGHTS[style].as || 0) >= 0.8, metaRole),
    core: core.map((item) => ({ id: item.id, stats: byItem.get(item)?.top || [], owned: owned.has(item.id), reasons: reasonsOf(item) })),
    situational: situ.map((s) => ({ id: s.item.id, reasons: reasonsOf(s.item) })),
    full: full.map((i) => i.id),
    order: [],
    metaUsed: !!metaRole,
    ...recommendLoadout(effectiveDb, { champ, cls, role, laner, threats: t, metaRole }),
  };
  build.order = purchaseOrder(build);
  if (req.ownedItems) {
    build.next = nextPurchase(effectiveDb, build, req.ownedItems, req.gold ?? null, req.hiddenBoots || null);
    const next = build.next && effectiveDb.itemById[build.next.id];
    if (build.next && next) build.next.reasons = build.boots && next.id === build.boots.id ? [{ key: build.boots.reason }] : reasonsOf(next);
  }
  return build;
}