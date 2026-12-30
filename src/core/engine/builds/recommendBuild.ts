// Item build recommendation. Items are scored from their parsed stats against the
// champion's class weights (modulated by the chosen BuildFocus) and from what their passives do,
// blended with real high-elo patch statistics (when available), and adjusted for the enemy laner,
// enemy team threats, personal history, and live purchases.
import type { Champion, Db, Item, MetaItemStat, MetaRoleBuild } from '../../data/types.ts';
import type { TextKey } from '../../shared/json.ts';
import { recommendLoadout } from '../loadout/recommendLoadout.ts';
import { itemLessons } from '../history/learning.ts';
import { applyEnemyItems, threatWeights } from '../live/enemyItems.ts';
import { enemyDefence } from '../live/enemyProfile.ts';
import { nextPurchase, purchaseOrder } from '../live/purchases.ts';
import type { Build, BuildClass, BuildFocus, BuildRequest, ItemStyle, Threats } from '../types.ts';
import { classOf } from './classOf.ts';
import { applyFocusWeights, focusEffectBonus, normalizeFocus, suggestBuildFocus } from './focus.ts';
import { effectScore } from './itemEffects.ts';
import { itemStyle } from './itemStyle.ts';
import {
  baseScore,
  blendMetaScore,
  conflicts,
  coreBonus,
  getMetaRoleBuild,
  lateItem,
  META_ITEM_ABSENT,
  metaItemValue,
  situational,
  WEIGHTS,
  type SituationalReason,
} from './itemScoring.ts';
import { pickBoots, pickStarters } from './starters.ts';
import { synergy, synergyScore } from './synergy.ts';
import { analyzeTeamAlerts, analyzeThreats, threatLines } from './threats.ts';

export const ARAM_EXCLUDED_ITEMS = new Set(["Guardian's Horn", "Guardian's Orb", "Guardian's Hammer", "Guardian's Blade", 'Hullbreaker', 'Vigilant Wardstone']);
const SNOWBALL_ID = 32;
const FLASH_ID = 4;

export function isItemAvailable(item: Item, isAram: boolean): boolean {
  if (item.maps && item.maps.length) {
    if (isAram ? !item.maps.includes(12) : !item.maps.includes(11)) return false;
  }
  if (isAram && ARAM_EXCLUDED_ITEMS.has(item.nameEn)) return false;
  if (!isAram && item.category === 'other') return false;
  return true;
}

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
  isAram: boolean,
  focus: BuildFocus,
): Scored[] {
  const lessons = itemLessons(req.history || null, { championId: req.championId, enemyId: req.enemyId || null, enemyIds: req.enemyIds || [] });
  const metaById = new Map<number, { stat: MetaItemStat; order: number }>();
  if (metaRole) {
    metaRole.coreItems.forEach((stat, idx) => { metaById.set(stat.id, { stat, order: idx }); });
  }
  const absentFloor = metaRole && metaRole.coreItems.length ? META_ITEM_ABSENT : null;
  const activeWeights = applyFocusWeights(WEIGHTS[cls], focus);
  const sitFocusBoost = focus === 'defensive' ? 1.25 : focus === 'utility' ? 1.15 : 1;
  return db.items.filter((i) => i.category === 'legendary' && isItemAvailable(i, isAram)).map((item) => {
    const base = baseScore(item, activeWeights, champ);
    const sit = situational(item, cls, t);
    const lesson = lessons[item.id];
    const learned = lesson && Math.abs(lesson.bonus) >= 0.1
      ? [{ key: lesson.bonus > 0 ? 'build.historyWin' : 'build.historyLoss', params: { wins: lesson.wins, games: lesson.games } }] : [];
    const forAllies = cls !== 'enchanter' && focus !== 'utility' && (item.features.stats.hsp || item.features.stats.manaRegen) ? 1.5 : 0;
    const wasted = (WEIGHTS[cls].crit || 0) < 0.5 && 'crit' in item.features.stats ? 1 : 0;
    const algoOwn = base.score + effectScore(item, cls).score + coreBonus(item, cls) + focusEffectBonus(item, focus) - forAllies - wasted;
    const metaEntry = metaById.get(item.id);
    const metaVal = metaRole && metaEntry ? metaItemValue(metaEntry.stat, metaRole.winRate) : null;
    // When the player explicitly picks a non-balanced focus, let the focus shift carry slightly more weight vs meta popularity.
    const own = (focus === 'balanced'
      ? blendMetaScore(algoOwn, metaVal, absentFloor)
      : (metaVal !== null ? 0.62 * algoOwn + 0.38 * metaVal : algoOwn)) + (lesson ? lesson.bonus : 0);
    const isMetaCore = Boolean(metaEntry && metaEntry.stat.pickRate >= 0.12 && metaEntry.order < 5);
    return {
      item,
      base: own,
      top: base.top,
      sit,
      learned,
      sitScore: sit.reduce((s, r) => s + r.v, 0) * sitFocusBoost,
      isMetaCore,
      metaOrder: metaEntry ? metaEntry.order : 99,
    };
  });
}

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

function pickSituational(scored: Scored[], taken: Item[], cls: ItemStyle): Scored[] {
  const situ: Scored[] = [];
  const candidates = scored.filter((x) => x.sitScore > 0 && x.base > 0.6 && ((WEIGHTS[cls].crit || 0) >= 0.5 || !('crit' in x.item.features.stats)));
  for (const s of [...candidates].sort((a, b) => (b.sitScore + b.base * 0.4) - (a.sitScore + a.base * 0.4))) {
    if (situ.length >= 5) break;
    if (!taken.includes(s.item) && !conflicts(s.item, [...taken, ...situ.map((x) => x.item)])) situ.push(s);
  }
  return situ;
}

