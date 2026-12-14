// Client match history, player analysis, live events and per-account settings (needs `npm run fetch-data`).
import { test } from 'vitest';
import assert from 'node:assert';
import { loadDatabase, nodeStorage, tempDir } from '../../helpers.ts';
import { Settings } from '../../../src/core/settings/Settings.ts';

const db = loadDatabase();
const key = (id) => db.byId[id].key;
const itemId = (n) => db.items.find((i) => i.nameEn === n).id;

// A raw /lol-match-history game: the player (puuid "me") is participant 1 on team 100.
function rawGame({ id = 1, queueId = 420, win = true, champ = 'Ahri', duration = 1800, created = 1000, full = true, lane = 'MIDDLE', k = 8, d = 3, a = 6 } = {}) {
  const lanes = [['TOP', 'SOLO'], ['JUNGLE', 'NONE'], ['MIDDLE', 'SOLO'], ['BOTTOM', 'DUO_CARRY'], ['BOTTOM', 'DUO_SUPPORT']];
  const champs = ['Garen', 'LeeSin', 'Zed', 'Jinx', 'Thresh', 'Darius', 'Vi', 'Syndra', 'Caitlyn', 'Lulu'];
  const participants = [];
  for (let i = 0; i < (full ? 10 : 1); i += 1) {
    const mine = i === 0;
    const team = i < 5 ? 100 : 200;
    const [l, r] = mine ? [lane, 'SOLO'] : lanes[i % 5];
    participants.push({
      participantId: i + 1, teamId: team, championId: key(mine ? champ : champs[i]), spell1Id: 4, spell2Id: 14,
      timeline: { lane: l, role: r },
      stats: {
        win: team === 100 ? win : !win, kills: mine ? k : 3, deaths: mine ? d : 4, assists: mine ? a : 5,
        item0: itemId("Luden's Echo"), item1: itemId('Sorcerer\'s Shoes'), item6: 3340,
        totalMinionsKilled: mine ? 210 : 150, neutralMinionsKilled: 4, goldEarned: 12000, totalDamageDealtToChampions: mine ? 30000 : 15000, visionScore: 20, champLevel: 16,
      },
    });
  }
  const swap = { 1: 3, 3: 1 };
  if (full) { participants[0].timeline.lane = lane; participants[2].timeline.lane = 'BOTTOM'; participants[2].timeline.role = 'DUO_CARRY'; }
  return {
    gameId: id, queueId, gameMode: queueId === 450 ? 'ARAM' : 'CLASSIC', gameCreation: created, gameDuration: duration, gameVersion: '16.21.123.4567',
    participantIdentities: participants.map((p) => ({ participantId: p.participantId, player: { puuid: p.participantId === 1 ? 'me' : `p${p.participantId}`, gameName: `Player${swap[p.participantId] || p.participantId}`, tagLine: 'EUNE' } })),
    participants,
    teams: [{ teamId: 100, win: win ? 'Win' : 'Fail', dragonKills: 3, baronKills: 1, towerKills: 8 }, { teamId: 200, win: win ? 'Fail' : 'Win', dragonKills: 1 }],
  };
}

test('account settings are kept per profile, shared settings stay shared', async () => {
  const storage = nodeStorage(tempDir());
  const s = await new Settings(storage).load();
  s.set({ pool: { TOP: ['Garen'] }, language: 'en' });
  await s.useProfile('profiles/a');
  assert.deepStrictEqual(s.get('pool'), { TOP: ['Garen'] }, 'the first account inherits the old pool');
  s.set({ pool: { TOP: ['Darius'] }, alwaysOnTop: true });
  await s.useProfile('profiles/b');
  assert.deepStrictEqual(s.get('pool').TOP, [], 'a new account starts empty');
  assert.strictEqual(s.get('alwaysOnTop'), true);
  await s.useProfile('profiles/a');
  assert.deepStrictEqual(s.get('pool'), { TOP: ['Darius'] });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual((await new Settings(storage).load()).get('language'), 'en');
});

test('only Spanish and English languages are kept, unsupported codes fall back to English', async () => {
  const storage = nodeStorage(tempDir());
  await storage.write('settings.json', JSON.stringify({ language: 'de' }));
  const s = await new Settings(storage).load();
  assert.strictEqual(s.get('language'), 'en');
  s.set({ language: 'es' });
  assert.strictEqual(s.get('language'), 'es');
  s.set({ language: 'fr' });
  assert.strictEqual(s.get('language'), 'en');
});
