// Tests for the hybrid high-elo meta recommendation engine, 24h staleness/cache selection,
// and Riot API match aggregation (self-contained fixtures, no network or Data Dragon folder needed).
import assert from 'node:assert';
import { test } from 'vitest';
import { indexDatabase, parseMetaBuilds, readMetaBuilds } from '../../../../src/core/data/store.ts';
import type { Champion, Db, Item, MetaBuilds, RuneData, SummonerSpell } from '../../../../src/core/data/types.ts';
import {
  bayesianWinRate,
  blendMetaScore,
  getMetaRoleBuild,
  META_MIN_GAMES,
  metaItemValue,
} from '../../../../src/core/engine/builds/itemScoring.ts';
import { recommendBuild } from '../../../../src/core/engine/builds/recommendBuild.ts';
import { isMetaBuildsStale, META_REFRESH_MS, pickNewestMetaBuilds } from '../../../../src/features/database/DatabaseService.ts';
import { MetaAggregator, toMajorMinor, type MetadataCatalog, type RiotMatchDto } from '../../../../scripts/fetch-meta.ts';

function makeItem(partial: Partial<Item> & { id: number; nameEn: string; category: string }): Item {
  return {
    gold: { base: 400, total: 3000, sell: 2100, purchasable: true },
    tags: [],
    from: [],
    into: [],
    features: { stats: {}, flags: {}, passives: [] },
    icon: `img/item/${partial.id}.png`,
    ...partial,
  };
}

function makeChamp(id: string, key: number, extra: Partial<Champion> = {}): Champion {
  return {
    id,
    key,
    tags: ['Mage'],
    resource: 'MANA',
    info: { attack: 2, defense: 3, magic: 8, difficulty: 5 },
    stats: { hp: 590, armor: 21, spellblock: 30, attackrange: 550 },
    positions: ['MIDDLE'],
    positionRates: { MIDDLE: 1 },
    archetypes: ['BURST'],
    attackType: 'RANGED',
    damageType: 'AP',
    ratings: { damage: 3, toughness: 1, control: 2, mobility: 2, utility: 1, difficulty: 2 },
    passiveIcon: '',
    spells: [
      { key: 'Q', cooldown: '6', cost: '60', range: '900', maxrank: 5, icon: '', labels: ['damage'] },
      { key: 'W', cooldown: '10', cost: '70', range: '800', maxrank: 5, icon: '', labels: ['damage'] },
      { key: 'E', cooldown: '12', cost: '60', range: '900', maxrank: 5, icon: '', labels: ['damage'] },
      { key: 'R', cooldown: '80', cost: '100', range: '800', maxrank: 3, icon: '', labels: ['damage'] },
    ],
    traits: { hardCC: 1, slow: 1, dash: 1, heal: 0, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 0, execute: 0, longRange: 1 },
    icon: '',
    ...extra,
  };
}

