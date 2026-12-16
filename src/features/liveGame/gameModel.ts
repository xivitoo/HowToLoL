// In-game helpers shared by the Match view and the widget: who the lane opponent is and the
// build adapted to the live match and the player's actual off-build purchases.
import type { BuildMode } from '../../core/data/types.ts';
import { isFinishedBoots } from '../../core/engine/live/purchases.ts';
import { nextSkill as nextSkillOf } from '../../core/engine/live/nextSkill.ts';
import type { Build } from '../../core/engine/types.ts';
import type { LivePlayer, PlayingGame } from '../../core/live/types.ts';
import type { BuildService } from '../builds/index.ts';
import type { GameData } from '../database/index.ts';

const PORO_SNAX_ID = 2052;

export interface GameBuild {
  role: BuildMode;
  opp: LivePlayer | null;
  owned: number[];
  build: Build;
  // The buy order with the boots and off-build finished items the player actually bought.
  fullIds: number[];
  adapted: boolean;
}

interface RawItemInfo {
  id: number;
  category: string;
  gold: { total: number };
  from?: number[];
  into?: number[];
  stats?: Record<string, number>;
}

export const isPlaying = (game: { me: unknown } | null | undefined): game is PlayingGame => !!game && !!game.me;

export const playerKey = (p: Pick<LivePlayer, 'name' | 'championId'>) => p.name || p.championId;

export const bought = (data: GameData, ids: number[]) => ids.filter((id) => {
  if (id === PORO_SNAX_ID) return false;
  const it = data.item(id);
  return !!it && !['consumable', 'trinket'].includes(it.category);
});

