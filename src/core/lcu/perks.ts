// Exports a rune page and summoner spells to the League client.
// Every exported rune page is a new page: earlier ones (the app's too) are kept. Only when the
// account has no free page can the caller confirm overwriting the currently selected page.
import type { Role } from '../data/types.ts';
import type { RunePage } from '../engine/types.ts';
import type { RawJson } from '../shared/json.ts';
import type { Lcu } from './types.ts';

const PAGE_PREFIX = 'HowToLoL';
const FLASH = 4;

export type ExportResult = { status: 'ok' | 'noSlot' };

function isNonSlotError(err: unknown, pages: RawJson[]): boolean {
  if (!pages.some((p) => p.isEditable)) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /invalid|perk|style|in.?game|locked|forbidden|403|not allowed/i.test(msg);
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
  const pages: RawJson[] = (await lcu.get('/lol-perks/v1/pages')) || [];
  const body = {
    name: `${PAGE_PREFIX}: ${name}`.slice(0, 25),
    primaryStyleId: Number(runes.primaryStyleId),
    subStyleId: Number(runes.subStyleId),
    selectedPerkIds: runes.selectedPerkIds.map(Number),
    current: true,
  };
  const ensureCurrent = async (created: RawJson) => {
    if (created && typeof created === 'object' && typeof created.id === 'number' && !created.current) {
      try { await lcu.request('PUT', '/lol-perks/v1/currentpage', created.id); } catch { /* ignore */ }
    }
  };
  if (reuseAppPage) {
    const existingApp = pages.find(
      (p) => p.isEditable && p.isDeletable !== false && typeof p.name === 'string' && p.name.startsWith(`${PAGE_PREFIX}:`),
    );
    if (existingApp) {
      await lcu.request('DELETE', `/lol-perks/v1/pages/${existingApp.id}`);
      const created = await lcu.request('POST', '/lol-perks/v1/pages', body);
      await ensureCurrent(created);
      return { status: 'ok' };
    }
  }
  try {
    const created = await lcu.request('POST', '/lol-perks/v1/pages', body);
    await ensureCurrent(created);
    return { status: 'ok' };
  } catch (err) {
    if (isNonSlotError(err, pages)) throw err;
    if (!overwriteCurrent) return { status: 'noSlot' };
    const current = pages.find((p) => p.current && p.isEditable) || pages.find((p) => p.isEditable && p.isDeletable !== false);
    if (!current) throw err;
    await lcu.request('DELETE', `/lol-perks/v1/pages/${current.id}`);
    const created = await lcu.request('POST', '/lol-perks/v1/pages', body);
    await ensureCurrent(created);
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