function makeDb(metaBuilds: MetaBuilds | null = null): Db {
  const runes: RuneData = {
    trees: [
      {
        id: 8100, key: 'Domination', nameEn: 'Domination', icon: '',
        slots: [
          [{ id: 8112, key: 'Electrocute', nameEn: 'Electrocute', icon: '' }],
          [{ id: 8139, key: 'TasteOfBlood', nameEn: 'Taste of Blood', icon: '' }],
          [{ id: 8140, key: 'GrislyMementos', nameEn: 'Grisly Mementos', icon: '' }],
          [{ id: 8106, key: 'UltimateHunter', nameEn: 'Ultimate Hunter', icon: '' }],
        ],
      },
      {
        id: 8200, key: 'Sorcery', nameEn: 'Sorcery', icon: '',
        slots: [
          [{ id: 8229, key: 'ArcaneComet', nameEn: 'Arcane Comet', icon: '' }],
          [{ id: 8226, key: 'ManaflowBand', nameEn: 'Manaflow Band', icon: '' }],
          [{ id: 8210, key: 'Transcendence', nameEn: 'Transcendence', icon: '' }],
          [{ id: 8237, key: 'Scorch', nameEn: 'Scorch', icon: '' }],
        ],
      },
    ],
    shards: [5008, 5005, 5007, 5010, 5001, 5011, 5013].map((id) => ({ id, icon: '' })),
  };

  const summoners: SummonerSpell[] = [
    { id: 4, key: 'SummonerFlash', nameEn: 'Flash', cooldown: '300', icon: '' },
    { id: 12, key: 'SummonerTeleport', nameEn: 'Teleport', cooldown: '360', icon: '' },
    { id: 14, key: 'SummonerDot', nameEn: 'Ignite', cooldown: '180', icon: '' },
  ];

  const items: Item[] = [
    makeItem({ id: 1056, nameEn: "Doran's Ring", category: 'starter', gold: { base: 400, total: 400, sell: 160 } }),
    makeItem({ id: 1082, nameEn: 'Dark Seal', category: 'starter', gold: { base: 350, total: 350, sell: 140 } }),
    makeItem({ id: 2003, nameEn: 'Health Potion', category: 'consumable', gold: { base: 50, total: 50, sell: 20 } }),
    makeItem({ id: 3020, nameEn: "Sorcerer's Shoes", category: 'boots', gold: { base: 300, total: 1100, sell: 770 }, into: [3172] }),
    makeItem({ id: 3158, nameEn: 'Ionian Boots of Lucidity', category: 'boots', gold: { base: 300, total: 900, sell: 630 }, into: [3171] }),
    makeItem({ id: 3111, nameEn: "Mercury's Treads", category: 'boots', gold: { base: 300, total: 1300, sell: 910 }, into: [3173] }),
    // Algorithmic mage burst staples
    makeItem({ id: 4646, nameEn: 'Stormsurge', category: 'legendary', features: { stats: { ap: 95, magicPenFlat: 15 }, flags: {}, passives: ['storm'] } }),
    makeItem({ id: 4645, nameEn: 'Shadowflame', category: 'legendary', features: { stats: { ap: 110, magicPenFlat: 15 }, flags: {}, passives: ['cinder'] } }),
    makeItem({ id: 6655, nameEn: "Luden's Companion", category: 'legendary', features: { stats: { ap: 100, haste: 20, mana: 600 }, flags: {}, passives: ['fire'] } }),
    // Meta-favored items (e.g., Blackfire Torch + Cosmic Drive + Cryptbloom)
    makeItem({ id: 2503, nameEn: 'Blackfire Torch', category: 'legendary', features: { stats: { ap: 80, haste: 20, mana: 600 }, flags: { burn: true }, passives: ['torch'] } }),
    makeItem({ id: 4629, nameEn: 'Cosmic Drive', category: 'legendary', features: { stats: { ap: 70, hp: 350, haste: 25 }, flags: {}, passives: ['cosmic'] } }),
    makeItem({ id: 3137, nameEn: 'Cryptbloom', category: 'legendary', features: { stats: { ap: 60, magicPen: 30, haste: 15 }, flags: {}, passives: ['void'] } }),
    // Anti-heal situational item
    makeItem({ id: 3165, nameEn: 'Morellonomicon', category: 'legendary', features: { stats: { ap: 75, hp: 350, haste: 15 }, flags: { grievous: true }, passives: ['grievous'] } }),
  ];

  const champions: Champion[] = [
    makeChamp('Ahri', 103),
    makeChamp('Zed', 238, { tags: ['Assassin'], archetypes: ['ASSASSIN'], attackType: 'MELEE', damageType: 'AD' }),
    makeChamp('Soraka', 16, { tags: ['Support'], archetypes: ['ENCHANTER'], traits: { hardCC: 1, slow: 1, dash: 0, heal: 3, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 0, execute: 0, longRange: 1 } }),
    makeChamp('Aatrox', 266, { tags: ['Fighter'], archetypes: ['JUGGERNAUT'], attackType: 'MELEE', damageType: 'AD', traits: { hardCC: 3, slow: 1, dash: 1, heal: 3, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 0, execute: 0, longRange: 0 } }),
  ];

  return indexDatabase({ meta: { version: '15.24.1', builtAt: '2026-01-01T00:00:00Z', champions: champions.length, items: items.length }, champions, items, runes, summoners, metaBuilds });
}

