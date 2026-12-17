// Self-contained tests for ARAM data/spells/starters, local learning history filtering,
// live enemy armor/gold scoring, absent meta baseline, and metaBuilds validation.
import assert from 'node:assert';
import { test } from 'vitest';
import { buildItems, buildSummoners } from '../../../../src/core/data/builder/items.ts';
import { indexDatabase, parseMetaBuilds } from '../../../../src/core/data/store.ts';
import type { Champion, Db, Item, MetaBuilds, RuneData } from '../../../../src/core/data/types.ts';
import { blendMetaScore, META_BOOT_ABSENT, situational } from '../../../../src/core/engine/builds/itemScoring.ts';
import { recommendBuild } from '../../../../src/core/engine/builds/recommendBuild.ts';
import { pickBoots, pickStarters } from '../../../../src/core/engine/builds/starters.ts';
import { applyEnemyItems } from '../../../../src/core/engine/live/enemyItems.ts';
import type { Threats } from '../../../../src/core/engine/types.ts';
import { learningHistory } from '../../../../src/core/matches/learningEntries.ts';

function makeDbAndRaw() {
  const rawItems = {
    1056: { name: "Doran's Ring", description: '<stats>18 Ability Power</stats>', gold: { base: 400, total: 400, sell: 160, purchasable: true }, maps: { 11: true, 12: false }, tags: ['Lane'] },
    3112: { name: "Guardian's Orb", description: '<stats>50 Ability Power</stats>', gold: { base: 950, total: 950, sell: 665, purchasable: true }, maps: { 11: false, 12: true }, tags: ['Lane'] },
    2003: { name: 'Health Potion', description: 'Restores Health', gold: { base: 50, total: 50, sell: 20, purchasable: true }, maps: { 11: true, 12: true }, tags: ['Consumable'] },
    1001: { name: 'Boots', description: '<stats>25 Move Speed</stats>', gold: { base: 300, total: 300, sell: 210, purchasable: true }, maps: { 11: true, 12: true }, tags: ['Boots'], into: ['3020', '3158'] },
    3020: { name: "Sorcerer's Shoes", description: '<stats>45 Move Speed<br>12 Magic Penetration</stats>', gold: { base: 800, total: 1100, sell: 770, purchasable: true }, maps: { 11: true, 12: true }, tags: ['Boots'], from: ['1001'], into: ['3174'] },
    3158: { name: 'Ionian Boots of Lucidity', description: '<stats>45 Move Speed<br>10 Ability Haste</stats>', gold: { base: 600, total: 900, sell: 630, purchasable: true }, maps: { 11: true, 12: true }, tags: ['Boots'], from: ['1001'], into: ['3171'] },
    3135: { name: 'Void Staff', description: '<stats>95 Ability Power<br>40% Magic Penetration</stats>', gold: { base: 1000, total: 3000, sell: 2100, purchasable: true }, maps: { 11: true, 12: true }, tags: ['SpellDamage', 'MagicPenetration'] },
    4645: { name: 'Shadowflame', description: '<stats>110 Ability Power<br>15 Magic Penetration</stats>', gold: { base: 1000, total: 3200, sell: 2240, purchasable: true }, maps: { 11: true, 12: true }, tags: ['SpellDamage', 'MagicPenetration'] },
    6655: { name: "Luden's Companion", description: '<stats>100 Ability Power<br>600 Mana<br>20 Ability Haste</stats>', gold: { base: 1000, total: 2850, sell: 1995, purchasable: true }, maps: { 11: true, 12: true }, tags: ['SpellDamage', 'Mana', 'CooldownReduction'] },
    3075: { name: 'Thornmail', description: '<stats>75 Armor<br>150 Health</stats>', gold: { base: 1000, total: 2450, sell: 1715, purchasable: true }, maps: { 11: true, 12: true }, tags: ['Armor', 'Health'] },
    3071: { name: 'Black Cleaver', description: '<stats>40 Attack Damage<br>400 Health<br>20 Ability Haste</stats>', gold: { base: 1000, total: 3000, sell: 2100, purchasable: true }, maps: { 11: true, 12: true }, tags: ['Damage', 'Health'] },
  };
  const rawSummoners = {
    SummonerFlash: { id: 'SummonerFlash', key: '4', name: 'Flash', description: 'Teleport', cooldownBurn: '300', modes: ['CLASSIC', 'ARAM'], image: { full: 'SummonerFlash.png' } },
    SummonerSmite: { id: 'SummonerSmite', key: '11', name: 'Smite', description: 'Jungle', cooldownBurn: '90', modes: ['CLASSIC'], image: { full: 'SummonerSmite.png' } },
    SummonerDot: { id: 'SummonerDot', key: '14', name: 'Ignite', cooldownBurn: '180', modes: ['CLASSIC', 'ARAM'], image: { full: 'SummonerDot.png' } },
    SummonerSnowball: { id: 'SummonerSnowball', key: '32', name: 'Mark', cooldownBurn: '80', modes: ['ARAM'], image: { full: 'SummonerSnowball.png' } },
  };
  const items: Item[] = buildItems(rawItems);
  const summoners = buildSummoners(rawSummoners);
  const runes: RuneData = {
    trees: [{ id: 8100, key: 'Domination', nameEn: 'Domination', icon: '', slots: [[{ id: 8112, key: 'Electrocute', nameEn: 'Electrocute', icon: '' }], [], [], []] }],
    shards: [5008, 5005, 5007, 5010, 5001, 5011, 5013].map((id) => ({ id, icon: '' })),
  };
  const champions: Champion[] = [
    {
      id: 'Ahri', key: 103, tags: ['Mage', 'Assassin'], resource: 'MANA', info: { attack: 2, defense: 3, magic: 8, difficulty: 5 },
      stats: { hp: 590, armor: 21, spellblock: 30, attackrange: 550 }, positions: ['JUNGLE', 'MIDDLE'], positionRates: { JUNGLE: 0.6, MIDDLE: 0.4 },
      archetypes: ['BURST'], attackType: 'RANGED', damageType: 'AP',
      ratings: { damage: 3, toughness: 1, control: 2, mobility: 2, utility: 1, difficulty: 2 },
      passiveIcon: '', spells: [{ key: 'Q', cooldown: '6', cost: '60', range: '900', maxrank: 5, icon: '', labels: ['damage'] }],
      traits: { hardCC: 1, slow: 1, dash: 1, heal: 0, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 0, execute: 0, longRange: 1 },
      icon: '',
    },
  ];
  const db: Db = indexDatabase({ meta: { version: '16.5.1', builtAt: '2026-01-01T00:00:00Z', champions: 1, items: items.length }, champions, items, runes, summoners, metaBuilds: null });
  return db;
}

