// Game mode gating, match roster with ranks and its merge into live data (needs `npm run fetch-data`).
import { test } from 'vitest';
import type { Db } from '../../../src/core/data/types.ts';
import type { Lcu, RosterEntry } from '../../../src/core/lcu/types.ts';
import assert from 'node:assert';
import { loadDatabase, fixture } from '../../helpers.ts';
import { fetchRoster, rankFrom, ranksFrom, withMyPosition } from '../../../src/core/lcu/roster.ts';

const db = loadDatabase();
const session = (id, extra = {}) => ({ gameData: { queue: { id, gameMode: id === 450 ? 'ARAM' : 'CLASSIC' }, ...extra } });

// A custom game as the gameflow session reports it: no queue id, map and game mode on the queue.
const customSession = (mapId, gameMode) => ({ gameData: { isCustomGame: true, queue: { id: -1, mapId, gameMode } }, map: { id: mapId, gameMode } });

test('the player without a position takes the role chosen in Draft', () => {
  const roster = fixture<RosterEntry[]>([{ puuid: 'me', championId: 'Ahri', position: null }, { puuid: 'bot', championId: 'Annie', position: null }]);

  const filled = withMyPosition(roster, 'me', 'TOP');

  assert.deepStrictEqual(filled.map((p) => p.position), ['TOP', null]);
});

test('an assigned position wins over the role chosen in Draft', () => {
  const roster = fixture<RosterEntry[]>([{ puuid: 'me', championId: 'Ahri', position: 'MIDDLE' }]);

  assert.strictEqual(withMyPosition(roster, 'me', 'TOP')[0].position, 'MIDDLE');
});

test('ranked stats are read for the game\'s queue', () => {
  const stats = { queueMap: {
    RANKED_SOLO_5x5: { tier: 'GOLD', division: 'II', leaguePoints: 45, wins: 60, losses: 50 },
    RANKED_FLEX_SR: { tier: 'MASTER', division: 'NA', leaguePoints: 120, wins: 10, losses: 2 },
  } };
  assert.deepStrictEqual(rankFrom(stats, 'RANKED_SOLO_5x5'), { tier: 'GOLD', division: 'II', lp: 45, wins: 60, losses: 50 });
  assert.strictEqual(rankFrom(stats, 'RANKED_FLEX_SR').division, null);
  assert.strictEqual(rankFrom({ queueMap: { RANKED_SOLO_5x5: { tier: 'NONE' } } }, 'RANKED_SOLO_5x5').tier, null);
  assert.deepStrictEqual(rankFrom({ queueMap: { RANKED_SOLO_5x5: { tier: '', previousSeasonEndTier: 'SILVER', previousSeasonEndDivision: 'III' } } }, 'RANKED_SOLO_5x5').previous, { tier: 'SILVER', division: 'III' });
});

test('ranksFrom reads both Solo/Duo and Flex queues together', () => {
  const stats = { queueMap: {
    RANKED_SOLO_5x5: { tier: 'GOLD', division: 'II', leaguePoints: 45, wins: 60, losses: 50 },
    RANKED_FLEX_SR: { tier: 'PLATINUM', division: 'IV', leaguePoints: 18, wins: 22, losses: 19 },
  } };
  assert.deepStrictEqual(ranksFrom(stats), {
    solo: { tier: 'GOLD', division: 'II', lp: 45, wins: 60, losses: 50 },
    flex: { tier: 'PLATINUM', division: 'IV', lp: 18, wins: 22, losses: 19 },
  });
});

test('fetchRoster retrieves both Solo/Duo and Flex ranks for allies and enemies', async () => {
  const fakeDb = fixture<Db>({ byKey: { 103: { id: 'Ahri' }, 222: { id: 'Jinx' } } });
  const lcu = fixture<Lcu>({
    async get(uri: string) {
      if (uri.endsWith('ally-1')) {
        return { queueMap: {
          RANKED_SOLO_5x5: { tier: 'EMERALD', division: 'II', leaguePoints: 50, wins: 30, losses: 20 },
          RANKED_FLEX_SR: { tier: 'DIAMOND', division: 'IV', leaguePoints: 12, wins: 15, losses: 10 },
        } };
      }
      return { queueMap: {
        RANKED_SOLO_5x5: { tier: 'PLATINUM', division: 'I', leaguePoints: 80, wins: 18, losses: 12 },
        RANKED_FLEX_SR: { tier: 'GOLD', division: 'III', leaguePoints: 40, wins: 9, losses: 7 },
      } };
    },
  });
  const roster = await fetchRoster(lcu, {
    gameData: {
      teamOne: [{ puuid: 'ally-1', championId: 103, selectedPosition: 'MIDDLE' }],
      teamTwo: [{ puuid: 'enemy-1', championId: 222, selectedPosition: 'BOTTOM' }],
    },
  }, fakeDb, 'RANKED_SOLO_5x5');
  assert.strictEqual(roster?.[0].ranks?.solo?.tier, 'EMERALD');
  assert.strictEqual(roster?.[0].ranks?.flex?.tier, 'DIAMOND');
  assert.strictEqual(roster?.[1].ranks?.solo?.tier, 'PLATINUM');
  assert.strictEqual(roster?.[1].ranks?.flex?.tier, 'GOLD');
});
