// Self-contained tests for the new user-facing improvements:
// multiset component matching & hysteresis, pinned item lock, build focus,
// team alerts, 5-second matchup brief, live momentum, and post-match takeaways.
import assert from 'node:assert';
import { test } from 'vitest';
import { indexDatabase } from '../../../src/core/data/store.ts';
import type { Champion, Db, Item, RuneData, SummonerSpell } from '../../../src/core/data/types.ts';
import { applyFocusWeights, focusEffectBonus, suggestBuildFocus } from '../../../src/core/engine/builds/focus.ts';
import { analyzeTeamAlerts } from '../../../src/core/engine/builds/threats.ts';
import { matchTakeaways } from '../../../src/core/engine/history/takeaways.ts';
import { buildMatchupBrief, liveMomentum } from '../../../src/core/engine/live/matchupBrief.ts';
import type { Build, Threats } from '../../../src/core/engine/types.ts';
import type { PlayingGame } from '../../../src/core/live/types.ts';
import type { CompactGame, CompactPlayer } from '../../../src/core/matches/types.ts';
import { GameData } from '../../../src/features/database/GameData.ts';
import { adaptBuildToPurchases } from '../../../src/features/liveGame/gameModel.ts';

function makeItem(partial: Partial<Item> & { id: number; nameEn: string; category: string }): Item {
  return {
    gold: { base: 400, total: 3000, sell: 2100, purchasable: true },
    tags: [],
    from: [],
    into: [],
    maps: [11, 12],
    features: { stats: {}, flags: {}, passives: [] },
    icon: `img/item/${partial.id}.png`,
    ...partial,
  };
}

function makeChamp(id: string, key: number, extra: Partial<Champion> = {}): Champion {
  return {
    id,
    key,
    tags: ['Fighter'],
    resource: 'MANA',
    info: { attack: 7, defense: 5, magic: 2, difficulty: 3 },
    stats: { hp: 620, armor: 34, spellblock: 32, attackrange: 175 },
    positions: ['TOP'],
    positionRates: { TOP: 1 },
    archetypes: ['BRUISER'],
    attackType: 'MELEE',
    damageType: 'AD',
    ratings: { damage: 2, toughness: 2, control: 2, mobility: 1, utility: 1, difficulty: 2 },
    passiveIcon: '',
    spells: [],
    traits: { hardCC: 1, slow: 1, dash: 0, heal: 0, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 0, execute: 0, longRange: 0 },
    icon: '',
    ...extra,
  };
}

function makeEnv() {
  const items: Item[] = [
    makeItem({ id: 1036, nameEn: 'Long Sword', category: 'component', gold: { base: 350, total: 350, sell: 245 }, into: [3134, 3044], features: { stats: { ad: 10 }, flags: {}, passives: [] } }),
    makeItem({ id: 1037, nameEn: 'Pickaxe', category: 'component', gold: { base: 875, total: 875, sell: 612 }, into: [3074], features: { stats: { ad: 25 }, flags: {}, passives: [] } }),
    makeItem({ id: 3044, nameEn: 'Phage', category: 'epic', gold: { base: 350, total: 1100, sell: 770 }, from: [1036], into: [3078], features: { stats: { ad: 15, hp: 200 }, flags: {}, passives: [] } }),
    makeItem({ id: 3077, nameEn: 'Tiamat', category: 'epic', gold: { base: 500, total: 1200, sell: 840 }, from: [1036, 1036], into: [3074], features: { stats: { ad: 20 }, flags: {}, passives: [] } }),
    makeItem({ id: 3078, nameEn: 'Trinity Force', category: 'legendary', gold: { base: 600, total: 3333, sell: 2333 }, from: [3044], features: { stats: { ad: 36, as: 30, hp: 333, haste: 15 }, flags: {}, passives: [] } }),
    makeItem({ id: 3074, nameEn: 'Ravenous Hydra', category: 'legendary', gold: { base: 500, total: 3300, sell: 2310 }, from: [3077, 1037], features: { stats: { ad: 65, lifesteal: 12, haste: 15 }, flags: { healSelf: true }, passives: [] } }),
    makeItem({ id: 3134, nameEn: 'Serrated Dirk', category: 'epic', gold: { base: 300, total: 1000, sell: 700 }, from: [1036, 1036], into: [3142], features: { stats: { ad: 20, lethality: 10 }, flags: {}, passives: [] } }),
    makeItem({ id: 3142, nameEn: 'Youmuu', category: 'legendary', gold: { base: 700, total: 2800, sell: 1960 }, from: [3134], features: { stats: { ad: 55, lethality: 18 }, flags: {}, passives: [] } }),
    makeItem({ id: 3026, nameEn: 'Guardian Angel', category: 'legendary', gold: { base: 600, total: 3200, sell: 2240 }, features: { stats: { ad: 55, armor: 45 }, flags: { revive: true }, passives: ['revive'] } }),
    makeItem({ id: 3033, nameEn: 'Mortal Reminder', category: 'legendary', gold: { base: 600, total: 3200, sell: 2240 }, features: { stats: { ad: 35, crit: 25, armorPen: 30 }, flags: { grievous: true }, passives: ['grievous'] } }),
  ];
  const champions: Champion[] = [
    makeChamp('Darius', 122, { traits: { hardCC: 1, slow: 1, dash: 0, heal: 2, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 1, execute: 1, longRange: 0 } }),
    makeChamp('Vayne', 67, { attackType: 'RANGED', positions: ['BOTTOM'], archetypes: ['MARKSMAN'], traits: { hardCC: 1, slow: 0, dash: 2, heal: 0, shield: 0, stealth: 1, untargetable: 0, percentHp: 2, trueDamage: 2, execute: 0, longRange: 0 } }),
    makeChamp('Ahri', 103, { attackType: 'RANGED', damageType: 'AP', positions: ['MIDDLE'], archetypes: ['BURST'] }),
  ];
  const runes: RuneData = { trees: [], shards: [] };
  const summoners: SummonerSpell[] = [];
  const db: Db = indexDatabase({
    meta: { version: '16.5.1', builtAt: '2026-01-01T00:00:00Z', champions: champions.length, items: items.length },
    champions,
    items,
    runes,
    summoners,
    metaBuilds: null,
  });
  return { db, data: new GameData(db, { champions: {}, items: {}, runes: {}, summoners: {} }, (rel) => rel) };
}