test('buildItems and buildSummoners support ARAM maps and Snowball while gating SR vs ARAM builds', () => {
  const db = makeDbAndRaw();
  const snowball = db.summoners.find((s) => s.id === 32);
  assert.ok(snowball && snowball.aramOnly === true);
  assert.strictEqual(db.summoners.find((s) => s.id === 4)?.aramOnly, undefined);

  const aram = recommendBuild(db, { championId: 'Ahri', role: 'ARAM' });
  assert.ok(!aram.spells.ids.includes(11)); // No Smite in ARAM
  assert.ok(aram.starters.some((s) => s.id === 3112)); // Guardian's Orb in ARAM

  const jungle = recommendBuild(db, { championId: 'Ahri', role: 'JUNGLE' });
  assert.ok(jungle.spells.ids.includes(11)); // Smite in SR Jungle
  assert.ok(!jungle.starters.some((s) => s.id === 3112)); // No ARAM Guardian's Orb in SR
});

test('pickStarters groups duplicate item IDs and enforces 500g cap on SR meta starters', () => {
  const db = makeDbAndRaw();
  const metaRole = {
    games: 100,
    wins: 55,
    winRate: 0.55,
    coreItems: [],
    boots: [],
    starters: [
      { ids: [3112, 2003], games: 60, wins: 35, pickRate: 0.6, winRate: 0.58 }, // Guardian's Orb (map 12) + 950g
      { ids: [1056, 2003, 2003], games: 40, wins: 22, pickRate: 0.4, winRate: 0.55 },
    ],
    runes: [],
    spells: [],
  };
  const srStarters = pickStarters(db, 'mage-burst', 'MIDDLE', db.byId.Ahri, metaRole);
  assert.strictEqual(srStarters.find((s) => s.id === 3112), undefined);
  assert.deepStrictEqual(srStarters, [{ id: 1056, count: 1 }, { id: 2003, count: 2 }]);
});

