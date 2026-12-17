// Exports a rune page and summoner spells to the League client.
// Overwrites the active editable rune page when requested, or creates a new page when a free
// slot is available.
import type { Role } from '../data/types.ts';
import type { RunePage } from '../engine/types.ts';
import type { RawJson } from '../shared/json.ts';
import type { Lcu } from './types.ts';

const PAGE_PREFIX = 'HowToLoL';
const FLASH = 4;

// Retired stat shard IDs (5002 Armor, 5003 MR) cause LCU 400 if present in cached/meta pages.
const LEGACY_SHARD_MAP: Record<number, number> = {
  5002: 5011,
  5003: 5011,
};

const FALLBACK_SHARDS: [number, number, number] = [5008, 5008, 5011];

export type ExportResult = { status: 'ok' | 'noSlot' };

function sanitizePerks(ids: number[]): number[] {
  return ids.map((raw, idx) => {
    const id = Number(raw);
    if (idx >= 6 && LEGACY_SHARD_MAP[id]) return LEGACY_SHARD_MAP[id];
    return id;
  });
}

async function repairPageFromLcu(
  lcu: Lcu,
  body: { name: string; primaryStyleId: number; subStyleId: number; selectedPerkIds: number[]; current: boolean },
): Promise<boolean> {
  try {
    const [catalogRaw, stylesRaw] = await Promise.all([
      lcu.get('/lol-perks/v1/perks').catch(() => null),
      lcu.get('/lol-perks/v1/styles').catch(() => null),
    ]);
    const validIds = new Set<number>(
      Array.isArray(catalogRaw) ? catalogRaw.map((p: RawJson) => Number(p?.id)).filter((id) => id > 0) : [],
    );
    const styles: RawJson[] = Array.isArray(stylesRaw) ? stylesRaw : [];
    if (!styles.length && !validIds.size) return false;

    const primaryStyle = styles.find((s) => Number(s?.id) === body.primaryStyleId) || styles[0];
    const nextPrimaryId = primaryStyle ? Number(primaryStyle.id) : body.primaryStyleId;

    const allowedSubs: number[] = Array.isArray(primaryStyle?.allowedSubStyles)
      ? primaryStyle.allowedSubStyles.map(Number).filter((id: number) => id > 0 && id !== nextPrimaryId)
      : [];
    let subStyle = styles.find((s) => Number(s?.id) === body.subStyleId && Number(s?.id) !== nextPrimaryId);
    if (!subStyle || (allowedSubs.length && !allowedSubs.includes(Number(subStyle.id)))) {
      const fallbackSubId = allowedSubs[0];
      subStyle = styles.find((s) => Number(s?.id) === fallbackSubId)
        || styles.find((s) => Number(s?.id) !== nextPrimaryId);
    }
    const nextSubId = subStyle ? Number(subStyle.id) : body.subStyleId;

    const fixed = [...body.selectedPerkIds];
    const validSlotPerks = (slot: RawJson): number[] =>
      (slot?.perks || []).map(Number).filter((id: number) => id > 0 && (!validIds.size || validIds.has(id)));

    if (primaryStyle && Array.isArray(primaryStyle.slots)) {
      for (let i = 0; i < 4; i++) {
        const slotPerks = validSlotPerks(primaryStyle.slots[i]);
        if (slotPerks.length && !slotPerks.includes(fixed[i])) fixed[i] = slotPerks[0];
      }
      for (let i = 0; i < 3; i++) {
        const shardPerks = validSlotPerks(primaryStyle.slots[4 + i]);
        if (shardPerks.length) {
          if (!shardPerks.includes(fixed[6 + i])) {
            fixed[6 + i] = shardPerks.includes(FALLBACK_SHARDS[i]) ? FALLBACK_SHARDS[i] : shardPerks[0];
          }
        } else if (validIds.size && !validIds.has(fixed[6 + i])) {
          fixed[6 + i] = FALLBACK_SHARDS[i];
        }
      }
    } else if (validIds.size) {
      for (let i = 0; i < 3; i++) {
        if (!validIds.has(fixed[6 + i])) fixed[6 + i] = FALLBACK_SHARDS[i];
      }
    }

    if (subStyle && Array.isArray(subStyle.slots)) {
      const subRows: number[][] = subStyle.slots
        .slice(1, 4)
        .map((sl: RawJson) => validSlotPerks(sl))
        .filter((row: number[]) => row.length > 0);
      const row4 = subRows.findIndex((r) => r.includes(fixed[4]));
      const row5 = subRows.findIndex((r) => r.includes(fixed[5]));
      if (row4 === -1 && subRows[0]) fixed[4] = subRows[0][0];
      const actualRow4 = subRows.findIndex((r) => r.includes(fixed[4]));
      if (row5 === -1 || row5 === actualRow4) {
        const altRow = subRows.find((_, idx) => idx !== actualRow4);
        if (altRow) fixed[5] = altRow[0];
      }
    }

    const changed = nextPrimaryId !== body.primaryStyleId
      || nextSubId !== body.subStyleId
      || fixed.some((id, i) => id !== body.selectedPerkIds[i]);
    if (!changed) return false;

    body.primaryStyleId = nextPrimaryId;
    body.subStyleId = nextSubId;
    body.selectedPerkIds = fixed;
    return true;
  } catch {
    return false;
  }
}

function isNonSlotError(err: unknown, pages: RawJson[]): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/max pages/i.test(msg)) return false;
  if (!pages.some((p) => p.isEditable)) return true;
  return /invalid|perk|style|in.?game|locked|forbidden|403|not allowed/i.test(msg);
}

