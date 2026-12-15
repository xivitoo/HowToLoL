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
  watcher.stop();
});

test('rune updates sync in real time from pages events and polling without duplicate emits', async () => {
  const statusListeners: ((s: { connected: boolean }) => void)[] = [];
  const events: ((e: { uri: string; eventType: string; data: unknown }) => void)[] = [];
  const sent: [string, unknown][] = [];
  let currentPage = {
    name: 'Old Page',
    primaryStyleId: 8000,
    subStyleId: 8200,
    selectedPerkIds: [8005, 9111, 9104, 8014, 8226, 8210, 5008, 5008, 5001],
  };

  const lcu = {
    start() {},
    onStatus(fn: (s: { connected: boolean }) => void) { statusListeners.push(fn); },
    onEvent(fn: (e: { uri: string; eventType: string; data: unknown }) => void) { events.push(fn); },
    async get(uri: string) {
      if (uri === '/lol-perks/v1/currentpage') return currentPage;
      if (uri === '/lol-gameflow/v1/gameflow-phase') return 'ChampSelect';
      if (uri === '/lol-champ-select/v1/session') {
        return {
          gameId: 888,
          localPlayerCellId: 0,
          myTeam: [{ cellId: 0, championId: 103, assignedPosition: 'middle' }],
          theirTeam: [],
          actions: [],
        };
      }
      return [];
    },
    async request() { return null; },
  };
  const minDb = { byId: {}, byKey: { 103: { id: 'Ahri', key: '103', name: 'Ahri', roles: ['MIDDLE'] } }, champions: [], items: [], runes: { trees: [], shards: [] }, summoners: [] } as never;
  const watcher = new LcuWatcher({ lcu, getDb: () => minDb, send: (ch, payload) => sent.push([ch, payload]), runePollMs: 25 });

  statusListeners[0]({ connected: true });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(watcher.draft?.myRunes?.selectedPerkIds[0], 8005);

  // Editing an active page emits /lol-perks/v1/pages/<id> in LCU.
  currentPage = {
    name: 'Edited Page',
    primaryStyleId: 8100,
    subStyleId: 8200,
    selectedPerkIds: [8112, 8139, 8138, 8135, 8226, 8210, 5008, 5008, 5001],
  };
  events[0]({ uri: '/lol-perks/v1/pages/12', eventType: 'Update', data: { ...currentPage, current: true } });
  assert.strictEqual(watcher.draft?.myRunes?.selectedPerkIds[0], 8112);

  // Polling catches a shard edit even when no WebSocket event fires.
  const draftEmitsBefore = sent.filter(([ch]) => ch === 'lcu:draft').length;
  currentPage = {
    ...currentPage,
    selectedPerkIds: [8112, 8139, 8138, 8135, 8226, 8210, 5008, 5008, 5013],
  };
  await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(watcher.draft?.myRunes?.selectedPerkIds[8], 5013);
  const draftEmitsAfterChange = sent.filter(([ch]) => ch === 'lcu:draft').length;
  assert.strictEqual(draftEmitsAfterChange, draftEmitsBefore + 1);

  // Subsequent poll ticks with unchanged runes do not emit duplicate draft snapshots.
  await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(sent.filter(([ch]) => ch === 'lcu:draft').length, draftEmitsAfterChange);

  watcher.stop();
});
