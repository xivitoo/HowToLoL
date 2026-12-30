// In-game helpers shared by the Match view and the widget: who the lane opponent is, momentum
// tracking, and the build adapted to the live match using full-inventory multiset component matching,
// meta affinity, hysteresis, and optional pinned target item.
import type { BuildMode, Item } from '../../core/data/types.ts';
import { conflicts, getMetaRoleBuild, WEIGHTS } from '../../core/engine/builds/itemScoring.ts';
import { isItemAvailable } from '../../core/engine/builds/recommendBuild.ts';
import { liveMomentum, type Momentum } from '../../core/engine/live/matchupBrief.ts';
import { buyNow, isFinishedBoots, planItem, UNLISTED_BOOTS } from '../../core/engine/live/purchases.ts';
import { nextSkill as nextSkillOf } from '../../core/engine/live/nextSkill.ts';
import type { Build, BuildFocus, BuildItem, NextPurchase } from '../../core/engine/types.ts';
import type { LivePlayer, PlayingGame } from '../../core/live/types.ts';
import type { TextKey } from '../../core/shared/json.ts';
import type { BuildService } from '../builds/index.ts';
import type { GameData } from '../database/index.ts';

const PORO_SNAX_ID = 2052;
const ANTI_HEAL_COMPONENTS = new Set([3123, 3916, 3076]);
const UTILITY_COMPONENTS = new Set([3140]);
const HYSTERESIS_GOLD_GAP = 350;

export interface GameBuild {
  role: BuildMode;
  opp: LivePlayer | null;
  owned: number[];
  build: Build;
  // The buy order with the boots and off-build finished items the player actually bought.
  fullIds: number[];
  adapted: boolean;
  momentum?: Momentum;
  pinnedItemId?: number | null;
}

export const isPlaying = (game: { me: unknown } | null | undefined): game is PlayingGame => !!game && !!game.me;

export const playerKey = (p: Pick<LivePlayer, 'name' | 'championId'>) => p.name || p.championId;

export const bought = (data: GameData, ids: number[]) => ids.filter((id) => {
  if (id === PORO_SNAX_ID) return false;
  if (UNLISTED_BOOTS.has(id)) return true;
  const it = data.item(id);
  return !!it && !['consumable', 'trinket'].includes(it.category);
});

export const needsStarters = (data: GameData, game: PlayingGame) => !game.me.items.some((id) => {
  if (id === PORO_SNAX_ID) return false;
  if (UNLISTED_BOOTS.has(id)) return true;
  const it = data.item(id);
  return !!it && it.category !== 'trinket';
});

export const startersCost = (data: GameData, build: Build) => build.starters.reduce((sum, s) => sum + (data.item(s.id)?.gold.total || 0) * s.count, 0);

export function isAramGame(game: PlayingGame): boolean {
  const g = game as PlayingGame & { gameMode?: string; mapNumber?: number; queueId?: number; isAram?: boolean };
  return Boolean(g.isAram || g.gameMode === 'ARAM' || g.mapNumber === 12 || g.queueId === 450);
}

export function myRole(data: GameData, game: PlayingGame): BuildMode {
  if (isAramGame(game)) return 'ARAM';
  if (game.me.position) return game.me.position;
  const c = data.champ(game.me.championId);
  return c ? c.positions[0] : 'MIDDLE';
}

function aramPriorityEnemy(game: PlayingGame): LivePlayer | null {
  if (!game.enemies.length) return null;
  return [...game.enemies].sort((a, b) => {
    const sa = a.scores || {};
    const sb = b.scores || {};
    const threatA = (sa.kills || 0) * 2 + (sa.assists || 0) - (sa.deaths || 0) + (a.level || 1) * 0.25;
    const threatB = (sb.kills || 0) * 2 + (sb.assists || 0) - (sb.deaths || 0) + (b.level || 1) * 0.25;
    return threatB - threatA;
  })[0];
}

export function laneOpponent(data: GameData, game: PlayingGame, role: BuildMode, oppOverride: string | null = null): LivePlayer | null {
  if (oppOverride) {
    const manual = game.enemies.find((e) => playerKey(e) === oppOverride);
    if (manual) return manual;
  }
  if (role === 'ARAM') return aramPriorityEnemy(game);
  const byPos = game.enemies.find((e) => e.position === role);
  if (byPos) return byPos;
  return game.enemies.find((e) => data.champ(e.championId)?.positions.includes(role)) || null;
}

