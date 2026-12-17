// Tests for neutral objective timers surviving >40-event feed truncation and excluding Atakhan.
import assert from 'node:assert';
import { test } from 'vitest';
import { readEvents } from '../../../src/core/live/events.ts';
import type { PlayingGame } from '../../../src/core/live/types.ts';
import { computeObjectives } from '../../../src/features/widget/hooks/useObjectiveTimers.ts';

test('readEvents preserves lastDragonAt/lastBaronAt past 40-event feed truncation and computeObjectives computes timers without atakhan', () => {
  const players = [
    { name: 'Ally1#EUW', championId: 'Ahri' },
    { name: 'Enemy1#EUW', championId: 'Zed' },
  ];
  const events: Record<string, unknown>[] = [
    { EventName: 'DragonKill', EventTime: 400, KillerName: 'Ally1', DragonType: 'Hextech', Stolen: 'False' },
    { EventName: 'BaronKill', EventTime: 1300, KillerName: 'Enemy1', Stolen: 'False' },
  ];
  // Push >40 champion kills so both neutral objective events fall out of the 40-event feed slice.
  for (let i = 0; i < 45; i++) {
    events.push({ EventName: 'ChampionKill', EventTime: 1310 + i, KillerName: 'Ally1', VictimName: 'Enemy1' });
  }
  const raw = {
    allPlayers: [
      { riotId: 'Ally1#EUW', riotIdGameName: 'Ally1', summonerName: 'Ally1', team: 'ORDER' },
      { riotId: 'Enemy1#EUW', riotIdGameName: 'Enemy1', summonerName: 'Enemy1', team: 'CHAOS' },
    ],
    events: { Events: events },
  };
  const parsed = readEvents(raw, players);
  assert.strictEqual(parsed.feed.length, 40);
  assert.strictEqual(parsed.feed.some((e) => e.type === 'dragons' || e.type === 'barons'), false);
  assert.strictEqual(parsed.ORDER.lastDragonAt, 400);
  assert.strictEqual(parsed.ORDER.lastDragonType, 'Hextech');
  assert.strictEqual(parsed.CHAOS.lastBaronAt, 1300);

  const game = {
    result: null,
    gameTime: 1400,
    gameMode: 'CLASSIC',
    me: {
      championId: 'Ahri', name: 'Ally1#EUW', puuid: null, team: 'ORDER', position: 'MIDDLE',
      rank: null, level: 14, dead: false, respawn: 0, spells: [], keystone: null, items: [], itemGold: 0, scores: {},
      gold: 0, runes: null, stats: {}, abilities: {},
    },
    allies: [],
    enemies: [],
    objectives: { ally: parsed.ORDER, enemy: parsed.CHAOS },
    feed: parsed.feed.map((e) => ({ ...e, team: e.team === 'ORDER' ? 'ally' as const : e.team === 'CHAOS' ? 'enemy' as const : null })),
  } satisfies PlayingGame;

  const timers = computeObjectives(game, 1400);
  const dragon = timers.find((t) => t.kind === 'dragon');
  const baron = timers.find((t) => t.kind === 'baron');
  assert.ok(dragon);
  assert.strictEqual(dragon.spawnAt, 700);
  assert.strictEqual(dragon.dotColor, '#3fd0e0');
  assert.ok(baron);
  assert.strictEqual(baron.spawnAt, 1660);
  assert.strictEqual(timers.some((t) => (t.kind as string) === 'atakhan'), false);
});