async function updateExistingPage(lcu: Lcu, target: RawJson, body: Record<string, unknown>): Promise<void> {
  try {
    await lcu.request('PUT', `/lol-perks/v1/pages/${target.id}`, { ...target, ...body, id: target.id });
    if (!target.current) {
      try { await lcu.request('PUT', '/lol-perks/v1/currentpage', target.id); } catch { /* ignore */ }
    }
    return;
  } catch (putErr) {
    if (target.isDeletable === false) throw putErr;
  }
  await lcu.request('DELETE', `/lol-perks/v1/pages/${target.id}`);
  const created = await lcu.request('POST', '/lol-perks/v1/pages', body);
  if (created && typeof created === 'object' && typeof created.id === 'number' && !created.current) {
    try { await lcu.request('PUT', '/lol-perks/v1/currentpage', created.id); } catch { /* ignore */ }
  }
}

export async function exportRunePage(
  lcu: Lcu,
  runes: RunePage,
  name: string,
  { overwriteCurrent = false, reuseAppPage = false } = {},
): Promise<ExportResult> {
  if (!runes || !Array.isArray(runes.selectedPerkIds) || runes.selectedPerkIds.length !== 9) {
    throw new Error('Invalid rune page');
  }
  const selectedPerkIds = sanitizePerks(runes.selectedPerkIds);
  if (selectedPerkIds.some((id) => !Number.isFinite(id) || id <= 0)) {
    throw new Error('Invalid perk selection');
  }

  const pages: RawJson[] = (await lcu.get('/lol-perks/v1/pages')) || [];
  const editablePages = pages.filter((p) => p.isEditable);
  const body = {
    name: `${PAGE_PREFIX}: ${name}`.slice(0, 25),
    primaryStyleId: Number(runes.primaryStyleId),
    subStyleId: Number(runes.subStyleId),
    selectedPerkIds,
    current: true,
  };

  const ensureCurrent = async (created: RawJson) => {
    if (created && typeof created === 'object' && typeof created.id === 'number' && !created.current) {
      try { await lcu.request('PUT', '/lol-perks/v1/currentpage', created.id); } catch { /* ignore */ }
    }
  };

  const writeWithRepair = async (target: RawJson) => {
    try {
      await updateExistingPage(lcu, target, body);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/400|invalid|perk|style/i.test(msg) && await repairPageFromLcu(lcu, body)) {
        await updateExistingPage(lcu, target, body);
        return;
      }
      throw err;
    }
  };

  // When overwriting is enabled, prioritize the editable page the player is currently on.
  if (overwriteCurrent) {
    const activeEditable = editablePages.find((p) => p.current);
    if (activeEditable) {
      await writeWithRepair(activeEditable);
      return { status: 'ok' };
    }
  }

  if (reuseAppPage) {
    const existingApp = editablePages.find(
      (p) => typeof p.name === 'string' && p.name.startsWith(`${PAGE_PREFIX}:`),
    );
    if (existingApp) {
      await writeWithRepair(existingApp);
      return { status: 'ok' };
    }
  }

  try {
    const created = await lcu.request('POST', '/lol-perks/v1/pages', body);
    await ensureCurrent(created);
    return { status: 'ok' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (/400|invalid|perk|style/i.test(msg) && !/max pages/i.test(msg)) {
      const repaired = await repairPageFromLcu(lcu, body);
      if (repaired) {
        const created = await lcu.request('POST', '/lol-perks/v1/pages', body);
        await ensureCurrent(created);
        return { status: 'ok' };
      }
    }
    if (isNonSlotError(err, pages)) throw err;
    if (!overwriteCurrent) return { status: 'noSlot' };
    const target = editablePages.find((p) => p.current)
      || editablePages[0]
      || pages.find((p) => p.current && p.isDeletable !== false)
      || pages.find((p) => p.isDeletable !== false);
    if (!target) throw err;
    await writeWithRepair(target);
    return { status: 'ok' };
  }
}

// [D, F] with Flash on the key the player wants it on.
export function spellOrder([spell1Id, spell2Id]: number[], flashOnD: boolean): [number, number] {
  if (spell1Id !== FLASH && spell2Id !== FLASH) return [spell1Id, spell2Id];
  const other = spell1Id === FLASH ? spell2Id : spell1Id;
  return flashOnD ? [FLASH, other] : [other, FLASH];
}

// Works only during champion select (same as picking the spells by hand).
export async function exportSummonerSpells(lcu: Lcu, ids: number[], { flashOnD = true } = {}): Promise<ExportResult> {
  const [spell1Id, spell2Id] = spellOrder(ids, flashOnD);
  await lcu.request('PATCH', '/lol-champ-select/v1/session/my-selection', { spell1Id, spell2Id });
  return { status: 'ok' };
}

export interface ClientPage extends RunePage { spells: number[] }

// The rune pages the client itself recommends for a champion (the ones offered in champion
// select), in the app's format.
export async function recommendedPages(lcu: Lcu, championKey: number, position: Role | null): Promise<ClientPage[]> {
  const pos = position === 'SUPPORT' ? 'UTILITY' : position || 'NONE';
  const pages: RawJson[] = await lcu.get(`/lol-perks/v1/recommended-pages/champion/${championKey}/position/${pos}/map/11`);
  return (pages || []).filter((p) => p.perks && p.perks.length === 9).map((p) => ({
    primaryStyleId: p.primaryPerkStyleId,
    subStyleId: p.secondaryPerkStyleId,
    selectedPerkIds: p.perks.map((x: RawJson) => x.id),
    spells: p.summonerSpellIds || [],
  }));
}