test('learningHistory excludes ARAM entries from local history as well as client matches', () => {
  const db = makeDbAndRaw();
  const local = [
    { id: '1', championId: 'Ahri', opponentId: null, items: [], enemies: [], win: true, queueId: 420, role: 'MIDDLE' },
    { id: '2', championId: 'Ahri', opponentId: null, items: [], enemies: [], win: true, queueId: 450, role: 'ARAM' },
    { id: '3', championId: 'Ahri', opponentId: null, items: [], enemies: [], win: false, queueId: null, role: 'ARAM' },
  ];
  const merged = learningHistory(db, local, [], 'me');
  assert.deepStrictEqual(merged.map((e) => e.id), ['1']);
});

test('situational does not apply penVsTanks with live low-defence enemies and absentMetaScore penalizes absent boots', () => {
  const db = makeDbAndRaw();
  const voidStaff = db.itemById[3135];
  const threats: Threats = {
    ad: 0, ap: 1, healing: 0, shields: 0, tanks: 0.5, burstAD: 0, burstAP: 0, cc: 0, autoAttack: 0,
    empty: false, live: true, defence: { mr: 35, armor: 40, hp: 1400 }, pen: { armor: 0, magic: 0 },
  };
  const reasons = situational(voidStaff, 'mage-burst', threats);
  assert.ok(!reasons.some((r) => r.key === 'build.penVsTanks'));

  // blendMetaScore and pickBoots monotonic penalty when a boot is absent from high-elo meta
  assert.strictEqual(blendMetaScore(4, null), 4);
  assert.ok(blendMetaScore(5, null, META_BOOT_ABSENT) < blendMetaScore(5, 4.5, META_BOOT_ABSENT));

  const metaWithSorc = {
    games: 100,
    wins: 55,
    winRate: 0.55,
    coreItems: [],
    boots: [{ id: 3020, games: 90, wins: 52, pickRate: 0.9, winRate: 0.578 }],
    starters: [],
    runes: [],
    spells: [],
  };
  const boots = pickBoots(db, 'mage-burst', threats, false, metaWithSorc);
  assert.strictEqual(boots?.id, 3020);
});

test('parseMetaBuilds rejects invalid dates/sampleGames and applyEnemyItems ignores tank gold in damage-split share', () => {
  assert.strictEqual(parseMetaBuilds(JSON.stringify({ patch: '16.5', generatedAt: 'not-a-date', sampleGames: 100, champions: {} })), null);
  assert.strictEqual(parseMetaBuilds(JSON.stringify({ patch: '16.5', generatedAt: '2026-01-01T00:00:00Z', sampleGames: 'bad', champions: {} })), null);
  const valid: MetaBuilds = { patch: '16.5', generatedAt: '2026-01-01T00:00:00Z', sampleGames: 100, champions: {} };
  assert.ok(parseMetaBuilds(JSON.stringify(valid)));

  const db = makeDbAndRaw();
  const baseThreats: Threats = {
    ad: 0.5, ap: 0.5, healing: 0, shields: 0, tanks: 0, burstAD: 0, burstAP: 0, cc: 0, autoAttack: 0,
    empty: false, live: false, pen: { armor: 0, magic: 0 },
  };
  // Tank buys 3x Thornmail (heavy total gold spent) while mage buys 1x Luden's (offensive AP gold) vs pure Luden's:
  // with itemShare scaling by (ad + ap), adding pure armor items (0 AD/AP) should NOT raise itemShare.
  const onlyAp = applyEnemyItems(db, baseThreats, { Ahri: [6655] });
  const apPlusTankArmor = applyEnemyItems(db, baseThreats, { Ahri: [6655], Tank: [3075, 3075, 3075] });
  assert.strictEqual(onlyAp.ap, apPlusTankArmor.ap);
});