function baseBuild(order: number[], nextId: number | null, situational: number[] = []): Build {
  return {
    championId: 'Darius',
    enemyId: 'Vayne',
    role: 'TOP',
    cls: 'bruiser',
    style: 'bruiser',
    threats: [],
    starters: [],
    boots: null,
    core: order.slice(0, 3).map((id) => ({ id, stats: [], reasons: [] })),
    situational: situational.map((id) => ({ id, stats: [], reasons: [] })),
    full: order,
    order,
    next: nextId ? { id: nextId, cost: 3000, parts: [], buy: null, reasons: [] } : null,
    runes: null,
    spells: { ids: [4, 14], reason: 'loadout.teleport' },
    skills: { max: ['Q', 'E', 'W'], levels: null, known: true },
  };
}

function baseGame(items: number[], overrides: Partial<PlayingGame['me']> = {}, gameTime = 600): PlayingGame {
  return {
    gameTime,
    me: {
      name: 'Me',
      championId: 'Darius',
      position: 'TOP',
      level: 8,
      gold: 500,
      itemGold: 2000,
      items,
      hiddenBoots: null,
      scores: { kills: 2, deaths: 1, assists: 1, creepScore: 60 },
      ...overrides,
    },
    allies: [],
    enemies: [
      { name: 'Opp', championId: 'Vayne', position: 'TOP', level: 8, itemGold: 1500, items: [], scores: { kills: 0, deaths: 2, assists: 0 } },
    ],
    objectives: { ally: { kills: 4, towers: 0, dragons: 0, barons: 0, heralds: 0, grubs: 0, inhibs: 0 }, enemy: { kills: 2, towers: 0, dragons: 0, barons: 0, heralds: 0, grubs: 0, inhibs: 0 } },
  } as unknown as PlayingGame;
}

test('multiset matching detects duplicate Long Swords / Tiamat path over default Trinity Force', () => {
  const { data } = makeEnv();
  const build = baseBuild([3078, 3074], 3078);
  // Tiamat (1200g) + Pickaxe (875g) unmistakably builds Ravenous Hydra (3074)
  const game = baseGame([3077, 1037]);
  const res = adaptBuildToPurchases(data, game, build, [3078, 3074], [3077, 1037]);
  assert.strictEqual(res.adapted, true);
  assert.strictEqual(res.build.next?.id, 3074);
});

test('hysteresis prevents flipping off current next item on a single cheap generic component', () => {
  const { data } = makeEnv();
  const build = baseBuild([3078], 3078, [3074]);
  // Only one Long Sword (350g) — shared by Trinity Force's Phage and other items.
  const game = baseGame([1036]);
  const res = adaptBuildToPurchases(data, game, build, [3078], [1036]);
  assert.strictEqual(res.build.next?.id, 3078);
});

test('pinnedItemId promotes the chosen item to build.next immediately', () => {
  const { data } = makeEnv();
  const build = baseBuild([3078, 3074], 3078, [3026]);
  const game = baseGame([1036]);
  const res = adaptBuildToPurchases(data, game, build, [3078, 3074], [1036], 3026);
  assert.strictEqual(res.adapted, true);
  assert.strictEqual(res.build.next?.id, 3026);
  assert.strictEqual(res.fullIds[0], 3026);
});

