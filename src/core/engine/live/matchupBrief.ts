// Compact 5-second matchup brief for loading screen & live view, plus live momentum calculation
// (ahead / even / behind) so recommendations and UI can respond smoothly to snowballing or deficits.
import type { Champion, Db } from '../../data/types.ts';
import type { PlayingGame } from '../../live/types.ts';
import type { TextKey } from '../../shared/json.ts';
import { hasArchetype as has } from '../archetypes.ts';

export interface Momentum {
  state: 'ahead' | 'even' | 'behind';
  goldDiff: number;
  laneDiff: number;
}

export function liveMomentum(game: PlayingGame): Momentum {
  const me = game.me;
  const allyGold = me.itemGold + game.allies.reduce((s, a) => s + a.itemGold, 0);
  const enemyGold = game.enemies.reduce((s, e) => s + e.itemGold, 0);
  const myKills = me.scores?.kills || 0;
  const myDeaths = me.scores?.deaths || 0;
  const allyKills = (game.objectives?.ally.kills ?? 0);
  const enemyKills = (game.objectives?.enemy.kills ?? 0);
  const opp = me.position ? game.enemies.find((e) => e.position === me.position) : null;
  const laneDiff = opp ? me.itemGold - opp.itemGold : Math.round((allyGold - enemyGold) / Math.max(1, game.enemies.length));
  const goldDiff = allyGold - enemyGold;
  const leadScore = laneDiff + (myKills - myDeaths) * 280 + (allyKills - enemyKills) * 80;
  if (game.gameTime >= 240 && (leadScore >= 1350 || (myKills - myDeaths >= 3 && laneDiff >= 400))) {
    return { state: 'ahead', goldDiff, laneDiff };
  }
  if (game.gameTime >= 240 && (leadScore <= -1350 || (myDeaths - myKills >= 3 && laneDiff <= -400))) {
    return { state: 'behind', goldDiff, laneDiff };
  }
  return { state: 'even', goldDiff, laneDiff };
}

export function buildMatchupBrief(
  db: Db,
  meId: string | null | undefined,
  oppId: string | null | undefined,
): TextKey[] {
  const me: Champion | undefined = meId ? db.byId[meId] : undefined;
  const opp: Champion | undefined = oppId ? db.byId[oppId] : undefined;
  if (!me || !opp) return [];
  const tips: TextKey[] = [];

  // 1. Range / trade pattern
  if (me.attackType === 'MELEE' && opp.attackType === 'RANGED') {
    tips.push({ key: 'matchup.meleeVsRanged' });
  } else if (me.attackType === 'RANGED' && opp.attackType === 'MELEE') {
    tips.push({ key: 'matchup.rangedVsMelee' });
  } else if (has(opp, ['ASSASSIN', 'BURST'])) {
    tips.push({ key: 'matchup.vsBurst' });
  } else if (has(opp, ['TANK', 'VANGUARD', 'WARDEN'])) {
    tips.push({ key: 'matchup.vsTank' });
  }

  // 2. Key danger in enemy kit
  if (opp.traits.heal >= 2 || has(opp, ['ENCHANTER'])) {
    tips.push({ key: 'matchup.antiHealEarly' });
  } else if (opp.traits.hardCC >= 2) {
    tips.push({ key: 'matchup.respectCc' });
  } else if (opp.traits.execute >= 1) {
    tips.push({ key: 'matchup.respectExecute' });
  } else if (opp.traits.stealth >= 1) {
    tips.push({ key: 'matchup.pinkWards' });
  }

  // 3. Damage / early boots cue
  if (opp.damageType === 'AP') {
    tips.push({ key: 'matchup.vsApLane' });
  } else if (opp.damageType === 'AD') {
    tips.push({ key: 'matchup.vsAdLane' });
  }

  return tips.slice(0, 3);
}
