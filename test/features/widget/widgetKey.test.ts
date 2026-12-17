// Tests for widgetKey exact gold threshold sensitivity and primitive rank serialization.
import assert from 'node:assert';
import { test } from 'vitest';
import type { PlayingGame } from '../../../src/core/live/types.ts';
import { widgetKey } from '../../../src/features/widget/widgetKey.ts';

function gameWith(gold: number, tier: string | null = 'DIAMOND', wins = 50): PlayingGame {
  return {
    result: null,
    gameTime: 600,
    gameMode: 'CLASSIC',
    me: {
      championId: 'Jinx', name: 'Me#EUW', puuid: null, team: 'ORDER', position: 'BOTTOM',
      rank: null, level: 7, dead: false, respawn: 0, spells: [4, 21], keystone: 8008,
      items: [1055], itemGold: 450, scores: {}, gold, runes: null, stats: {}, abilities: {},
    },
    allies: [],
    enemies: [
      {
        championId: 'Caitlyn',
        name: 'Enemy#EUW',
        puuid: null,
        team: 'CHAOS',
        position: 'BOTTOM',
        rank: tier ? { tier, division: 'II', lp: 42, wins, losses: 40 } : null,
        ranks: tier ? { solo: { tier, division: 'II', lp: 42, wins, losses: 40 }, flex: null } : null,
        level: 7,
        dead: false,
        respawn: 0,
        spells: [4, 21],
        keystone: 8008,
        items: [],
        itemGold: 0,
        scores: { kills: 1, deaths: 0, assists: 0 },
      },
    ],
    objectives: {
      ally: { kills: 0, dragons: [], barons: 0, heralds: 0, grubs: 0, atakhan: 0, towers: 0, inhibs: 0 },
      enemy: { kills: 0, dragons: [], barons: 0, heralds: 0, grubs: 0, atakhan: 0, towers: 0, inhibs: 0 },
    },
    feed: [],
  };
}

test('widgetKey updates immediately on exact gold crossings without 50g bucketing', () => {
  assert.notStrictEqual(widgetKey(gameWith(874)), widgetKey(gameWith(875)));
});

test('widgetKey serializes Rank objects with primitive fields and never [object Object]', () => {
  const k1 = widgetKey(gameWith(500, 'DIAMOND', 50));
  const k2 = widgetKey(gameWith(500, 'MASTER', 50));
  const k3 = widgetKey(gameWith(500, 'DIAMOND', 51));
  assert.strictEqual(k1.includes('[object Object]'), false);
  assert.notStrictEqual(k1, k2);
  assert.notStrictEqual(k1, k3);
});