function hiddenFinished(data: GameData, game: PlayingGame, build: Build): number | undefined {
  const hidden = game.me.hiddenBoots;
  if (!hidden || !hidden.finished) return undefined;
  if (hidden.id !== null && isFinishedBoots(data.db, hidden.id)) return hidden.id;
  return build.boots ? build.boots.id : undefined;
}

function collectRecipeIds(data: GameData, itemId: number, out = new Set<number>()): Set<number> {
  const info = data.item(itemId);
  if (!info || !info.from.length) return out;
  for (const childId of info.from) {
    if (!out.has(childId)) {
      out.add(childId);
      collectRecipeIds(data, childId, out);
    }
  }
  return out;
}

function isExcludedStrayComponent(id: number, info: Item): boolean {
  if (id === 1001 || id === 2422) return true;
  if (info.tags?.includes('Boots') || ['boots', 'boots-upgrade'].includes(info.category)) return true;
  if (info.features.flags.grievous || info.features.flags.cleanse) return true;
  return ANTI_HEAL_COMPONENTS.has(id) || UTILITY_COMPONENTS.has(id);
}

interface ComponentMatch {
  matchedGold: number;
  matchedCount: number;
  specificGold: number;
  hasSpecificEpic: boolean;
  matchedIds: Set<number>;
}

// Evaluates how much of the player's owned base/epic component multiset actually builds into `targetId`,
// consuming each owned component at most once and distinguishing specific epics from generic basics.
function matchComponentMultiset(data: GameData, targetId: number, ownedComponents: number[]): ComponentMatch {
  const result: ComponentMatch = {
    matchedGold: 0,
    matchedCount: 0,
    specificGold: 0,
    hasSpecificEpic: false,
    matchedIds: new Set<number>(),
  };
  if (!ownedComponents.length || !data.item(targetId)) return result;
  const pool = [...ownedComponents];
  const take = (id: number) => {
    const idx = pool.indexOf(id);
    if (idx === -1) return false;
    pool.splice(idx, 1);
    return true;
  };
  const walk = (id: number, isRoot: boolean) => {
    const info = data.item(id);
    if (!info) return;
    if (!isRoot && take(id)) {
      const cost = info.gold.total || 0;
      const isSpecific = info.category === 'epic' || (info.into?.length || 0) <= 6;
      result.matchedGold += cost;
      result.matchedCount += 1;
      result.matchedIds.add(id);
      if (isSpecific) {
        result.specificGold += cost;
        if (info.category === 'epic' && cost >= 800) result.hasSpecificEpic = true;
      }
      return;
    }
    for (const childId of info.from || []) walk(childId, false);
  };
  walk(targetId, true);
  return result;
}

function topStatsOf(item: Item | null | undefined): string[] {
  if (!item) return [];
  return [...new Set(Object.keys(item.features.stats || {}).map((s) => (s === 'magicPenFlat' ? 'magicPen' : s)))].slice(0, 3);
}

// Reuses the engine's canonical purchase planner so subcomponent discounts, ALIASES (2422 -> 1001),
// unfinished hidden boots, whole-item buy thresholds, and part costs match everywhere.
function planNextStep(
  data: GameData,
  targetId: number,
  ownedIds: number[],
  gold: number,
  hiddenBoots: { id: number | null; finished: boolean } | null | undefined,
  isBootsTarget: boolean,
  existingReasons?: TextKey[],
): NextPurchase | null {
  if (!data.item(targetId)) return null;
  const hiddenPart = isBootsTarget && hiddenBoots && !hiddenBoots.finished && hiddenBoots.id !== null ? [hiddenBoots.id] : [];
  const plan = planItem(data.db, targetId, [...ownedIds, ...hiddenPart]);
  const buy = buyNow(plan, gold);
  return {
    id: targetId,
    cost: plan.cost,
    buy: buy ? { id: buy.id, cost: buy.cost } : null,
    parts: plan.children.map((c) => ({ id: c.id, owned: c.owned, cost: c.cost })),
    reasons: existingReasons || [{ key: 'live.adaptedToPurchases' }],
  };
}