function threatsOf(db: Db, req: BuildRequest, laner: Champion | null, weights: Record<string, number>): Threats {
  const enemies = (req.enemyIds || []).map((id) => (id ? db.byId[id] : undefined)).filter((c): c is Champion => !!c);
  const t = applyEnemyItems(db, analyzeThreats(laner, enemies, (e) => weights[e.id] || 1), req.enemyItems || null, weights);
  const allies = Object.values(req.allyItems || {}).flat();
  return { ...t, defence: enemyDefence(db, req), allyGrievous: allies.some((id) => !!db.itemById[id]?.features.flags.grievous) };
}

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
  const isAram = role === 'ARAM';
  const classRole = isAram ? (champ.positions[0] || 'MIDDLE') : role;
  const laner = enemyId ? effectiveDb.byId[enemyId] || null : null;
  const cls = classOf(champ, classRole);
  const weights = threatWeights(effectiveDb, req.enemyStats || null, req.enemyItems || null);
  const t = threatsOf(effectiveDb, req, laner, weights);
  const owned = new Set((req.ownedItems || []).filter((id) => effectiveDb.itemById[id] && effectiveDb.itemById[id].category === 'legendary'));
  const myHasGrievous = (req.ownedItems || []).some((id) => !!effectiveDb.itemById[id]?.features.flags.grievous);
  const inMatch = Boolean(t.live || Object.keys(req.enemyLevels || {}).length > 0);
  const metaRole = getMetaRoleBuild(effectiveDb, champ.id, role);
  const focus = normalizeFocus(req.focus);

  const style = itemStyle(champ, cls, classRole);
  const scored = scoreItems(effectiveDb, champ, style, t, req, metaRole, isAram, focus);
  const byItem = new Map(scored.map((s) => [s.item, s]));
  const have = scored.filter((s) => owned.has(s.item.id)).map((s) => s.item);
  const start = grow(scored, have, 3, inMatch ? 0.75 : 0.55, style);
  const core = start.slice(0, 3).sort((a, b) =>
    (Number(owned.has(b.id)) - Number(owned.has(a.id)))
    || (lateItem(a) - lateItem(b))
    || ((byItem.get(a)?.metaOrder ?? 99) - (byItem.get(b)?.metaOrder ?? 99)),
  );
  const taken = [...core, ...start.slice(3)];
  const situ = pickSituational(scored, taken, style);
  const size = req.hiddenBoots ? 6 : 5;
  const full = grow(scored, taken, size, inMatch ? 1.0 : 0.85, style).slice(0, size);
  const reasonsOf = (item: Item): TextKey[] => {
    const s = byItem.get(item);
    const own = s ? [...s.sit, ...synergy(item, full.filter((x) => x !== item), style)].filter((r) => r.v > 0).sort((a, b) => b.v - a.v) : [];
    const list: TextKey[] = own.map((r) => ({ key: r.key, ...(r.params ? { params: r.params } : {}) }));
    if (s?.isMetaCore) list.push({ key: 'reason.metaCore' });
    if (s) list.push(...s.learned);
    return list;
  };

  const loadout = recommendLoadout(effectiveDb, { champ, cls, role, laner, threats: t, metaRole });
  if (isAram && loadout.spells.reason !== 'reason.metaCore') {
    const hasSnowball = effectiveDb.summoners.some((s) => s.id === SNOWBALL_ID);
    const prefersSnowball = ['bruiser', 'ap-bruiser', 'tank', 'support-tank', 'assassin-ad'].includes(cls);
    if (hasSnowball && prefersSnowball) {
      loadout.spells = { ids: [FLASH_ID, SNOWBALL_ID], reason: 'loadout.snowball' };
    }
  }

  const build: Build = {
    championId: champ.id,
    enemyId,
    role,
    cls,
    style,
    threats: threatLines(t, weights),
    teamAlerts: analyzeTeamAlerts(t, myHasGrievous),
    focus,
    suggestedFocus: suggestBuildFocus(cls, t, req.momentum ?? null),
    starters: pickStarters(effectiveDb, cls, role, laner, metaRole),
    boots: pickBoots(effectiveDb, bootsClass(cls, style), t, (WEIGHTS[style].as || 0) >= 0.8, metaRole),
    core: core.map((item) => ({ id: item.id, stats: byItem.get(item)?.top || [], owned: owned.has(item.id), reasons: reasonsOf(item) })),
    situational: situ.map((s) => ({ id: s.item.id, reasons: reasonsOf(s.item) })),
    full: full.map((i) => i.id),
    order: [],
    metaUsed: !!metaRole,
    metaPatch: metaRole ? (effectiveDb.metaBuilds?.patch ?? null) : null,
    ...loadout,
  };
  build.order = purchaseOrder(build);
  if (req.ownedItems) {
    build.next = nextPurchase(effectiveDb, build, req.ownedItems, req.gold ?? null, req.hiddenBoots || null);
    const next = build.next && effectiveDb.itemById[build.next.id];
    if (build.next && next) build.next.reasons = build.boots && next.id === build.boots.id ? [{ key: build.boots.reason }] : reasonsOf(next);
  }
  return build;
}