test('focus helpers adjust weights, passive bonuses, and suggest appropriate lenses', () => {
  const { db } = makeEnv();
  const baseW = { ad: 1, hp: 1, armor: 1 };
  const offW = applyFocusWeights(baseW, 'offensive');
  const defW = applyFocusWeights(baseW, 'defensive');
  assert.ok(offW.ad > baseW.ad && offW.hp < baseW.hp);
  assert.ok(defW.hp > baseW.hp && defW.ad < baseW.ad);
  assert.deepStrictEqual(applyFocusWeights(baseW, 'balanced'), baseW);

  const ga = db.itemById[3026];
  assert.ok(focusEffectBonus(ga, 'defensive') > 0);
  assert.ok(focusEffectBonus(ga, 'offensive') < 0);

  const threats: Threats = { ad: 0.85, ap: 0.15, healing: 0.2, tanks: 0.1, burstAD: 0.4, burstAP: 0, cc: 1.5, autoAttack: 0.4, shields: 0, empty: false, defence: { armor: 80, mr: 40, hp: 2100 } };
  assert.strictEqual(suggestBuildFocus('bruiser', threats, 'ahead')?.focus, 'offensive');
  assert.strictEqual(suggestBuildFocus('bruiser', threats, 'behind')?.focus, 'defensive');
  assert.strictEqual(suggestBuildFocus('bruiser', threats, 'even')?.focus, 'defensive');
});

test('analyzeTeamAlerts surfaces noAntiHeal / hasAntiHeal and AD/AP skew', () => {
  const healingHeavy: Threats = { ad: 0.82, ap: 0.18, healing: 0.7, tanks: 0.5, burstAD: 0.2, burstAP: 0, cc: 2.3, autoAttack: 0.3, shields: 0, empty: false, defence: { armor: 110, mr: 50, hp: 2900 } };
  const warnAlerts = analyzeTeamAlerts(healingHeavy, false);
  assert.ok(warnAlerts.some((a) => a.key === 'alert.noAntiHeal'));
  assert.ok(warnAlerts.some((a) => a.key === 'alert.heavyAd'));
  assert.ok(warnAlerts.some((a) => a.key === 'alert.tankWall'));
  assert.ok(warnAlerts.some((a) => a.key === 'alert.heavyCc'));

  const covered = analyzeTeamAlerts(healingHeavy, true);
  assert.ok(covered.some((a) => a.key === 'alert.hasAntiHeal'));
});

test('buildMatchupBrief and liveMomentum return concise actionable cues', () => {
  const { db } = makeEnv();
  const brief = buildMatchupBrief(db, 'Darius', 'Vayne');
  assert.ok(brief.length >= 2 && brief.length <= 3);
  assert.ok(brief.some((tip) => tip.key === 'matchup.meleeVsRanged'));
  assert.ok(brief.some((tip) => tip.key === 'matchup.pinkWards'));

  const aheadGame = baseGame([3078], { itemGold: 3600, scores: { kills: 4, deaths: 0, assists: 2 } }, 600);
  assert.strictEqual(liveMomentum(aheadGame).state, 'ahead');

  const behindGame = baseGame([1036], { itemGold: 800, scores: { kills: 0, deaths: 4, assists: 0 } }, 600);
  assert.strictEqual(liveMomentum(behindGame).state, 'behind');
});

test('matchTakeaways flags missing anti-heal and low CS in a loss', () => {
  const { db } = makeEnv();
  const me: CompactPlayer = {
    team: 100, champ: 'Darius', pos: 'TOP', k: 2, d: 9, a: 3, cs: 70, dmg: 12000, gold: 8000, items: [3078], win: false,
  } as CompactPlayer;
  const game: CompactGame = {
    id: 1,
    duration: 1500,
    type: 'solo',
    full: true,
    players: [
      me,
      { team: 200, champ: 'Darius', pos: 'TOP', k: 5, d: 1, a: 3, cs: 150, dmg: 20000, gold: 12000, items: [], win: true } as CompactPlayer,
      { team: 200, champ: 'Darius', pos: 'JUNGLE', k: 4, d: 1, a: 4, cs: 130, dmg: 15000, gold: 11000, items: [], win: true } as CompactPlayer,
    ],
  } as CompactGame;
  const tips = matchTakeaways(db, game, me);
  assert.ok(tips.some((t) => t.key === 'takeaway.noAntiHeal'));
  assert.ok(tips.some((t) => t.key === 'takeaway.highDeaths'));
  assert.ok(tips.some((t) => t.key === 'takeaway.lowCs'));
});
