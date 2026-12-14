// Gold spent between two snapshots that the visible inventory does not explain: the price of
// what appeared, less the parts it used up, less what was sold. What is left went into a slot the
// Live Client API does not report (the bot lane role-quest boots slot). Income between the two
// snapshots only lowers the result, so it errs on the side of "nothing hidden".
import type { Db } from '../data/types.ts';

// Every item in the recipe tree of `id`, the item itself excluded.
function partsOf(db: Db, id: number, out = new Set<number>()): Set<number> {
  for (const part of db.itemById[id]?.from || []) {
    if (out.has(part)) continue;
    out.add(part);
    partsOf(db, part, out);
  }
  return out;
}

// `b` minus `a`, counting duplicates.
function minus(b: number[], a: number[]): number[] {
  const rest = a.slice();
  return b.filter((id) => {
    const i = rest.indexOf(id);
    if (i < 0) return true;
    rest.splice(i, 1);
    return false;
  });
}

export function hiddenSpend(db: Db, before: { gold: number; items: number[] }, after: { gold: number; items: number[] }): number {
  const added = minus(after.items, before.items);
  const removed = minus(before.items, after.items);
  const parts = new Set(added.flatMap((id) => [...partsOf(db, id)]));
  const gold = (id: number) => db.itemById[id]?.gold;
  // A removed part of a new item was used up in its recipe (lowers its price); anything else
  // was sold (or drunk: potions sell for next to nothing).
  const explained = added.reduce((s, id) => s + (gold(id)?.total || 0), 0)
    - removed.reduce((s, id) => s + (parts.has(id) ? gold(id)?.total || 0 : gold(id)?.sell || 0), 0);
  return before.gold - after.gold - explained;
}