function makeMetaBuilds(games = 45): MetaBuilds {
  return {
    patch: '15.24',
    generatedAt: '2026-12-14T05:00:00.000Z',
    sampleGames: 400,
    champions: {
      Ahri: {
        MIDDLE: {
          games,
          wins: Math.round(games * 0.56),
          winRate: 0.56,
          coreItems: [
            { id: 2503, games: Math.round(games * 0.72), wins: Math.round(games * 0.44), pickRate: 0.72, winRate: 0.61 },
            { id: 4629, games: Math.round(games * 0.55), wins: Math.round(games * 0.33), pickRate: 0.55, winRate: 0.60 },
            { id: 3137, games: Math.round(games * 0.40), wins: Math.round(games * 0.24), pickRate: 0.40, winRate: 0.60 },
          ],
          boots: [
            { id: 3158, games: Math.round(games * 0.68), wins: Math.round(games * 0.41), pickRate: 0.68, winRate: 0.60 },
            { id: 3020, games: Math.round(games * 0.25), wins: Math.round(games * 0.13), pickRate: 0.25, winRate: 0.52 },
          ],
          starters: [
            { ids: [1082], games: Math.round(games * 0.60), wins: Math.round(games * 0.37), pickRate: 0.60, winRate: 0.62 },
          ],
          runes: [
            {
              primaryStyleId: 8200,
              subStyleId: 8100,
              selectedPerkIds: [8229, 8226, 8210, 8237, 8139, 8106, 5008, 5008, 5001],
              games: Math.round(games * 0.60),
              wins: Math.round(games * 0.36),
              winRate: 0.60,
            },
          ],
          spells: [
            { ids: [4, 12], games: Math.round(games * 0.75), wins: Math.round(games * 0.44), winRate: 0.587 },
          ],
        },
      },
    },
  };
}

test('hybrid engine blends high-elo meta core items, boots, starters, runes and spells and marks reason.metaCore', () => {
  const dbNoMeta = makeDb(null);
  const dbWithMeta = makeDb(makeMetaBuilds(50));

  const pure = recommendBuild(dbNoMeta, { championId: 'Ahri', enemyId: 'Zed', enemyIds: ['Zed'], role: 'MIDDLE' });
  const hybrid = recommendBuild(dbWithMeta, { championId: 'Ahri', enemyId: 'Zed', enemyIds: ['Zed'], role: 'MIDDLE' });

  assert.strictEqual(pure.metaUsed, false);
  assert.strictEqual(hybrid.metaUsed, true);
  // Pure algorithmic picks Stormsurge / Shadowflame; hybrid promotes Blackfire Torch + Cosmic Drive + Cryptbloom
  assert.ok(hybrid.core.some((c) => c.id === 2503));
  assert.ok(hybrid.core.some((c) => c.id === 4629));
  assert.ok(hybrid.core[0].reasons.some((r) => r.key === 'reason.metaCore'));
  // Meta boots (Ionian) and meta starter (Dark Seal + potion)
  assert.strictEqual(hybrid.boots?.id, 3158);
  assert.strictEqual(hybrid.starters[0]?.id, 1082);
  // Meta rune page & spells (Teleport over Ignite)
  assert.strictEqual(hybrid.runes?.primaryStyleId, 8200);
  assert.ok(hybrid.runes?.reasons.includes('reason.metaCore'));
  assert.deepStrictEqual(hybrid.spells.ids, [4, 12]);
});

