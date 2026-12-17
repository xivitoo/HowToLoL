// In-game helpers shared by the Match view and the widget: who the lane opponent is and the
// build adapted to the live match and the player's actual off-build purchases.
import type { BuildMode, Item } from '../../core/data/types.ts';
import { conflicts } from '../../core/engine/builds/itemScoring.ts';
import { isItemAvailable } from '../../core/engine/builds/recommendBuild.ts';
import { buyNow, isFinishedBoots, planItem, UNLISTED_BOOTS } from '../../core/engine/live/purchases.ts';
import { nextSkill as nextSkillOf } from '../../core/engine/live/nextSkill.ts';
import type { Build, BuildItem, NextPurchase } from '../../core/engine/types.ts';
import type { LivePlayer, PlayingGame } from '../../core/live/types.ts';
import type { TextKey } from '../../core/shared/json.ts';
import type { BuildService } from '../builds/index.ts';
import type { GameData } from '../database/index.ts';

const PORO_SNAX_ID = 2052;
const ANTI_HEAL_COMPONENTS = new Set([3123, 3916, 3076]);
const UTILITY_COMPONENTS = new Set([3140]);

export interface GameBuild {
  role: BuildMode;
  opp: LivePlayer | null;
  owned: number[];
  build: Build;
  // The buy order with the boots and off-build finished items the player actually bought.
  fullIds: number[];
  adapted: boolean;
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

// Adapts the recommended build when the player buys off-build legendary items or components.
export function adaptBuildToPurchases(data: GameData, game: PlayingGame, baseBuild: Build, baseFullIds: number[], ownedAll: number[]) {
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
      // Replace the last unbought non-boots item in the build so total slots stay within maxOrderSlots.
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
    // Keep bought items ordered before remaining unbought items.
    const boughtInOrder = fullIds.filter((id) => ownedSet.has(id));
    const pendingInOrder = fullIds.filter((id) => !ownedSet.has(id));
    fullIds = [...boughtInOrder, ...pendingInOrder];
    build.order = [...fullIds];
  }

  // 2. If the player bought an epic/basic component not used anywhere in the current next item's recipe tree,
  // pivot to the matching item in the build, situational pool, or database that builds from that component.
  const unboughtOrder = fullIds.filter((id) => !ownedSet.has(id));
  const currentNextId = build.next && !ownedSet.has(build.next.id) ? build.next.id : unboughtOrder[0];
  const currentNextInfo = currentNextId ? data.item(currentNextId) || null : null;
  const currentNextTree = currentNextId ? collectRecipeIds(data, currentNextId) : new Set<number>();

  const strayComponents = ownedAll.filter((id) => {
    const info = data.item(id);
    if (!info || !['epic', 'component'].includes(info.category)) return false;
    if (isExcludedStrayComponent(id, info)) return false;
    return !currentNextTree.has(id);
  });