// Adapts the recommended build when the player buys off-build legendary items, builds toward a
// specific item with multiple components, or manually pins a next item.
export function adaptBuildToPurchases(
  data: GameData,
  game: PlayingGame,
  baseBuild: Build,
  baseFullIds: number[],
  ownedAll: number[],
  pinnedItemId: number | null = null,
) {
  let adapted = false;
  let fullIds = [...baseFullIds];
  const build: Build = {
    ...baseBuild,
    core: baseBuild.core.map((c) => ({ ...c })),
    full: [...baseBuild.full],
    order: [...baseFullIds],
    situational: [...baseBuild.situational],
  };

  const ownedSet = new Set(ownedAll);
  const isAram = baseBuild.role === 'ARAM' || isAramGame(game);
  const isBootSlotItem = (id: number) => isFinishedBoots(data.db, id) || (baseBuild.boots ? id === baseBuild.boots.id : false);
  const maxOrderSlots = Math.max(baseFullIds.length, game.me.hiddenBoots ? (baseBuild.boots ? 7 : 6) : 6);

  const promoteTarget = (targetId: number, reasons?: TextKey[]) => {
    adapted = true;
    const withoutTarget = fullIds.filter((id) => id !== targetId);
    const boughtInOrder = withoutTarget.filter((id) => ownedSet.has(id));
    const pendingInOrder = withoutTarget.filter((id) => !ownedSet.has(id));
    while (boughtInOrder.length + 1 + pendingInOrder.length > maxOrderSlots && pendingInOrder.length > 0) {
      const dropIdx = [...pendingInOrder].reverse().findIndex((id) => !isBootSlotItem(id));
      if (dropIdx === -1) break;
      pendingInOrder.splice(pendingInOrder.length - 1 - dropIdx, 1);
    }
    fullIds = [...boughtInOrder, targetId, ...pendingInOrder];
    build.next = planNextStep(
      data,
      targetId,
      ownedAll,
      game.me.gold,
      game.me.hiddenBoots,
      isBootSlotItem(targetId),
      reasons,
    );
  };

  // 1. Off-build finished legendary items already bought by the player replace unbought tail slots.
  const offBuildLegendaries = ownedAll.filter((id) => {
    if (fullIds.includes(id)) return false;
    const info = data.item(id);
    return !!info && info.category === 'legendary';
  });

  if (offBuildLegendaries.length > 0) {
    adapted = true;
    for (const boughtId of offBuildLegendaries) {
      build.situational = build.situational.filter((s) => s.id !== boughtId);
      let replaceIdx = -1;
      for (let i = fullIds.length - 1; i >= 0; i--) {
        const candidateId = fullIds[i];
        if (!ownedSet.has(candidateId) && !isBootSlotItem(candidateId)) {
          replaceIdx = i;
          break;
        }
      }
      if (replaceIdx !== -1) {
        fullIds[replaceIdx] = boughtId;
      } else if (!fullIds.includes(boughtId)) {
        fullIds.push(boughtId);
      }
    }
    const boughtInOrder = fullIds.filter((id) => ownedSet.has(id));
    const pendingInOrder = fullIds.filter((id) => !ownedSet.has(id));
    fullIds = [...boughtInOrder, ...pendingInOrder];
    build.order = [...fullIds];
  }

  // 1b. If the user explicitly pinned a next item and doesn't own it yet, honor the pin immediately.
  if (pinnedItemId && !ownedSet.has(pinnedItemId) && data.item(pinnedItemId)) {
    build.situational = build.situational.filter((s) => s.id !== pinnedItemId);
    promoteTarget(pinnedItemId, [{ key: 'live.pinnedItem' }]);
  } else {
    // 2. Full-inventory multiset component-to-completed-item detection with specificity, style/meta
    // affinity, and hysteresis so generic basics (Long Sword, Ruby Crystal) don't cause false pivots.
    const unboughtOrder = fullIds.filter((id) => !ownedSet.has(id));
    const currentNextId = build.next && !ownedSet.has(build.next.id) ? build.next.id : unboughtOrder[0];
    const currentNextInfo = currentNextId ? data.item(currentNextId) || null : null;
    const currentNextTree = currentNextId ? collectRecipeIds(data, currentNextId) : new Set<number>();

    const ownedComponents = ownedAll.filter((id) => {
      const info = data.item(id);
      return !!info && ['epic', 'component'].includes(info.category) && !isExcludedStrayComponent(id, info);
    });
    const strayComponents = ownedComponents.filter((id) => !currentNextTree.has(id));
    const currentMatch = currentNextId
      ? matchComponentMultiset(data, currentNextId, ownedComponents)
      : { matchedGold: 0, matchedCount: 0, specificGold: 0, hasSpecificEpic: false, matchedIds: new Set<number>() };

    const scoreMatch = (m: ComponentMatch) => m.matchedGold + m.specificGold * 0.45 + (m.hasSpecificEpic ? 450 : 0) + m.matchedCount * 60;

    let targetId: number | null = null;

    if (ownedComponents.length > 0) {
      // 2a. Check pending items already inside the build order (with hysteresis if currentNext already matches well).
      let bestOrder: { id: number; match: ComponentMatch; score: number } | null = null;
      for (const id of unboughtOrder) {
        if (id === currentNextId) continue;
        const m = matchComponentMultiset(data, id, ownedComponents);
        if (m.matchedCount === 0) continue;
        const s = scoreMatch(m);
        if (!bestOrder || s > bestOrder.score) bestOrder = { id, match: m, score: s };
      }

      if (bestOrder) {
        const coversStray = strayComponents.some((cid) => bestOrder!.match.matchedIds.has(cid));
        const goldLead = bestOrder.match.matchedGold - currentMatch.matchedGold;
        const strongOverlap = bestOrder.match.hasSpecificEpic || bestOrder.match.matchedCount >= 2 || goldLead >= HYSTERESIS_GOLD_GAP;
        if ((coversStray && bestOrder.match.matchedGold >= currentMatch.matchedGold) || (goldLead >= HYSTERESIS_GOLD_GAP && strongOverlap)) {
          targetId = bestOrder.id;
        }
      }

      // 2b. Check situational items if a stray component isn't covered by the build order.
      if (!targetId && strayComponents.length > 0) {
        let bestSit: { id: number; match: ComponentMatch; score: number } | null = null;
        for (const s of build.situational) {
          const m = matchComponentMultiset(data, s.id, ownedComponents);
          if (!strayComponents.some((cid) => m.matchedIds.has(cid))) continue;
          const sc = scoreMatch(m);
          if (!bestSit || sc > bestSit.score) bestSit = { id: s.id, match: m, score: sc };
        }
        if (bestSit) {
          targetId = bestSit.id;
          build.situational = build.situational.filter((s) => s.id !== targetId);
        }
      }

      // 2c. Database legendary fallback scored by real gold invested + component specificity +
      // champion style & reference stat affinity + high-elo meta popularity.
      if (!targetId && strayComponents.length > 0) {
        const ownedLegendaries: Item[] = ownedAll
          .map((id) => data.db.itemById[id])
          .filter((it): it is Item => !!it && it.category === 'legendary');
        const plannedLegendaries: Item[] = fullIds
          .filter((id) => id !== currentNextId)
          .map((id) => data.db.itemById[id])
          .filter((it): it is Item => !!it && it.category === 'legendary');
        const conflictItems = [...new Map<number, Item>([...ownedLegendaries, ...plannedLegendaries].map((it) => [it.id, it])).values()];

        const straySet = new Set(strayComponents);
        const candidates = data.db.items.filter((it) => {
          if (it.category !== 'legendary' || ownedSet.has(it.id)) return false;
          if (!isItemAvailable(it, isAram) || conflicts(it, conflictItems)) return false;
          const tree = collectRecipeIds(data, it.id);
          return [...straySet].some((cid) => tree.has(cid));
        });

        if (candidates.length > 0) {
          const refItem = (currentNextInfo && !isBootSlotItem(currentNextInfo.id)
            ? currentNextInfo
            : fullIds.map((id) => data.item(id)).find((it) => !!it && !isBootSlotItem(it.id))) || null;
          const refStats = refItem?.features.stats || {};
          const styleWeights = WEIGHTS[baseBuild.style] || {};
          const metaRole = getMetaRoleBuild(data.db, baseBuild.championId, baseBuild.role);
          const metaPickById = new Map<number, number>();
          if (metaRole) {
            for (const m of metaRole.coreItems) metaPickById.set(m.id, m.pickRate);
          }

          candidates.sort((a, b) => {
            const evalCandidate = (it: Item) => {
              const m = matchComponentMultiset(data, it.id, ownedComponents);
              const statKeys = Object.keys(it.features.stats || {});
              const statAffinity = statKeys.length
                ? statKeys.reduce((acc, k) => {
                  const refHit = refStats[k] ? 2.4 : 0.4;
                  const styleFit = styleWeights[k] ? styleWeights[k] * 0.45 : 0;
                  return acc + refHit + styleFit;
                }, 0) / statKeys.length
                : 0;
              const metaBonus = (metaPickById.get(it.id) || 0) * 6;
              return m.matchedGold * 0.008 + m.specificGold * 0.004 + (m.hasSpecificEpic ? 2.5 : 0) + statAffinity + metaBonus;
            };
            return evalCandidate(b) - evalCandidate(a);
          });
          targetId = candidates[0].id;
        }
      }
    }

    if (targetId && targetId !== currentNextId) {
      promoteTarget(targetId);
    } else if (adapted || (build.next && baseBuild.boots && build.next.id === baseBuild.boots.id && !fullIds.includes(build.next.id))) {
      const nextPending = fullIds.find((id) => !ownedSet.has(id));
      if (nextPending) {
        build.next = planNextStep(
          data,
          nextPending,
          ownedAll,
          game.me.gold,
          game.me.hiddenBoots,
          isBootSlotItem(nextPending),
          build.next && build.next.id === nextPending ? build.next.reasons : undefined,
        );
      } else {
        build.next = null;
      }
    }
  }

  build.order = [...fullIds];
  if (adapted) {
    const nonBootsIds = fullIds.filter((id) => !isBootSlotItem(id));
    build.full = nonBootsIds.slice(0, game.me.hiddenBoots ? 6 : 5);
    const coreById = new Map(baseBuild.core.map((c) => [c.id, c]));
    const sitById = new Map(baseBuild.situational.map((s) => [s.id, s]));
    build.core = nonBootsIds.slice(0, 3).map((id): BuildItem => {
      const existing = coreById.get(id);
      if (existing) return { ...existing, owned: ownedSet.has(id) };
      const fromSit = sitById.get(id);
      return {
        id,
        stats: topStatsOf(data.item(id)),
        owned: ownedSet.has(id),
        reasons: fromSit ? fromSit.reasons : [{ key: 'live.adaptedToPurchases' }],
      };
    });
  }

  return { build, fullIds, adapted };
}

