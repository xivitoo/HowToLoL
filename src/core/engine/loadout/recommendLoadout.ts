// Rune page, summoner spells and skill order for a champion class and the enemy threats,
// blended with high-elo meta statistics when available.
import type { Champion, Db, MetaRoleBuild, MetaRuneStat, MetaSpellStat } from '../../data/types.ts';
import { ALGO_WEIGHT, bayesianWinRate, getMetaRoleBuild, META_MIN_GAMES, META_WEIGHT } from '../builds/itemScoring.ts';
import type { BuildClass, Loadout, RecommendedRunes, RunePage, Threats } from '../types.ts';
import { tune } from './presets.ts';
import { resolveRunes } from './runePages.ts';
import { pickSpells, skillOrder } from './skills.ts';

export interface LoadoutRequest {
  champ: Champion;
  cls: BuildClass;
  role: string | null;
  laner: Champion | null;
  threats: Threats;
  metaRole?: MetaRoleBuild | null;
}

const FLASH_ID = 4;
const TENACITY_SHARD = 5013;
const SITUATIONAL_SPELL_REASONS = new Set(['loadout.cleanse', 'loadout.exhaust', 'loadout.barrier']);

function isValidRunePage(db: Db, page: RunePage): boolean {
  if (page.selectedPerkIds.length !== 9 || page.primaryStyleId === page.subStyleId) return false;
  const primary = db.runes.trees.find((t) => t.id === page.primaryStyleId);
  const sub = db.runes.trees.find((t) => t.id === page.subStyleId);
  if (!primary || !sub || primary.slots.length < 4) return false;
  const primaryIds = page.selectedPerkIds.slice(0, 4);
  for (let row = 0; row < 4; row++) {
    if (!primary.slots[row]?.some((r) => r.id === primaryIds[row])) return false;
  }
  const subIds = page.selectedPerkIds.slice(4, 6);
  const matchedRows = new Set<number>();
  for (const id of subIds) {
    const rowIdx = sub.slots.findIndex((row, idx) => idx > 0 && !matchedRows.has(idx) && row.some((r) => r.id === id));
    if (rowIdx <= 0) return false;
    matchedRows.add(rowIdx);
  }
  if (new Set(page.selectedPerkIds.slice(0, 6)).size !== 6) return false;
  const shardSet = new Set(db.runes.shards.map((s) => s.id));
  return page.selectedPerkIds.slice(6).every((id) => shardSet.has(id));
}

function metaRuneScore(r: MetaRuneStat, roleGames: number, roleWinRate: number): number {
  const bayes = bayesianWinRate(r.wins, r.games, roleWinRate || 0.5, 8);
  const share = Math.min(1, r.games / Math.max(1, roleGames * 0.35));
  return 0.55 + 0.38 * share + Math.max(-0.15, Math.min(0.25, (bayes - (roleWinRate || 0.5)) * 2));
}

function blendRunes(
  db: Db,
  algoRunes: RunePage | null,
  algoReasons: string[],
  threats: Threats,
  metaRole: MetaRoleBuild | null,
): RecommendedRunes | null {
  if (!algoRunes) return null;
  if (!metaRole || metaRole.games < META_MIN_GAMES || !metaRole.runes.length) {
    return { ...algoRunes, reasons: algoReasons };
  }
  const valid = metaRole.runes
    .filter((r) => r.games >= 3 && isValidRunePage(db, r))
    .map((r) => {
      const sameKeystone = r.selectedPerkIds[0] === algoRunes.selectedPerkIds[0];
      const sameTrees = r.primaryStyleId === algoRunes.primaryStyleId && r.subStyleId === algoRunes.subStyleId;
      const algoAffinity = sameKeystone && sameTrees
        ? 1.0
        : (sameKeystone ? 0.85 : (r.subStyleId === algoRunes.subStyleId ? 0.65 : (r.primaryStyleId === algoRunes.primaryStyleId ? 0.55 : 0.3)));
      const mScore = metaRuneScore(r, metaRole.games, metaRole.winRate);
      return { r, score: ALGO_WEIGHT * algoAffinity + META_WEIGHT * mScore };
    })
    .sort((a, b) => b.score - a.score);

  if (!valid.length) return { ...algoRunes, reasons: algoReasons };

  const algoMatch = metaRole.runes.find((r) =>
    r.primaryStyleId === algoRunes.primaryStyleId && r.selectedPerkIds[0] === algoRunes.selectedPerkIds[0],
  );
  const algoMetaScore = algoMatch ? metaRuneScore(algoMatch, metaRole.games, metaRole.winRate) : 0.3;
  const algoTotal = ALGO_WEIGHT * 1.0 + META_WEIGHT * algoMetaScore;
  if (valid[0].score < algoTotal && valid[0].r.games / metaRole.games < 0.12) {
    return { ...algoRunes, reasons: algoReasons };
  }

  const best = valid[0].r;
  const perks = [...best.selectedPerkIds];
  // Keep matchup-adapted stat shards (offensive/flex/defensive) from the algorithmic tune.
  if (algoRunes.selectedPerkIds.length === 9 && perks.length === 9) {
    perks[6] = algoRunes.selectedPerkIds[6];
    perks[7] = algoRunes.selectedPerkIds[7];
    perks[8] = algoRunes.selectedPerkIds[8];
  }
  const reasons = [...algoReasons];
  if (!reasons.includes('reason.metaCore')) reasons.unshift('reason.metaCore');

  // Preserve anti-CC tenacity shard adaptation under heavy enemy crowd control.
  if (threats.cc >= 1.8 && db.runes.shards.some((s) => s.id === TENACITY_SHARD)) {
    perks[8] = TENACITY_SHARD;
    if (!reasons.includes('loadout.tenacity')) reasons.push('loadout.tenacity');
  }

  return {
    primaryStyleId: best.primaryStyleId,
    subStyleId: best.subStyleId,
    selectedPerkIds: perks,
    reasons,
  };
}