  if (strayComponents.length > 0) {
    const compId = strayComponents[strayComponents.length - 1];
    // First check if another pending item in the build uses this component anywhere in its recipe tree.
    let targetId = unboughtOrder.find((id) => collectRecipeIds(data, id).has(compId));

    // Next check situational items.
    if (!targetId) {
      const sitMatch = build.situational.find((s) => collectRecipeIds(data, s.id).has(compId));
      if (sitMatch) {
        targetId = sitMatch.id;
        build.situational = build.situational.filter((s) => s.id !== targetId);
      }
    }

    // Finally check database legendary items that upgrade from this component and match build stats.
    if (!targetId) {
      const ownedLegendaries: Item[] = ownedAll
        .map((id) => data.db.itemById[id])
        .filter((it): it is Item => !!it && it.category === 'legendary');
      const plannedLegendaries: Item[] = fullIds
        .filter((id) => id !== currentNextId)
        .map((id) => data.db.itemById[id])
        .filter((it): it is Item => !!it && it.category === 'legendary');
      const conflictItems = [...new Map<number, Item>([...ownedLegendaries, ...plannedLegendaries].map((it) => [it.id, it])).values()];

      const compInfo = data.item(compId);
      const validCandidate = (it: Item | null | undefined): it is Item =>
        !!it
        && it.category === 'legendary'
        && !ownedSet.has(it.id)
        && isItemAvailable(it, isAram)
        && !conflicts(it, conflictItems);

      const candidates: Item[] = (compInfo?.into || [])
        .map((id) => data.db.itemById[id])
        .filter(validCandidate);
      if (!candidates.length) {
        const dbMatches = data.db.items.filter(
          (it) => validCandidate(it) && collectRecipeIds(data, it.id).has(compId),
        );
        candidates.push(...dbMatches);
      }
      if (candidates.length > 0) {
        const refItem = (currentNextInfo && !isBootSlotItem(currentNextInfo.id)
          ? currentNextInfo
          : fullIds.map((id) => data.item(id)).find((it) => !!it && !isBootSlotItem(it.id))) || null;
        const refStats = refItem?.features.stats || {};
        candidates.sort((a, b) => {
          const score = (it: Item) =>
            Object.keys(it.features.stats || {}).reduce((acc, k) => acc + (refStats[k] ? 2 : 1), 0);
          return score(b) - score(a);
        });
        targetId = candidates[0].id;
      }
    }

    if (targetId && targetId !== currentNextId) {
      adapted = true;
      const withoutTarget = fullIds.filter((id) => id !== targetId);
      const boughtInOrder = withoutTarget.filter((id) => ownedSet.has(id));
      const pendingInOrder = withoutTarget.filter((id) => !ownedSet.has(id));
      // Keep total build capped at maxOrderSlots (7 with hiddenBoots, else 6) by dropping the last unbought non-boots item.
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
      );
    }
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

  build.order = [...fullIds];
  if (adapted) {
    build.full = fullIds.filter((id) => !isBootSlotItem(id));
    const coreById = new Map<number, BuildItem>(baseBuild.core.map((c) => [c.id, c]));
    const sitById = new Map(baseBuild.situational.map((s) => [s.id, s]));
    build.core = build.full.slice(0, 3).map((id) => {
      const existing = coreById.get(id);
      if (existing) return { ...existing, owned: ownedSet.has(id) };
      const fromSit = sitById.get(id);
      const it = data.item(id);
      return {
        id,
        stats: topStatsOf(it),
        owned: ownedSet.has(id),
        reasons: fromSit ? fromSit.reasons : [{ key: 'live.adaptedToPurchases' }],
      };
    });
  }

  return { build, fullIds, adapted };
}

export async function buildForGame(builds: BuildService, data: GameData, game: PlayingGame, oppOverride: string | null = null): Promise<GameBuild> {
  const role = myRole(data, game);
  const opp = laneOpponent(data, game, role, oppOverride);
  const owned = bought(data, game.me.items);
  const key = (p: LivePlayer) => p.championId || '';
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
  });
  const ownedBoots = owned.find((id) => isFinishedBoots(data.db, id)) ?? hiddenFinished(data, game, rawBuild);
  const ownedAll = ownedBoots && !owned.includes(ownedBoots) ? [...owned, ownedBoots] : owned;
  const baseFullIds = rawBuild.order.map((id) => (rawBuild.boots && id === rawBuild.boots.id && ownedBoots ? ownedBoots : id));
  const { build, fullIds, adapted } = adaptBuildToPurchases(data, game, rawBuild, baseFullIds, ownedAll);

  return { role, opp, owned: ownedAll, build, fullIds, adapted };
}

export const nextSkill = (build: Build, game: PlayingGame) => nextSkillOf(build, game.me.level, game.me.abilities || null);

export const buildInputs = (game: PlayingGame) => [game.enemies.map((e) => [e.items, e.level, e.scores, e.position]), game.allies.map((a) => a.items)];

export const csPerMin = (cs: number | undefined, game: { gameTime: number }) => ((cs || 0) / Math.max(1, game.gameTime / 60)).toFixed(1);
