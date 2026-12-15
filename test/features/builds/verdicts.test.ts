import { test } from 'vitest';
import assert from 'node:assert';
import { runeVerdict } from '../../../src/features/builds/verdicts.ts';
import { ClientService } from '../../../src/features/client/ClientService.ts';
import { ExportService } from '../../../src/features/builds/ExportService.ts';

const rec = {
  primaryStyleId: 8100,
  subStyleId: 8200,
  selectedPerkIds: [8112, 8139, 8138, 8135, 8226, 8210, 5008, 5008, 5001],
  reasons: [],
};

test('runeVerdict detects exact match, shard/minor differences, and keystone mismatch', () => {
  assert.strictEqual(runeVerdict(rec, null), null);
  assert.strictEqual(
    runeVerdict(rec, { subStyleId: 8200, selectedPerkIds: [8112, 8139, 8138, 8135, 8226, 8210, 5008, 5008, 5001] }),
    'match',
  );
  assert.strictEqual(
    runeVerdict(rec, { subStyleId: 8200, selectedPerkIds: [8112, 8139, 8138, 8135, 8226, 8210, 5008, 5008, 5013] }),
    'sameKeystone',
  );
  assert.strictEqual(
    runeVerdict(rec, { subStyleId: 8000, selectedPerkIds: [8112, 8139, 8138, 8135, 9111, 8014, 5008, 5008, 5001] }),
    'sameKeystone',
  );
  assert.strictEqual(
    runeVerdict(rec, { subStyleId: 8200, selectedPerkIds: [8010, 9111, 9104, 8014, 8226, 8210, 5008, 5008, 5001] }),
    'differs',
  );
});

test('ExportService.runePage updates ClientService draft.myRunes immediately from differs to match', async () => {
  let eventCb: ((e: { uri: string; eventType: string; data: unknown }) => void) | null = null;
  let activePage = {
    name: 'Old',
    primaryStyleId: 8000,
    subStyleId: 8400,
    selectedPerkIds: [8010, 9111, 9104, 8014, 8444, 8451, 5008, 5008, 5001],
    current: true,
  };
  const connection = {
    start() {},
    onStatus() {},
    onEvent(fn: (e: { uri: string; eventType: string; data: unknown }) => void) { eventCb = fn; },
    async get(uri: string) {
      if (uri === '/lol-perks/v1/currentpage') return activePage;
      if (uri === '/lol-perks/v1/pages') return [activePage];
      return [];
    },
    async request(method: string, uri: string, body?: unknown) {
      if (method === 'POST' && uri === '/lol-perks/v1/pages') {
        activePage = { ...(body as typeof activePage), current: true };
        return { ...activePage, id: 99 };
      }
      return null;
    },
  };
  const minDb = { byId: {}, byKey: { 103: { id: 'Ahri', key: '103', name: 'Ahri', roles: ['MIDDLE'] } }, champions: [], items: [], runes: { trees: [], shards: [] }, summoners: [] } as never;
  const client = new ClientService(connection, () => minDb, () => null);
  const exports = new ExportService(client, {} as never, { value: { flashOnD: true } } as never);

  eventCb?.({
    uri: '/lol-champ-select/v1/session',
    eventType: 'Update',
    data: {
      gameId: 901,
      localPlayerCellId: 0,
      myTeam: [{ cellId: 0, championId: 103, assignedPosition: 'middle' }],
      theirTeam: [],
      actions: [],
    },
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(runeVerdict(rec, client.store.get().draft?.myRunes), 'differs');

  await exports.runePage(rec, 'Ahri');
  assert.strictEqual(runeVerdict(rec, client.store.get().draft?.myRunes), 'match');
});
