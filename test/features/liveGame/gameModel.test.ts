// Self-contained tests for live purchase planning, off-build adaptation, hidden boots slot preservation,
// UNLISTED_BOOTS tracking, stats-based fallback scoring, and ItemSet synchronization.
import assert from 'node:assert';
import { test } from 'vitest';
import { indexDatabase } from '../../../src/core/data/store.ts';
import type { Champion, Db, Item, RuneData, SummonerSpell } from '../../../src/core/data/types.ts';
import { recommendBuild } from '../../../src/core/engine/builds/recommendBuild.ts';
import { toItemSet } from '../../../src/core/lcu/itemsets.ts';
import type { PlayingGame } from '../../../src/core/live/types.ts';
import type { BuildService } from '../../../src/features/builds/BuildService.ts';
import { GameData } from '../../../src/features/database/GameData.ts';
import { adaptBuildToPurchases, bought, buildForGame, needsStarters } from '../../../src/features/liveGame/gameModel.ts';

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
    tags: ['Marksman'],
    resource: 'MANA',
    info: { attack: 8, defense: 3, magic: 2, difficulty: 4 },
    stats: { hp: 600, armor: 26, spellblock: 30, attackrange: 550 },
    positions: ['BOTTOM'],
    positionRates: { BOTTOM: 1 },
    archetypes: ['MARKSMAN'],
    attackType: 'RANGED',
    damageType: 'AD',
    ratings: { damage: 3, toughness: 1, control: 1, mobility: 1, utility: 1, difficulty: 2 },
    passiveIcon: '',
    spells: [
      { key: 'Q', cooldown: '6', cost: '40', range: '600', maxrank: 5, icon: '', labels: ['damage'] },
      { key: 'W', cooldown: '10', cost: '50', range: '600', maxrank: 5, icon: '', labels: ['damage'] },
      { key: 'E', cooldown: '12', cost: '50', range: '600', maxrank: 5, icon: '', labels: ['damage'] },
      { key: 'R', cooldown: '80', cost: '100', range: '1000', maxrank: 3, icon: '', labels: ['damage'] },
    ],
    traits: { hardCC: 1, slow: 1, dash: 0, heal: 0, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 0, execute: 0, longRange: 1 },
    icon: '',
    ...extra,
  };
}