export async function buildForGame(
  builds: BuildService,
  data: GameData,
  game: PlayingGame,
  oppOverride: string | null = null,
  focusOverride: BuildFocus | null = null,
  pinnedItemId: number | null = null,
): Promise<GameBuild> {
  const role = myRole(data, game);
  const opp = laneOpponent(data, game, role, oppOverride);
  const owned = bought(data, game.me.items);
  const key = playerKey;
  const momentum = liveMomentum(game);
  const rawBuild = await builds.build({
    championId: game.me.championId || '',
    enemyId: opp ? opp.championId : null,
    enemyIds: game.enemies.map((e) => e.championId),
    role,
    enemyItems: Object.fromEntries(game.enemies.map((e) => [key(e), bought(data, e.items)])),
    enemyStats: Object.fromEntries(game.enemies.map((e) => [key(e), e.scores || {}])),
    enemyLevels: Object.fromEntries(game.enemies.map((e) => [key(e), e.level])),
    allyItems: Object.fromEntries(game.allies.filter((a) => a.name !== game.me.name).map((a) => [key(a), bought(data, a.items)])),
    ownedItems: game.me.items,
    hiddenBoots: game.me.hiddenBoots || null,
    gold: game.me.gold,
    focus: focusOverride,
    momentum: momentum.state,
  });
  const ownedBoots = owned.find((id) => isFinishedBoots(data.db, id)) ?? hiddenFinished(data, game, rawBuild);
  const ownedAll = ownedBoots && !owned.includes(ownedBoots) ? [...owned, ownedBoots] : owned;
  const baseFullIds = rawBuild.order.map((id) => (rawBuild.boots && id === rawBuild.boots.id && ownedBoots ? ownedBoots : id));
  const { build, fullIds, adapted } = adaptBuildToPurchases(data, game, rawBuild, baseFullIds, ownedAll, pinnedItemId);

  return { role, opp, owned: ownedAll, build, fullIds, adapted, momentum, pinnedItemId };
}

export const buildInputs = (g: PlayingGame) => [g.me.items, g.me.hiddenBoots, g.enemies.map((e) => [e.items, e.level, e.scores]), g.allies.map((a) => a.items)];
export const csPerMin = (cs: number | undefined, game: PlayingGame) => ((cs || 0) / Math.max(1, game.gameTime / 60)).toFixed(1);
export const nextSkill = (build: Build, game: PlayingGame) => nextSkillOf(build, game.me.level, game.me.abilities);