test('engine falls back to pure algorithmic when meta sample is below threshold or absent', () => {
  const dbSmall = makeDb(makeMetaBuilds(META_MIN_GAMES - 5));
  const dbNone = makeDb(null);

  assert.strictEqual(getMetaRoleBuild(dbSmall, 'Ahri', 'MIDDLE'), null);
  const bSmall = recommendBuild(dbSmall, { championId: 'Ahri', enemyId: 'Zed', enemyIds: ['Zed'], role: 'MIDDLE' });
  const bNone = recommendBuild(dbNone, { championId: 'Ahri', enemyId: 'Zed', enemyIds: ['Zed'], role: 'MIDDLE' });

  assert.strictEqual(bSmall.metaUsed, false);
  assert.deepStrictEqual(bSmall.core.map((c) => c.id), bNone.core.map((c) => c.id));
  assert.strictEqual(bSmall.boots?.id, bNone.boots?.id);
  assert.deepStrictEqual(bSmall.spells.ids, bNone.spells.ids);
});

test('threats (anti-heal, CC tenacity) and personal learning stay active with meta builds', () => {
  const db = makeDb(makeMetaBuilds(60));
  const vsHealers = recommendBuild(db, {
    championId: 'Ahri',
    enemyId: 'Aatrox',
    enemyIds: ['Aatrox', 'Soraka'],
    role: 'MIDDLE',
  });
  const allRecommendedIds = [...vsHealers.core, ...vsHealers.situational].map((x) => x.id);
  assert.ok(allRecommendedIds.includes(3165), 'Morellonomicon should remain recommended vs healers');
  assert.strictEqual(vsHealers.runes?.selectedPerkIds[8], 5013, 'CC tenacity shard adaptation stays active');

  // Personal learning bonus stays active and attaches history reasons alongside meta data
  const learned = recommendBuild(db, {
    championId: 'Ahri',
    enemyId: 'Zed',
    enemyIds: ['Zed'],
    role: 'MIDDLE',
    history: [
      { id: '1', championId: 'Ahri', opponentId: 'Zed', enemies: [{ championId: 'Zed' }], items: [2503, 4646], win: true },
      { id: '2', championId: 'Ahri', opponentId: 'Zed', enemies: [{ championId: 'Zed' }], items: [2503, 4646], win: true },
      { id: '3', championId: 'Ahri', opponentId: 'Zed', enemies: [{ championId: 'Zed' }], items: [2503, 4646], win: true },
    ],
  });
  const torch = learned.core.find((x) => x.id === 2503);
  assert.ok(torch && torch.reasons.some((r) => r.key === 'build.historyWin'));
  assert.ok(torch && torch.reasons.some((r) => r.key === 'reason.metaCore'));
  assert.ok(learned.full.includes(4646));
});

test('Bayesian scoring and 60/40 blend weight empirical performance appropriately', () => {
  // Both 4/5 and 40/50 have 80% raw winrate; small sample shrinks closer to 0.5 prior
  const lowSample = bayesianWinRate(4, 5, 0.5, 10);
  const highSample = bayesianWinRate(40, 50, 0.5, 10);
  assert.ok(Math.abs(lowSample - 0.5) < Math.abs(highSample - 0.5));
  assert.ok(metaItemValue({ id: 2503, games: 40, wins: 25, pickRate: 0.6, winRate: 0.625 }, 0.52) > 5);
  assert.strictEqual(blendMetaScore(4, null), 4);
  assert.ok(Math.abs(blendMetaScore(2, 7) - 5) < 1e-9);
});

