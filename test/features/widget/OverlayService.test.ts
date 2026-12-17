// Tests for OverlayService async race protection and retry behavior after buildForGame failure.
import assert from 'node:assert';
import { test, vi } from 'vitest';
import { indexDatabase } from '../../../src/core/data/store.ts';
import type { Champion, Db, Item, RuneData, SummonerSpell } from '../../../src/core/data/types.ts';
import { recommendBuild } from '../../../src/core/engine/builds/recommendBuild.ts';
import type { PlayingGame } from '../../../src/core/live/types.ts';
import { DEFAULTS } from '../../../src/core/settings/defaults.ts';
import type { BuildService } from '../../../src/features/builds/BuildService.ts';
import type { DatabaseService } from '../../../src/features/database/DatabaseService.ts';
import { GameData } from '../../../src/features/database/GameData.ts';
import type { LiveGameService } from '../../../src/features/liveGame/LiveGameService.ts';
import type { SettingsService } from '../../../src/features/settings/SettingsService.ts';
import type { WidgetUpdate } from '../../../src/features/widget/types.ts';
import { Store } from '../../../src/shared/lib/Store.ts';

const sentUpdates: WidgetUpdate[] = [];

vi.mock('../../../src/platform/index.ts', () => ({
  nativeEvents: {
    overlayMoved: async () => () => {},
    overlayMoveButton: async () => () => {},
  },
  registerHotkeys: async () => [],
  widgetWindow: {
    scale: async () => {},
    place: async () => {},
    apply: async () => {},
    reload: async () => {},
  },
  windowMessages: {
    listen: async () => () => {},
    send: async (_target: string, _channel: string, payload: WidgetUpdate) => { sentUpdates.push(payload); },
  },
}));

const { OverlayService } = await import('../../../src/features/widget/OverlayService.ts');

function makeDb(): Db {
  const runes: RuneData = {
    trees: [{ id: 8000, key: 'Precision', nameEn: 'Precision', icon: '', slots: [[{ id: 8008, key: 'LT', nameEn: 'LT', icon: '' }], [], [], []] }],
    shards: [5008].map((id) => ({ id, icon: '' })),
  };
  const summoners: SummonerSpell[] = [{ id: 4, key: 'SummonerFlash', nameEn: 'Flash', cooldown: '300', icon: '' }];
  const items: Item[] = [
    { id: 1055, nameEn: "Doran's Blade", category: 'starter', gold: { base: 450, total: 450, sell: 180 }, tags: [], from: [], into: [], features: { stats: { ad: 10 }, flags: {}, passives: [] }, icon: '' },
    { id: 3006, nameEn: "Berserker's Greaves", category: 'boots', gold: { base: 1100, total: 1100, sell: 770 }, tags: ['Boots'], from: [], into: [], features: { stats: { as: 25, ms: 45 }, flags: {}, passives: [] }, icon: '' },
    { id: 3031, nameEn: 'Infinity Edge', category: 'legendary', gold: { base: 3600, total: 3600, sell: 2520 }, tags: [], from: [], into: [], features: { stats: { ad: 70, crit: 25 }, flags: {}, passives: [] }, icon: '' },
  ];
  const champions: Champion[] = [
    {
      id: 'Jinx', key: 222, tags: ['Marksman'], resource: 'MANA', info: { attack: 8, defense: 3, magic: 2, difficulty: 4 },
      stats: { hp: 600, armor: 26, spellblock: 30, attackrange: 550 }, positions: ['BOTTOM'], positionRates: { BOTTOM: 1 },
      archetypes: ['MARKSMAN'], attackType: 'RANGED', damageType: 'AD',
      ratings: { damage: 3, toughness: 1, control: 1, mobility: 1, utility: 1, difficulty: 2 },
      passiveIcon: '', spells: [{ key: 'Q', cooldown: '1', cost: '0', range: '600', maxrank: 5, icon: '', labels: [] }],
      traits: { hardCC: 0, slow: 0, dash: 0, heal: 0, shield: 0, stealth: 0, untargetable: 0, percentHp: 0, trueDamage: 0, execute: 0, longRange: 0 },
      icon: '',
    },
  ];
  return indexDatabase({ meta: { version: '16.5.1', builtAt: '2026-01-01T00:00:00Z', champions: 1, items: 3 }, champions, items, runes, summoners, metaBuilds: null });
}

function makePlayingGame(gold: number): PlayingGame {
  return {
    result: null,
    gameTime: 300,
    gameMode: 'CLASSIC',
    me: {
      championId: 'Jinx', name: 'Me#EUW', puuid: null, team: 'ORDER', position: 'BOTTOM',
      rank: null, level: 5, dead: false, respawn: 0, spells: [4], keystone: 8008,
      items: [], itemGold: 0, scores: {}, gold, runes: null, stats: {}, abilities: { Q: 3 },
    },
    allies: [],
    enemies: [],
    objectives: {
      ally: { kills: 0, dragons: [], barons: 0, heralds: 0, grubs: 0, atakhan: 0, towers: 0, inhibs: 0 },
      enemy: { kills: 0, dragons: [], barons: 0, heralds: 0, grubs: 0, atakhan: 0, towers: 0, inhibs: 0 },
    },
    feed: [],
  };
}

test('OverlayService ignores stale async buildForGame completions and retries after failure', async () => {
  sentUpdates.length = 0;
  const db = makeDb();
  const data = new GameData(db, { champions: {}, items: {}, runes: {}, summoners: {} }, (rel) => rel);
  const liveStore = new Store<{ game: PlayingGame | null; oppOverride: string | null }>({ game: null, oppOverride: null });
  const settings = { value: { ...DEFAULTS } } as unknown as SettingsService;
  const database = { data } as unknown as DatabaseService;

  let resolveSlow!: (v: ReturnType<typeof recommendBuild>) => void;
  let call = 0;
  const builds = {
    build: vi.fn((req: Parameters<typeof recommendBuild>[1]) => {
      call += 1;
      if (call === 1) {
        return new Promise<ReturnType<typeof recommendBuild>>((resolve) => { resolveSlow = resolve; });
      }
      if (call === 2) {
        return Promise.reject(new Error('transient failure'));
      }
      return Promise.resolve(recommendBuild(db, req));
    }),
  } as unknown as BuildService;

  const svc = new OverlayService(settings, { store: liveStore } as unknown as LiveGameService, builds, database);
  const builtModels: number[] = [];
  svc.onGameBuild((g) => builtModels.push(g.me.gold));
  await svc.init();

  // Trigger slow build (gold = 500) then quickly transition to game ended (null).
  liveStore.set({ game: makePlayingGame(500), oppOverride: null });
  await Promise.resolve();
  liveStore.set({ game: null, oppOverride: null });
  await Promise.resolve();
  resolveSlow(recommendBuild(db, { championId: 'Jinx', role: 'BOTTOM' }));
  await new Promise((r) => setTimeout(r, 10));
  assert.strictEqual(builtModels.length, 0);
  const lastUpdate = sentUpdates[sentUpdates.length - 1];
  assert.strictEqual(lastUpdate.game, null);

  // Trigger call #2 (fails) -> modelKey must NOT be poisoned, so refresh/retry with call #3 succeeds.
  const g800 = makePlayingGame(800);
  liveStore.set({ game: g800, oppOverride: null });
  await new Promise((r) => setTimeout(r, 10));
  assert.strictEqual(builtModels.length, 0);

  svc.refresh();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepStrictEqual(builtModels, [800]);
  assert.strictEqual(sentUpdates[sentUpdates.length - 1].payload?.gold, 800);
});