function blendSpells(
  db: Db,
  role: string | null,
  algoIds: number[],
  algoReason: string,
  metaRole: MetaRoleBuild | null,
): { ids: number[]; reason: string } {
  if (!metaRole || metaRole.games < META_MIN_GAMES || !metaRole.spells.length || algoIds.length < 2) {
    return { ids: algoIds, reason: algoReason };
  }
  const byId = Object.fromEntries(db.summoners.map((s) => [s.id, s]));
  const smiteId = db.summoners.find((s) => s.key === 'SummonerSmite')?.id ?? null;
  const algoPairKey = [...algoIds].sort((a, b) => a - b).join(',');
  const isSituationalSpell = SITUATIONAL_SPELL_REASONS.has(algoReason);

  const isAram = role === 'ARAM';
  const valid = metaRole.spells.filter((s: MetaSpellStat) => {
    if (s.games < 3 || s.ids.length !== 2 || s.ids[0] === s.ids[1]) return false;
    if (!s.ids.every((id) => !!byId[id] && (isAram || !byId[id].aramOnly))) return false;
    if (role === 'JUNGLE' && smiteId !== null && !s.ids.includes(smiteId)) return false;
    if (isAram && smiteId !== null && s.ids.includes(smiteId)) return false;
    return true;
  });
  if (!valid.length) return { ids: algoIds, reason: algoReason };

  const scored = valid.map((s) => {
    const pairKey = [...s.ids].sort((a, b) => a - b).join(',');
    const matchesAlgo = pairKey === algoPairKey;
    const bayes = bayesianWinRate(s.wins, s.games, metaRole.winRate || 0.5, 8);
    const share = Math.min(1, s.games / Math.max(1, metaRole.games * 0.5));
    const mScore = 0.15 + 0.75 * share + Math.max(-0.1, Math.min(0.2, (bayes - (metaRole.winRate || 0.5)) * 2));
    const aScore = isSituationalSpell
      ? (matchesAlgo ? 1.35 : 0.25)
      : (matchesAlgo ? 0.75 : 0.35);
    return { s, matchesAlgo, score: ALGO_WEIGHT * aScore + META_WEIGHT * mScore };
  }).sort((a, b) => b.score - a.score);

  const chosen = scored[0];
  if (isSituationalSpell && !chosen.matchesAlgo && chosen.score < 0.72) {
    return { ids: algoIds, reason: algoReason };
  }
  const ordered = chosen.s.ids.includes(FLASH_ID)
    ? [FLASH_ID, ...chosen.s.ids.filter((id) => id !== FLASH_ID)]
    : [...chosen.s.ids];
  return {
    ids: ordered,
    reason: chosen.matchesAlgo ? algoReason : 'reason.metaCore',
  };
}

export function recommendLoadout(db: Db, { champ, cls, role, laner, threats, metaRole }: LoadoutRequest): Loadout {
  const effectiveMeta = metaRole !== undefined ? metaRole : getMetaRoleBuild(db, champ.id, role);
  const isAram = role === 'ARAM';
  const classRole = isAram ? (champ.positions[0] || 'MIDDLE') : role;
  const spellRole = isAram ? 'ARAM' : role;
  const { p, reasons } = tune(cls, classRole, laner, threats, champ);
  const algoRunes = db.runes.trees.length ? resolveRunes(db, p) : null;
  const algoSpells = pickSpells(cls, spellRole, laner, threats);
  const byKey = Object.fromEntries(db.summoners.map((s) => [s.key, s]));
  const algoSpellIds = algoSpells.spells.map((k) => (byKey[k] ? byKey[k].id : null)).filter((id): id is number => id !== null);

  return {
    runes: blendRunes(db, algoRunes, reasons, threats, effectiveMeta),
    spells: blendSpells(db, role, algoSpellIds, algoSpells.reason, effectiveMeta),
    skills: skillOrder(champ, cls, classRole),
  };
}
