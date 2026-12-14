// Game mode gating, match roster with ranks and its merge into live data (needs `npm run fetch-data`).
import { test } from 'vitest';
import assert from 'node:assert';
import { loadDatabase } from '../../helpers.ts';
import { LcuWatcher } from '../../../src/core/lcu/LcuWatcher.ts';

const db = loadDatabase();
const session = (id, extra = {}) => ({ gameData: { queue: { id, gameMode: id === 450 ? 'ARAM' : 'CLASSIC' }, ...extra } });

// A custom game as the gameflow session reports it: no queue id, map and game mode on the queue.
const customSession = (mapId, gameMode) => ({ gameData: { isCustomGame: true, queue: { id: -1, mapId, gameMode } }, map: { id: mapId, gameMode } });

test('the watcher roster takes the role the player chooses in Draft later', () => {
  const sent = [];
  const watcher = new LcuWatcher({ getDb: () => null, getPuuid: () => 'me', send: (channel, payload) => sent.push([channel, payload]) });
  watcher.setRoster([{ puuid: 'me', championId: 'Ahri', team: 'ORDER', position: null, rank: null }]);

  watcher.setMyRole('JUNGLE');

  assert.strictEqual(watcher.roster[0].position, 'JUNGLE');
  assert.deepStrictEqual(sent.at(-1), ['lcu:roster', watcher.roster]);
});

test('champ select loads Solo/Duo and Flex ranks for allies whose puuid is visible', async () => {
  const events: ((e: { uri: string; eventType: string; data: unknown }) => void)[] = [];
  const lcu = {
    start() {},
    onStatus() {},
    onEvent(fn: (e: { uri: string; eventType: string; data: unknown }) => void) { events.push(fn); },
    async get(uri: string) {
      if (uri === '/lol-ranked/v1/ranked-stats/ally-1') {
        return { queueMap: {
          RANKED_SOLO_5x5: { tier: 'EMERALD', division: 'III', leaguePoints: 34, wins: 20, losses: 15 },
          RANKED_FLEX_SR: { tier: 'PLATINUM', division: 'I', leaguePoints: 72, wins: 12, losses: 8 },
        } };
      }
      return [];
    },
    async request() { return null; },
  };
  const minDb = { byId: {}, byKey: {}, champions: [], items: [], runes: { trees: [], shards: [] }, summoners: [] } as never;
  const watcher = new LcuWatcher({ lcu, getDb: () => minDb, send() {} });
  events[0]({
    uri: '/lol-champ-select/v1/session',
    eventType: 'Update',
    data: {
      gameId: 777,
      localPlayerCellId: 0,
      myTeam: [{ cellId: 0, championId: 0, assignedPosition: 'middle', puuid: 'ally-1' }],
      theirTeam: [{ cellId: 5, championId: 0, assignedPosition: '' }],
      actions: [],
    },
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(watcher.draft?.myTeam[0].ranks?.solo?.tier, 'EMERALD');
  assert.strictEqual(watcher.draft?.myTeam[0].ranks?.flex?.tier, 'PLATINUM');
  assert.strictEqual(watcher.draft?.theirTeam[0].ranks, null);
});