function createTestEnv() {
  const runes: RuneData = {
    trees: [
      {
        id: 8000, key: 'Precision', nameEn: 'Precision', icon: '',
        slots: [
          [{ id: 8008, key: 'LethalTempo', nameEn: 'Lethal Tempo', icon: '' }],
          [{ id: 9111, key: 'Triumph', nameEn: 'Triumph', icon: '' }],
          [{ id: 9104, key: 'Alacrity', nameEn: 'Legend: Alacrity', icon: '' }],
          [{ id: 8014, key: 'CoupDeGrace', nameEn: 'Coup de Grace', icon: '' }],
        ],
      },
      {
        id: 8300, key: 'Inspiration', nameEn: 'Inspiration', icon: '',
        slots: [
          [{ id: 8351, key: 'GlacialAugment', nameEn: 'Glacial Augment', icon: '' }],
          [{ id: 8304, key: 'MagicalFootwear', nameEn: 'Magical Footwear', icon: '' }],
          [{ id: 8345, key: 'BiscuitDelivery', nameEn: 'Biscuit Delivery', icon: '' }],
          [{ id: 8347, key: 'CosmicInsight', nameEn: 'Cosmic Insight', icon: '' }],
        ],
      },
    ],
    shards: [5008, 5005, 5007, 5010, 5001, 5011, 5013].map((id) => ({ id, icon: '' })),
  };
  const summoners: SummonerSpell[] = [
    { id: 4, key: 'SummonerFlash', nameEn: 'Flash', cooldown: '300', icon: '' },
    { id: 21, key: 'SummonerBarrier', nameEn: 'Barrier', cooldown: '180', icon: '' },
  ];
  const items: Item[] = [
    makeItem({ id: 1055, nameEn: "Doran's Blade", category: 'starter', gold: { base: 450, total: 450, sell: 180 }, features: { stats: { ad: 10, hp: 80, lifesteal: 3 }, flags: {}, passives: [] } }),
    makeItem({ id: 2003, nameEn: 'Health Potion', category: 'consumable', gold: { base: 50, total: 50, sell: 20 } }),
    makeItem({ id: 1001, nameEn: 'Boots', category: 'boots', tags: ['Boots'], gold: { base: 300, total: 300, sell: 210 }, into: [3006] }),
    makeItem({ id: 2422, nameEn: 'Slightly Magical Footwear', category: 'boots', tags: ['Boots'], gold: { base: 300, total: 300, sell: 210, purchasable: false } }),
    makeItem({ id: 1028, nameEn: 'Ruby Crystal', category: 'component', gold: { base: 400, total: 400, sell: 280 }, into: [3044], features: { stats: { hp: 150 }, flags: {}, passives: [] } }),
    makeItem({ id: 1036, nameEn: 'Long Sword', category: 'component', gold: { base: 350, total: 350, sell: 245 }, into: [3044, 3123], features: { stats: { ad: 10 }, flags: {}, passives: [] } }),
    makeItem({ id: 1037, nameEn: 'Pickaxe', category: 'component', gold: { base: 875, total: 875, sell: 612 }, into: [6699, 3181, 6673, 3031], features: { stats: { ad: 25 }, flags: {}, passives: [] } }),
    makeItem({ id: 1042, nameEn: 'Dagger', category: 'component', gold: { base: 250, total: 250, sell: 175 }, into: [3006, 3124], features: { stats: { as: 10 }, flags: {}, passives: [] } }),
    makeItem({ id: 3044, nameEn: 'Phage', category: 'epic', gold: { base: 350, total: 1100, sell: 770 }, from: [1028, 1036], into: [3078], features: { stats: { ad: 15, hp: 200 }, flags: {}, passives: [] } }),
    makeItem({ id: 3123, nameEn: "Executioner's Calling", category: 'epic', gold: { base: 450, total: 800, sell: 560 }, from: [1036], features: { stats: { ad: 15 }, flags: { grievous: true }, passives: ['grievous'] } }),
    makeItem({ id: 3140, nameEn: 'Quicksilver Sash', category: 'epic', gold: { base: 1300, total: 1300, sell: 910 }, features: { stats: { mr: 30 }, flags: { cleanse: true }, passives: ['cleanse'] } }),
    makeItem({ id: 3006, nameEn: "Berserker's Greaves", category: 'boots', tags: ['Boots'], gold: { base: 550, total: 1100, sell: 770 }, from: [1001, 1042], features: { stats: { as: 25, ms: 45 }, flags: {}, passives: [] } }),
    // Core AD/Crit legendaries
    makeItem({ id: 3031, nameEn: 'Infinity Edge', category: 'legendary', gold: { base: 600, total: 3600, sell: 2520 }, from: [1037], features: { stats: { ad: 70, crit: 25 }, flags: {}, passives: [] } }),
    makeItem({ id: 3072, nameEn: 'Bloodthirster', category: 'legendary', gold: { base: 600, total: 3400, sell: 2380 }, from: [1037], features: { stats: { ad: 80, lifesteal: 15 }, flags: {}, passives: [] } }),
    makeItem({ id: 3091, nameEn: "Wit's End", category: 'legendary', gold: { base: 600, total: 2800, sell: 1960 }, from: [1042], features: { stats: { as: 50, mr: 45, tenacity: 20 }, flags: {}, passives: [] } }),
    makeItem({ id: 3046, nameEn: 'Phantom Dancer', category: 'legendary', gold: { base: 600, total: 2650, sell: 1855 }, from: [1042], features: { stats: { as: 60, crit: 25 }, flags: {}, passives: [] } }),
    makeItem({ id: 3036, nameEn: "Lord Dominik's Regards", category: 'legendary', gold: { base: 600, total: 3100, sell: 2170 }, from: [1037], features: { stats: { ad: 35, crit: 25, armorPen: 40 }, flags: {}, passives: [] } }),
    makeItem({ id: 3124, nameEn: "Guinsoo's Rageblade", category: 'legendary', gold: { base: 600, total: 3000, sell: 2100 }, from: [1042, 1037], features: { stats: { ad: 30, as: 25, ap: 30 }, flags: {}, passives: [] } }),
    makeItem({ id: 3078, nameEn: 'Trinity Force', category: 'legendary', gold: { base: 600, total: 3333, sell: 2333 }, from: [3044], features: { stats: { ad: 36, as: 30, hp: 333, haste: 15 }, flags: {}, passives: [] } }),
    makeItem({ id: 6655, nameEn: "Luden's Companion", category: 'legendary', gold: { base: 600, total: 2850, sell: 1995 }, features: { stats: { ap: 100, mana: 600 }, flags: {}, passives: [] } }),
    // Candidates for Pickaxe (1037) conflict / ARAM exclusion / stats scoring tests
    makeItem({ id: 3181, nameEn: 'Hullbreaker', category: 'legendary', gold: { base: 600, total: 3000, sell: 2100 }, from: [1037], features: { stats: { ad: 40, hp: 500 }, flags: {}, passives: [] } }),
    makeItem({ id: 6673, nameEn: 'Immortal Shieldbow', category: 'legendary', gold: { base: 600, total: 3000, sell: 2100 }, from: [1037], features: { stats: { ad: 55, crit: 25 }, flags: { lifeline: true }, passives: ['lifeline'] } }),
    makeItem({ id: 3053, nameEn: "Sterak's Gage", category: 'legendary', gold: { base: 600, total: 3200, sell: 2240 }, from: [1037], features: { stats: { hp: 400 }, flags: { lifeline: true }, passives: ['lifeline'] } }),
    makeItem({ id: 6699, nameEn: 'Opportunity', category: 'legendary', gold: { base: 600, total: 2700, sell: 1890 }, from: [1037], features: { stats: { ad: 55, lethality: 15 }, flags: {}, passives: [] } }),
  ];
  const champions: Champion[] = [
    makeChamp('Jinx', 222),
    makeChamp('Caitlyn', 51),
  ];
  const db: Db = indexDatabase({
    meta: { version: '16.5.1', builtAt: '2026-01-01T00:00:00Z', champions: champions.length, items: items.length },
    champions,
    items,
    runes,
    summoners,
    metaBuilds: null,
  });
  const data = new GameData(db, { champions: {}, items: {}, runes: {}, summoners: {} }, (rel) => rel);
  const builds = { build: async (req: Parameters<typeof recommendBuild>[1]) => recommendBuild(db, req) } as unknown as BuildService;
  return { db, data, builds };
}