test('store and DatabaseService meta-builds cache helpers handle staleness and newest selection', async () => {
  const now = Date.parse('2026-12-15T12:00:00.000Z');
  const fresh: MetaBuilds = { patch: '15.24', generatedAt: new Date(now - META_REFRESH_MS + 60_000).toISOString(), sampleGames: 100, champions: {} };
  const stale: MetaBuilds = { patch: '15.24', generatedAt: new Date(now - META_REFRESH_MS - 60_000).toISOString(), sampleGames: 100, champions: {} };

  assert.strictEqual(isMetaBuildsStale(null, now), true);
  assert.strictEqual(isMetaBuildsStale(stale, now), true);
  assert.strictEqual(isMetaBuildsStale(fresh, now), false);
  assert.strictEqual(parseMetaBuilds('invalid json'), null);

  const picked = pickNewestMetaBuilds(JSON.stringify(fresh), JSON.stringify(stale));
  assert.strictEqual(picked?.generatedAt, fresh.generatedAt);

  const readLoaded = await readMetaBuilds(async (name) => (name === 'meta-builds.json' ? JSON.stringify(fresh) : null));
  assert.strictEqual(readLoaded?.patch, '15.24');
});

test('MetaAggregator filters invalid matches, applies SoloQ 1.0 vs Flex 0.65 weights, and aggregates stats', () => {
  assert.strictEqual(toMajorMinor('15.24.642.1234'), '15.24');
  const catalog: MetadataCatalog = {
    fullVersion: '15.24.1',
    patch: '15.24',
    champByKey: new Map([[103, 'Ahri']]),
    champIds: new Set(['Ahri']),
    legendaryIds: new Set([2503, 4629]),
    bootIds: new Set([3020, 3158]),
    bootUpgradeToBase: new Map([[3171, 3158]]),
    starterIds: new Set([1056]),
  };

  const agg = new MetaAggregator(catalog);
  const mkMatch = (overrides: Partial<NonNullable<RiotMatchDto['info']>>): RiotMatchDto => ({
    info: {
      gameVersion: '15.24.642.1',
      endOfGameResult: 'GameComplete',
      gameDuration: 1500,
      queueId: 420,
      participants: [
        {
          championId: 103,
          teamPosition: 'MIDDLE',
          win: true,
          item0: 2503,
          item1: 3171, // upgraded Ionian boots -> maps back to 3158
          item2: 4629,
          item3: 1056,
          item4: 0,
          item5: 0,
          summoner1Id: 4,
          summoner2Id: 12,
          perks: {
            statPerks: { offense: 5008, flex: 5008, defense: 5001 },
            styles: [
              { description: 'primaryStyle', style: 8200, selections: [{ perk: 8229 }, { perk: 8226 }, { perk: 8210 }, { perk: 8237 }] },
              { description: 'subStyle', style: 8100, selections: [{ perk: 8139 }, { perk: 8106 }] },
            ],
          },
        },
      ],
      ...overrides,
    },
  });

  // Should reject wrong patch, short duration (<900s), and incomplete games
  assert.strictEqual(agg.ingestMatch(mkMatch({ gameVersion: '15.23.1' })), false);
  assert.strictEqual(agg.ingestMatch(mkMatch({ gameDuration: 600 })), false);
  assert.strictEqual(agg.ingestMatch(mkMatch({ endOfGameResult: 'Abort_Unexpected' })), false);

  // Should accept 1 Solo/Duo win (weight 1.0) + 1 Flex loss (weight 0.65)
  assert.strictEqual(agg.ingestMatch(mkMatch({ queueId: 420 })), true);
  assert.strictEqual(agg.ingestMatch(mkMatch({
    queueId: 440,
    participants: [{ ...mkMatch({}).info!.participants![0], win: false }],
  })), true);

  const out = agg.buildOutput('2026-12-15T05:00:00.000Z');
  const ahriMid = out.champions.Ahri?.MIDDLE;
  assert.ok(ahriMid);
  assert.strictEqual(out.sampleGames, 2);
  assert.strictEqual(ahriMid.games, 1.65);
  assert.strictEqual(ahriMid.wins, 1);
  assert.ok(ahriMid.coreItems.some((c) => c.id === 2503));
  assert.strictEqual(ahriMid.boots[0].id, 3158);
  assert.deepStrictEqual(ahriMid.starters[0].ids, [1056]);
  assert.strictEqual(ahriMid.runes[0].selectedPerkIds.length, 9);
  assert.deepStrictEqual(ahriMid.spells[0].ids, [4, 12]);
});