export const needsStarters = (data: GameData, game: PlayingGame) => !game.me.items.some((id) => {
  if (id === PORO_SNAX_ID) return false;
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

function itemInfo(data: GameData, id: number): RawItemInfo | null {
  const it = data.item(id) as unknown as RawItemInfo | undefined;
  return it || null;
}

function allDatabaseItems(data: GameData): RawItemInfo[] {
  const raw = (data.db as unknown as { items?: RawItemInfo[] | Record<string, RawItemInfo> })?.items;
  if (!raw) return [];
  return Array.isArray(raw) ? raw : Object.values(raw);
}

function collectRecipeIds(data: GameData, itemId: number, out = new Set<number>()): Set<number> {
  const info = itemInfo(data, itemId);
  if (!info || !info.from) return out;
  for (const childId of info.from) {
    if (!out.has(childId)) {
      out.add(childId);
      collectRecipeIds(data, childId, out);
    }
  }
  return out;
}

// Computes the remaining gold cost, direct recipe parts, and immediate affordable sub-component for a target item.
function resolveNextStep(
  data: GameData,
  targetId: number,
  ownedIds: number[],
  gold: number,
  existingReasons?: Build['next'] extends infer T ? T extends { reasons?: infer R } ? R : never : never,
) {
  const target = itemInfo(data, targetId);
  if (!target) return null;
  const bag = [...ownedIds];
  let discount = 0;
  const missingParts: RawItemInfo[] = [];

  const collectMissing = (id: number) => {
    const idx = bag.indexOf(id);
    if (idx !== -1) {
      bag.splice(idx, 1);
      discount += itemInfo(data, id)?.gold.total || 0;
      return;
    }
    const info = itemInfo(data, id);
    if (!info) return;
    if (id !== targetId) missingParts.push(info);
    if (info.from && info.from.length) {
      for (const child of info.from) collectMissing(child);
    }
  };

  collectMissing(targetId);
  const partsBag = [...ownedIds];
  const parts = (target.from || []).map((partId) => {
    const idx = partsBag.indexOf(partId);
    if (idx !== -1) {
      partsBag.splice(idx, 1);
      return { id: partId, owned: true };
    }
    return { id: partId, owned: false };
  });
  const remainingCost = Math.max(0, target.gold.total - discount);
  const affordableParts = missingParts
    .filter((p) => p.gold.total <= gold)
    .sort((a, b) => b.gold.total - a.gold.total);
  const bestPart = affordableParts[0];

  return {
    id: targetId,
    cost: remainingCost,
    parts,
    buy: bestPart ? { id: bestPart.id, cost: bestPart.gold.total } : undefined,
    reasons: existingReasons || [{ key: 'live.adaptedToPurchases' }],
  };
}

// Adapts the recommended build when the player buys off-build legendary items or components.
function adaptBuildToPurchases(data: GameData, game: PlayingGame, baseBuild: Build, baseFullIds: number[], ownedAll: number[]) {
  let adapted = false;
  let fullIds = [...baseFullIds];
  let build: Build = {
    ...baseBuild,
    order: [...baseBuild.order],
    situational: [...baseBuild.situational],
  };

  const ownedSet = new Set(ownedAll);

  // 1. Off-build finished legendary items already bought by the player replace unbought tail slots.
  const offBuildLegendaries = ownedAll.filter((id) => {
    if (fullIds.includes(id)) return false;
    const info = itemInfo(data, id);
    return !!info && info.category === 'legendary';
  });

  if (offBuildLegendaries.length > 0) {
    adapted = true;
    for (const boughtId of offBuildLegendaries) {
      build.situational = build.situational.filter((s) => s.id !== boughtId);
      // Replace the last unbought non-boots item in the build so total slots stay at 6.
      let replaceIdx = -1;
      for (let i = fullIds.length - 1; i >= 0; i--) {
        const candidateId = fullIds[i];
        if (!ownedSet.has(candidateId) && !isFinishedBoots(data.db, candidateId)) {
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
  const currentNextInfo = currentNextId ? itemInfo(data, currentNextId) : null;
  const currentNextTree = currentNextId ? collectRecipeIds(data, currentNextId) : new Set<number>();

  const strayComponents = ownedAll.filter((id) => {
    const info = itemInfo(data, id);
    if (!info || !['epic', 'component'].includes(info.category)) return false;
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
      const compInfo = itemInfo(data, compId);
      const candidates = (compInfo?.into || [])
        .map((id) => itemInfo(data, id))
        .filter((it): it is RawItemInfo => !!it && it.category === 'legendary' && !ownedSet.has(it.id));
      if (!candidates.length) {
        const dbMatches = allDatabaseItems(data).filter(
          (it) => it.category === 'legendary' && !ownedSet.has(it.id) && collectRecipeIds(data, it.id).has(compId),
        );
        candidates.push(...dbMatches);
      }
      if (candidates.length > 0) {
        // Prefer an item sharing stats with the champion's current build.
        const refStats = currentNextInfo?.stats || {};
        candidates.sort((a, b) => {
          const score = (it: RawItemInfo) =>
            Object.keys(it.stats || {}).reduce((acc, k) => acc + (refStats[k] ? 2 : 1), 0);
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
      // Keep total build capped at 6 slots by dropping the last unbought non-boots item if needed.
      while (boughtInOrder.length + 1 + pendingInOrder.length > 6 && pendingInOrder.length > 0) {
        const dropIdx = [...pendingInOrder].reverse().findIndex((id) => !isFinishedBoots(data.db, id));
        if (dropIdx === -1) break;
        pendingInOrder.splice(pendingInOrder.length - 1 - dropIdx, 1);
      }
      fullIds = [...boughtInOrder, targetId, ...pendingInOrder];
      build.order = [...fullIds];
      const nextStep = resolveNextStep(data, targetId, ownedAll, game.me.gold);
      if (nextStep) build.next = nextStep as Build['next'];
    }
  } else if (adapted || (build.next && baseBuild.boots && build.next.id === baseBuild.boots.id && !fullIds.includes(build.next.id))) {
    const nextPending = fullIds.find((id) => !ownedSet.has(id));
    if (nextPending) {
      const nextStep = resolveNextStep(
        data,
        nextPending,
        ownedAll,
        game.me.gold,
        build.next && build.next.id === nextPending ? build.next.reasons : undefined,
      );
      if (nextStep) build.next = nextStep as Build['next'];
    } else {
      build.next = null;
    }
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