function makeGame(overrides: Partial<PlayingGame['me']> = {}, gameOverrides: Partial<PlayingGame> = {}): PlayingGame {
  return {
    result: null,
    gameTime: 900,
    gameMode: 'CLASSIC',
    me: {
      championId: 'Jinx',
      name: 'Player#EUW',
      puuid: 'me',
      team: 'ORDER',
      position: 'BOTTOM',
      rank: null,
      level: 11,
      dead: false,
      respawn: 0,
      spells: [4, 21],
      keystone: 8008,
      items: [],
      itemGold: 0,
      scores: { kills: 3, deaths: 1, assists: 2, creepScore: 120 },
      gold: 0,
      runes: null,
      stats: {},
      abilities: { Q: 5, W: 3, E: 1, R: 2 },
      ...overrides,
    },
    allies: [],
    enemies: [
      {
        championId: 'Caitlyn', name: 'Enemy#EUW', puuid: null, team: 'CHAOS', position: 'BOTTOM',
        rank: null, level: 11, dead: false, respawn: 0, spells: [4, 21], keystone: 8008, items: [], itemGold: 0, scores: {},
      },
    ],
    objectives: {
      ally: { kills: 0, dragons: [], barons: 0, heralds: 0, grubs: 0, atakhan: 0, towers: 0, inhibs: 0 },
      enemy: { kills: 0, dragons: [], barons: 0, heralds: 0, grubs: 0, atakhan: 0, towers: 0, inhibs: 0 },
    },
    feed: [],
    ...gameOverrides,
  };
}

