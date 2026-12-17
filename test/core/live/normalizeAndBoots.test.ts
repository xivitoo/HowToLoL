// Self-contained tests for item stack expansion in normalize() and BootsTracker upgrade threshold vs Elixir + Control Ward.
import assert from 'node:assert';
import { test } from 'vitest';
import { indexDatabase } from '../../../src/core/data/store.ts';
import type { Champion, Db, Item, RuneData, SummonerSpell } from '../../../src/core/data/types.ts';
import { BootsTracker } from '../../../src/core/live/BootsTracker.ts';
import { normalize } from '../../../src/core/live/normalize.ts';
import type { LiveGame } from '../../../src/core/live/types.ts';

function makeDb(): Db {
  const runes: RuneData = { trees: [], shards: [] };
  const summoners: SummonerSpell[] = [{ id: 4, key: 'SummonerFlash', nameEn: 'Flash', cooldown: '300', icon: '' }];
  const items: Item[] = [
    { id: 1001, nameEn: 'Boots', category: 'boots', tags: ['Boots'], gold: { base: 300, total: 300, sell: 210 }, from: [], into: [3158], features: { stats: { ms: 25 }, flags: {}, passives: [] }, icon: '' },
    { id: 3158, nameEn: 'Ionian Boots of Lucidity', category: 'boots-upgrade', tags: ['Boots'], gold: { base: 600, total: 900, sell: 630 }, from: [1001], into: [], features: { stats: { ms: 45, haste: 10 }, flags: {}, passives: [] }, icon: '' },
    { id: 2003, nameEn: 'Health Potion', category: 'consumable', tags: [], gold: { base: 50, total: 50, sell: 20 }, from: [], into: [], features: { stats: {}, flags: {}, passives: [] }, icon: '' },
    { id: 2055, nameEn: 'Control Ward', category: 'consumable', tags: [], gold: { base: 75, total: 75, sell: 30 }, from: [], into: [], features: { stats: {}, flags: {}, passives: [] }, icon: '' },
    { id: 3031, nameEn: 'Infinity Edge', category: 'legendary', tags: [], gold: { base: 3600, total: 3600, sell: 2520 }, from: [], into: [], features: { stats: { ad: 70 }, flags: {}, passives: [] }, icon: '' },
  ];
  const champions: Champion[] = [
    {
      id: 'Jinx', key: 222, tags: ['Marksman'], resource: 'MANA', info: { attack: 8, defense: 3, magic: 2, difficulty: 4 },
      stats: { hp: 600, armor: 26, spellblock: 30, attackrange: 550 }, positions: ['BOTTOM'], positionRates: { BOTTOM: 1 },
      archetypes: ['MARKSMAN'], attackType: 'RANGED', damageType: 'AD',
      ratings: { damage: 3, toughness: 1, control: 1, mobility: 1, utility: 1, difficulty: 2 },
      passiveIcon: '', spells: [],
      traits: { hardCC: 0, slow: 0, dash: 0, heal: 0, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 0, execute: 0, longRange: 0 },
      icon: '',
    },
  ];
  return indexDatabase({ meta: { version: '16.5.1', builtAt: '2026-01-01T00:00:00Z', champions: 1, items: items.length }, champions, items, runes, summoners, metaBuilds: null });
}

test('normalize expands stacked consumable counts for accurate itemGold and BootsTracker ignores Elixir+Control Ward spend', () => {
  const db = makeDb();
  const raw = {
    activePlayer: { riotId: 'Me#EUW', currentGold: 500, championStats: {}, abilities: {} },
    allPlayers: [
      {
        riotId: 'Me#EUW',
        rawChampionName: 'game_character_displayname_Jinx',
        team: 'ORDER',
        position: 'BOTTOM',
        level: 10,
        items: [
          { itemID: 2003, count: 2 },
          { itemID: 2055, count: 2 },
        ],
        scores: {},
      },
    ],
    gameData: { gameTime: 900, gameMode: 'CLASSIC' },
    events: { Events: [] },
  };
  const live = normalize(raw, db);
  assert.deepStrictEqual(live.me?.items, [2003, 2003, 2055, 2055]);
  assert.strictEqual(live.me?.itemGold, 250);

  // BootsTracker: with hidden plain boots (1001), spending 575g (Elixir 500 + hidden Control Ward 75) stays unfinished,
  // whereas spending 600g (cheapest boot upgrade) marks hidden boots as finished.
  const tracker = new BootsTracker();
  const g = (t: number, items: number[], gold: number): LiveGame => ({
    result: null, gameTime: t, gameMode: 'CLASSIC', allies: [], enemies: [],
    objectives: { ally: { kills: 0, dragons: [], barons: 0, heralds: 0, grubs: 0, atakhan: 0, towers: 0, inhibs: 0 }, enemy: { kills: 0, dragons: [], barons: 0, heralds: 0, grubs: 0, atakhan: 0, towers: 0, inhibs: 0 } },
    feed: [],
    me: {
      championId: 'Jinx', name: 'Me#EUW', puuid: null, team: 'ORDER', position: 'BOTTOM',
      rank: null, level: 11, dead: false, respawn: 0, spells: [4], keystone: null,
      items, itemGold: 0, scores: {}, gold, runes: null, stats: {}, abilities: {},
    },
  });

  tracker.track(g(900, [3031], 1000), db);
  const withPlain = tracker.track(g(903, [3031], 700), db); // 300g -> plain hidden boots
  assert.deepStrictEqual(withPlain.me?.hiddenBoots, { id: 1001, finished: false });

  const afterElixirWard = tracker.track(g(906, [3031], 125), db); // 575g spent -> NOT upgrade
  assert.deepStrictEqual(afterElixirWard.me?.hiddenBoots, { id: 1001, finished: false });

  tracker.track(g(1000, [3031], 1000), db);
  const afterUpgrade = tracker.track(g(1003, [3031], 400), db); // 600g spent -> finished upgrade
  assert.deepStrictEqual(afterUpgrade.me?.hiddenBoots, { id: null, finished: true });
});
