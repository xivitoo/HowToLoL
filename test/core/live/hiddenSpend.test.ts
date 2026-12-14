// Gold the visible inventory does not explain (purchases into the role-quest boots slot).
import { test } from 'vitest';
import assert from 'node:assert';
import { loadDatabase } from '../../helpers.ts';
import { hiddenSpend } from '../../../src/core/live/hiddenSpend.ts';

const db = loadDatabase();
const id = (n: string) => db.items.find((i) => i.nameEn === n)!.id;
const total = (n: string) => db.itemById[id(n)].gold.total;

test('a visible purchase is fully explained', () => {
  const sword = id('Long Sword');
  assert.strictEqual(hiddenSpend(db, { gold: 1000, items: [] }, { gold: 1000 - total('Long Sword'), items: [sword] }), 0);
});

test('parts used up in a recipe lower its price', () => {
  const pickaxe = id('Pickaxe');
  const bf = id('B. F. Sword');
  const ie = id('Infinity Edge');
  const paid = total('Infinity Edge') - total('Pickaxe') - total('B. F. Sword');
  assert.strictEqual(hiddenSpend(db, { gold: 2000, items: [pickaxe, bf] }, { gold: 2000 - paid, items: [ie] }), 0);
});

test('a sale is not read as a hidden purchase', () => {
  const doran = id("Doran's Blade");
  const sword = id('Long Sword');
  const gold = 500 + db.itemById[doran].gold.sell - total('Long Sword');
  assert.strictEqual(hiddenSpend(db, { gold: 500, items: [doran] }, { gold, items: [sword] }), 0);
});

test('boots bought into the hidden slot leave their price unexplained', () => {
  const items = [id('Kraken Slayer')];
  assert.strictEqual(hiddenSpend(db, { gold: 800, items }, { gold: 500, items }), 300);
});
