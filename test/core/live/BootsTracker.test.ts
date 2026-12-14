// Boots the Live Client API does not report (the 2026 role-quest slot, Magical Footwear boots).
import { test } from 'vitest';
import assert from 'node:assert';
import { loadDatabase } from '../../helpers.ts';
import { BootsTracker } from '../../../src/core/live/BootsTracker.ts';
import { nextPurchase } from '../../../src/core/engine/live/purchases.ts';
import { recommendBuild } from '../../../src/core/engine/builds/recommendBuild.ts';
import type { LiveGame } from '../../../src/core/live/types.ts';

const db = loadDatabase();
const id = (n: string) => db.items.find((i) => i.nameEn === n)!.id;
const game = (t: number, items: number[], gold = 0, perks: number[] = [], scores = {}) => ({
  gameTime: t, allies: [], enemies: [],
  me: { items, gold, scores, runes: perks.length ? { primaryStyleId: 8000, subStyleId: 8300, selectedPerkIds: perks } : null },
}) as unknown as LiveGame;

test('boots once seen stay owned after the game stops listing them', () => {
  const tracker = new BootsTracker();
  const greaves = id("Berserker's Greaves");
  tracker.track(game(600, [greaves, id('Infinity Edge')]), db);
  const later = tracker.track(game(1500, [id('Infinity Edge')]), db);
  assert.deepStrictEqual(later.me!.hiddenBoots, { id: greaves, finished: true });
});

test('Magical Footwear boots count once granted, earlier with takedowns', () => {
  const tracker = new BootsTracker();
  assert.strictEqual(tracker.track(game(600, [], 0, [8304]), db).me!.hiddenBoots, undefined);
  // 4 takedowns: granted at 12:00 - 3:00 = 9:00.
  assert.deepStrictEqual(tracker.track(game(545, [], 0, [8304], { kills: 2, assists: 2 }), db).me!.hiddenBoots, { id: 2422, finished: false });
});

test('a big purchase that changed no visible item upgraded the hidden boots', () => {
  const tracker = new BootsTracker();
  const items = [id('Infinity Edge')];
  tracker.track(game(800, items, 1500, [8304]), db);
  assert.deepStrictEqual(tracker.track(game(803, items, 600, [8304]), db).me!.hiddenBoots, { id: null, finished: true });
});

test('hidden boots are not recommended again and take no inventory slot', () => {
  const legendaries = db.items.filter((i) => i.category === 'legendary').slice(0, 6).map((i) => i.id);
  const build = { full: legendaries.slice(0, 5), boots: { id: id("Sorcerer's Shoes"), upgrade: null, reason: '' } };
  assert.strictEqual(nextPurchase(db, build, legendaries.slice(0, 2), null, { id: null, finished: true })!.id, legendaries[1 + 1]);
  // Plain hidden boots: the upgrade is planned from them, even with six visible items.
  const next = nextPurchase(db, build, legendaries, null, { id: 2422, finished: false })!;
  assert.strictEqual(next.id, build.boots.id);
  assert.ok(next.parts.some((p) => p.owned));
});

test('boots in the extra slot leave room for a sixth item in the build', () => {
  const req = { championId: 'Jinx', role: 'BOTTOM' as const, ownedItems: [] as number[] };
  assert.strictEqual(recommendBuild(db, req).full.length, 5);
  const build = recommendBuild(db, { ...req, hiddenBoots: { id: id("Berserker's Greaves"), finished: true } });
  assert.strictEqual(build.full.length, 6);
  assert.strictEqual(build.order.length, 7);
  assert.notStrictEqual(build.next!.id, build.boots!.id);
});

test('boots bought after the bot lane quest, straight into the hidden slot, then upgraded', () => {
  const tracker = new BootsTracker();
  const kraken = id('Kraken Slayer');
  const dagger = id('Dagger');
  tracker.track(game(900, [kraken, dagger], 700), db);
  // Boots (300) bought: nothing visible changed.
  assert.deepStrictEqual(tracker.track(game(903, [kraken, dagger], 400), db).me!.hiddenBoots, { id: 1001, finished: false });
  // Berserker's Greaves from them: the Dagger is used up, 300 + another Dagger paid.
  const later = tracker.track(game(1200, [kraken], 1000), db);
  assert.strictEqual(later.me!.hiddenBoots!.finished, false);
  assert.deepStrictEqual(tracker.track(game(1203, [kraken], 400), db).me!.hiddenBoots, { id: null, finished: true });
});

test('an elixir or a sale is not taken for hidden boots', () => {
  const tracker = new BootsTracker();
  const items = [id('Kraken Slayer'), id('Infinity Edge')];
  tracker.track(game(1500, items, 900), db);
  assert.strictEqual(tracker.track(game(1503, items, 400), db).me!.hiddenBoots, undefined);
  const doran = id("Doran's Blade");
  tracker.track(game(1600, [...items, doran], 900), db);
  assert.strictEqual(tracker.track(game(1603, items, 900 + db.itemById[doran].gold.sell), db).me!.hiddenBoots, undefined);
});