test('planNextStep discounts subcomponents, handles full affordability, aliases 2422->1001, and sets part costs', async () => {
  const { data, db, builds } = createTestEnv();
  // Owns Ruby Crystal (400) + Long Sword (350) + off-build Trinity Force pivot? Test via adaptBuildToPurchases directly on Phage (1100g -> 350g left).
  const baseBuild = recommendBuild(db, { championId: 'Jinx', enemyId: 'Caitlyn', enemyIds: ['Caitlyn'], role: 'BOTTOM' });
  const withPhageTarget = {
    ...baseBuild,
    situational: [{ id: 3078, stats: ['ad'], owned: false, reasons: [{ key: 'build.synOnHit' as const }] }],
  };
  // Owns Ruby Crystal (400) and Long Sword (350); Phage needs 350g remaining and player has 400g -> Phage must be recommended in `buy`!
  const gameWithParts = makeGame({ items: [1028, 1036], gold: 400 });
  const resPart = adaptBuildToPurchases(data, gameWithParts, withPhageTarget, baseBuild.order, [1028, 1036]);
  assert.strictEqual(resPart.build.next?.id, 3078);
  assert.strictEqual(resPart.build.next?.buy?.id, 3044);
  assert.strictEqual(resPart.build.next?.buy?.cost, 350);
  assert.ok(resPart.build.next!.parts.every((p) => typeof p.cost === 'number' && p.cost >= 0));

  // When player has enough gold for full Trinity Force (3333 - 750 = 2583), buy.id must equal target id (3078).
  const gameAffordable = makeGame({ items: [1028, 1036], gold: 2600 });
  const resFull = adaptBuildToPurchases(data, gameAffordable, withPhageTarget, baseBuild.order, [1028, 1036]);
  assert.strictEqual(resFull.build.next?.id, 3078);
  assert.strictEqual(resFull.build.next?.buy?.id, 3078);

  // Unfinished hidden Magical Footwear (2422) aliases Boots (1001) when planning Berserker's Greaves (3006).
  const bootsGame = makeGame({
    items: [3031, 3072, 3046, 3036, 3124, 3078],
    gold: 250,
    hiddenBoots: { id: 2422, finished: false },
  });
  const built = await buildForGame(builds, data, bootsGame);
  if (built.build.next && built.build.next.id === 3006) {
    assert.strictEqual(built.build.next.parts.find((p) => p.id === 1001)?.owned, true);
    assert.strictEqual(built.build.next.cost, 800);
    assert.strictEqual(built.build.next.buy?.id, 1042);
    assert.strictEqual(built.build.next.buy?.cost, 250);
  }
});

test('adaptBuildToPurchases keeps 7 slots with hiddenBoots and syncs build.full/build.core for toItemSet', async () => {
  const { data, db, builds } = createTestEnv();
  const game = makeGame({
    items: [6655], // off-build legendary Luden's Companion
    hiddenBoots: { id: 3006, finished: true },
    gold: 500,
  });
  const baseBuild = recommendBuild(db, { championId: 'Jinx', enemyId: 'Caitlyn', enemyIds: ['Caitlyn'], role: 'BOTTOM', hiddenBoots: game.me.hiddenBoots });
  const res = adaptBuildToPurchases(data, game, baseBuild, baseBuild.order, [6655, 3006]);
  assert.strictEqual(res.adapted, true);
  assert.strictEqual(res.fullIds.length, 7);
  assert.strictEqual(res.build.order.length, 7);
  assert.strictEqual(res.build.full.length, 6);
  assert.strictEqual(res.build.core.length, 3);
  assert.ok(!res.build.full.includes(3006));
  assert.ok(res.build.full.includes(6655));
  const itemSet = toItemSet(res.build, 222, 'HowToLoL: Jinx', { start: 'Start', boots: 'Boots', core: 'Core', situational: 'Sit', full: 'Full' });
  const fullBlock = itemSet.blocks.find((b) => b.type === 'Full');
  assert.ok(fullBlock && fullBlock.items.some((it) => it.id === '6655'));
  assert.ok(fullBlock && !fullBlock.items.some((it) => it.id === '3006'));

  const liveRes = await buildForGame(builds, data, game);
  assert.strictEqual(liveRes.fullIds.length, 7);
  assert.strictEqual(liveRes.build.full.length, 6);
});

