// Starting items and boots for a build class, optionally guided by high-elo meta stats.
import type { Champion, Db, Item, MetaRoleBuild } from '../../data/types.ts';
import type { Build, BuildClass, Threats } from '../types.ts';
import { bayesianWinRate, blendMetaScore, META_MIN_GAMES, metaBootValue } from './itemScoring.ts';

const MAGES: BuildClass[] = ['mage-burst', 'mage-battle', 'mage-artillery', 'enchanter'];

const BOOTS_REASON: Record<string, string> = {
  "Mercury's Treads": 'build.bootsMercury',
  'Plated Steelcaps': 'build.bootsSteelcaps',
  "Berserker's Greaves": 'build.bootsBerserker',
  "Sorcerer's Shoes": 'build.bootsSorcerer',
  'Ionian Boots of Lucidity': 'build.bootsLucidity',
};

function mainStarter(db: Db, cls: BuildClass, role: string | null, laner: Champion | null): Item | undefined {
  const byName = (n: string) => db.items.filter((i) => i.nameEn === n).sort((a, b) => a.id - b.id)[0];
  if (role === 'SUPPORT') return db.items.find((i) => i.category === 'support' && i.nameEn === 'World Atlas') || db.items.find((i) => i.category === 'support');
  if (role === 'JUNGLE') return byName(cls === 'tank' ? 'Mosstomper Seedling' : (cls === 'assassin-ad' ? 'Gustwalker Hatchling' : 'Scorchclaw Pup'));
  if (MAGES.includes(cls) || cls === 'ap-bruiser') return byName("Doran's Ring");
  if (cls === 'tank' || (cls === 'bruiser' && laner && laner.attackType === 'RANGED')) return byName("Doran's Shield");
  return byName("Doran's Blade");
}

function validMetaStarterIds(db: Db, ids: number[], role: string | null): number[] | null {
  if (!ids.length) return null;
  const resolved = ids.map((id) => db.itemById[id]).filter((it): it is Item => !!it && it.category !== 'trinket');
  if (resolved.length !== ids.length) return null;
  if (role === 'JUNGLE' && !resolved.some((i) => i.category === 'jungle')) return null;
  if (role === 'SUPPORT' && !resolved.some((i) => i.category === 'support')) return null;
  if (role !== 'JUNGLE' && role !== 'SUPPORT' && !resolved.some((i) => ['starter', 'component', 'epic'].includes(i.category) && i.gold.total <= 500)) {
    return null;
  }
  return resolved.map((i) => i.id);
}

export function pickStarters(
  db: Db,
  cls: BuildClass,
  role: string | null,
  laner: Champion | null,
  metaRole: MetaRoleBuild | null = null,
): Build['starters'] {
  const potion = db.items.filter((i) => i.nameEn === 'Health Potion').sort((a, b) => a.id - b.id)[0];
  const rangedPokeMatchup = cls === 'bruiser' && laner?.attackType === 'RANGED' && role !== 'JUNGLE' && role !== 'SUPPORT';
  if (!rangedPokeMatchup && metaRole && metaRole.games >= META_MIN_GAMES && metaRole.starters.length) {
    const prior = metaRole.winRate || 0.5;
    const valid = metaRole.starters
      .map((s) => ({ stat: s, ids: validMetaStarterIds(db, s.ids, role) }))
      .filter((x): x is { stat: (typeof metaRole.starters)[number]; ids: number[] } => !!x.ids && x.stat.games >= 3);
    if (valid.length) {
      valid.sort((a, b) => {
        const sa = bayesianWinRate(a.stat.wins, a.stat.games, prior, 8) + Math.min(0.4, a.stat.pickRate);
        const sb = bayesianWinRate(b.stat.wins, b.stat.games, prior, 8) + Math.min(0.4, b.stat.pickRate);
        return sb - sa;
      });
      const chosen = valid[0].ids;
      const out: Build['starters'] = chosen.map((id) => ({ id, count: 1 }));
      const totalGold = chosen.reduce((sum, id) => sum + (db.itemById[id]?.gold.total || 0), 0);
      const hasPotion = potion && chosen.includes(potion.id);
      if (potion && !hasPotion && totalGold <= 450) {
        out.push({ id: potion.id, count: role === 'SUPPORT' || totalGold <= 400 ? 2 : 1 });
      }
      return out;
    }
  }
  const main = mainStarter(db, cls, role, laner);
  const potions = main && main.nameEn === "Doran's Ring" ? 2 : 1;
  const out: Build['starters'] = [];
  if (main) out.push({ id: main.id, count: 1 });
  if (potion) out.push({ id: potion.id, count: role === 'SUPPORT' ? 2 : potions });
  return out;
}

// attacker: the champion's item style lives off attack speed, whatever its class.
function bootsChoice(cls: BuildClass, t: Threats, attacker: boolean): [string, string, boolean] {
  if (t.cc >= 2 || (t.ap >= 0.6 && cls !== 'marksman' && !attacker)) return ["Mercury's Treads", 'build.bootsMercury', true];
  if (t.ad >= 0.6 && (t.autoAttack >= 0.4 || t.burstAD >= 0.2)) return ['Plated Steelcaps', 'build.bootsSteelcaps', true];
  if (cls === 'marksman' || attacker) return ["Berserker's Greaves", 'build.bootsBerserker', false];
  if (['mage-burst', 'mage-battle', 'mage-artillery'].includes(cls)) return ["Sorcerer's Shoes", 'build.bootsSorcerer', false];
  if (cls === 'enchanter' || cls === 'assassin-ad') return ['Ionian Boots of Lucidity', 'build.bootsLucidity', false];
  return [t.ad >= t.ap ? 'Plated Steelcaps' : "Mercury's Treads", 'build.bootsDefault', false];
}

export function pickBoots(
  db: Db,
  cls: BuildClass,
  t: Threats,
  attacker = false,
  metaRole: MetaRoleBuild | null = null,
): Build['boots'] {
  const [algoName, algoReason, defensiveOverride] = bootsChoice(cls, t, attacker);
  const allBoots = db.items.filter((i) => i.category === 'boots');
  if (!allBoots.length) return null;

  if (metaRole && metaRole.games >= META_MIN_GAMES && metaRole.boots.length) {
    const metaById = new Map(metaRole.boots.map((b) => [b.id, metaBootValue(b, metaRole.winRate)]));
    let best = allBoots[0];
    let bestScore = -Infinity;
    for (const b of allBoots) {
      let algoScore = 1.5;
      if (b.nameEn === algoName) algoScore = defensiveOverride ? 8.5 : 5.0;
      else if (b.nameEn === "Mercury's Treads" && (t.cc >= 1.5 || t.ap >= 0.5)) algoScore = 3.2;
      else if (b.nameEn === 'Plated Steelcaps' && t.ad >= 0.55) algoScore = 3.2;
      const metaVal = metaById.get(b.id) ?? null;
      const score = blendMetaScore(algoScore, metaVal);
      if (score > bestScore) {
        best = b;
        bestScore = score;
      }
    }
    const reason = best.nameEn === algoName
      ? algoReason
      : (BOOTS_REASON[best.nameEn] || (metaById.has(best.id) ? 'reason.metaCore' : 'build.bootsDefault'));
    return { id: best.id, upgrade: best.into[0] || null, reason };
  }

  const boots = allBoots.find((i) => i.nameEn === algoName) || allBoots[0];
  return boots ? { id: boots.id, upgrade: boots.into[0] || null, reason: algoReason } : null;
}