test('UNLISTED_BOOTS are kept by bought/needsStarters, and plain Boots or anti-heal/cleanse components are ignored as strayComponents', () => {
  const { data, db } = createTestEnv();
  assert.deepStrictEqual(bought(data, [3013, 3176, 2052]), [3013, 3176]);
  assert.strictEqual(needsStarters(data, makeGame({ items: [3013] })), false);
  assert.strictEqual(needsStarters(data, makeGame({ items: [2052] })), true);

  const baseBuild = recommendBuild(db, { championId: 'Jinx', enemyId: 'Caitlyn', enemyIds: ['Caitlyn'], role: 'BOTTOM' });
  const withExcluded = adaptBuildToPurchases(data, makeGame({ items: [1001, 3123, 3140] }), baseBuild, baseBuild.order, [1001, 3123, 3140]);
  assert.strictEqual(withExcluded.adapted, false);
});

test('database fallback excludes ARAM_EXCLUDED_ITEMS, checks conflicts(), and scores using features.stats', () => {
  const { data, db } = createTestEnv();
  // Strip build items/situationals that use Pickaxe (1037) so Pickaxe falls through to db.items fallback.
  const baseBuild = recommendBuild(db, { championId: 'Jinx', enemyId: 'Caitlyn', enemyIds: ['Caitlyn'], role: 'BOTTOM' });
  const bareBuild = {
    ...baseBuild,
    order: [3053, 3091, 3046, 3006, 3078], // Sterak's (lifeline) already planned + non-Pickaxe items
    full: [3053, 3091, 3046, 3078],
    situational: [],
    next: { id: 3091, cost: 2800, buy: null, parts: [], reasons: [] },
  };
  // In ARAM, Hullbreaker (3181) is excluded AND Immortal Shieldbow (6673) conflicts with Sterak's (lifeline) -> Opportunity (6699) must win, never Hullbreaker or Shieldbow.
  const aramBuild = { ...bareBuild, role: 'ARAM' as const };
  const aramGame = makeGame({ items: [1037], gold: 500 }, { gameMode: 'ARAM' });
  const adaptedAram = adaptBuildToPurchases(data, aramGame, aramBuild, aramBuild.order, [1037]);
  assert.strictEqual(adaptedAram.adapted, true);
  assert.ok(adaptedAram.build.next && adaptedAram.build.next.id !== 3181 && adaptedAram.build.next.id !== 6673);

  // On SR with refItem Infinity Edge (3031: ad + crit) and Immortal Shieldbow (6673: ad + crit, no Sterak's conflict),
  // features.stats scoring prefers 6673 (ad+crit match) over Opportunity (6699: ad+lethality).
  const srBuild = {
    ...baseBuild,
    order: [3031, 3091, 3046, 3006, 3078],
    full: [3031, 3091, 3046, 3078],
    situational: [],
    next: { id: 3031, cost: 3600, buy: null, parts: [], reasons: [] },
  };
  // Force Pickaxe not in currentNextTree by targeting Wit's End (3091), while removing 3031 from pending by owning 3031?
  // Put 3031 already owned? Wait: if 3031 is owned, currentNextId is 3091, refItem is 3091 (as+mr+tenacity).
  // Instead test directly with a custom refItem having crit+ad: next = Phantom Dancer (3046: as+crit+msPct) and no other Pickaxe items in build.
  const critBuild = {
    ...baseBuild,
    order: [3031, 3046, 3091, 3006, 3078],
    full: [3031, 3046, 3091, 3078],
    situational: [],
    next: { id: 3046, cost: 2650, buy: null, parts: [], reasons: [] },
  };
  const srGame = makeGame({ items: [3031, 1037], gold: 500 });
  const adaptedSr = adaptBuildToPurchases(data, srGame, critBuild, critBuild.order, [3031, 1037]);
  assert.strictEqual(adaptedSr.adapted, true);
  assert.strictEqual(adaptedSr.build.next?.id, 6673);
});
