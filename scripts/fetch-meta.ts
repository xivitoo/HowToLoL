// Fetches high-elo match statistics (Challenger, Grandmaster, Master across Solo/Duo, Flex and ARAM)
// from the official Riot Games API for EUW1 & KR and aggregates Bayesian-ranked builds into
// minified resources/data/meta-builds.json using a rolling window so old matches phase out.
// Runs on Node 22: `node --experimental-strip-types scripts/fetch-meta.ts`
// Requires `RIOT_API_KEY` in environment (never bundled into client or desktop artifacts).
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILD_MODES,
  type BuildMode,
  type Champion,
  type Item,
  type MetaBootStat,
  type MetaBuilds,
  type MetaItemStat,
  type MetaRoleBuild,
  type MetaRuneStat,
  type MetaSpellStat,
  type MetaStarterStat,
  type Role,
} from '../src/core/data/types.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'resources', 'data');
const OUT_FILE = path.join(DATA_DIR, 'meta-builds.json');
const DDRAGON_BASE = 'https://ddragon.leagueoflegends.com';

const PLATFORMS: { platform: 'euw1' | 'kr'; region: 'europe' | 'asia' }[] = [
  { platform: 'euw1', region: 'europe' },
  { platform: 'kr', region: 'asia' },
];
const QUEUES = [
  { leagueQueue: 'RANKED_SOLO_5x5', queueId: 420, weight: 1.0 },
  { leagueQueue: 'RANKED_FLEX_SR', queueId: 440, weight: 0.65 },
] as const;

const ARAM_QUEUE_ID = 450;
const MIN_DURATION_SEC = 900;
const MIN_ARAM_DURATION_SEC = 480;
const MAX_PUUIDS_TOTAL = Number(process.env.META_MAX_PUUIDS || 1000);
const MAX_MATCHES_TOTAL = Number(process.env.META_MAX_MATCHES || 5000);
const MAX_RUNTIME_MS = Number(process.env.META_MAX_MINUTES || 150) * 60 * 1000;
const MAX_WINDOW_GAMES = Number(process.env.META_MAX_WINDOW_GAMES || 10_000);
const MAX_TRACKED_MATCH_IDS = 15_000;
const MIN_EFFECTIVE_GAMES = 0.25;

const ROLE_MAP: Record<string, Role> = {
  TOP: 'TOP',
  JUNGLE: 'JUNGLE',
  MIDDLE: 'MIDDLE',
  BOTTOM: 'BOTTOM',
  UTILITY: 'SUPPORT',
};

const SUPPORT_STARTER_IDS = new Set([3865, 3866, 3867, 3869, 3870, 3871, 3876, 3877]);
const WORLD_ATLAS_ID = 3865;
const ARAM_GUARDIAN_IDS = [2051, 3112, 3177, 3184];
const EXTRA_STARTER_IDS = new Set([1001, 1054, 1055, 1056, 1082, 1083, 1101, 1102, 1103, 3070, 3865, ...ARAM_GUARDIAN_IDS]);

export type MetaBuildsWithHistory = MetaBuilds & { recentMatchIds?: string[] };

export interface MetadataCatalog {
  fullVersion: string;
  patch: string;
  champByKey: Map<number, string>;
  champIds: Set<string>;
  legendaryIds: Set<number>;
  bootIds: Set<number>;
  bootUpgradeToBase: Map<number, number>;
  starterIds: Set<number>;
}

export interface RiotLeagueEntry {
  puuid?: string;
  summonerId?: string;
  leaguePoints?: number;
}

export interface RiotLeagueList {
  entries?: RiotLeagueEntry[];
}

export interface RiotMatchParticipant {
  championId: number;
  championName?: string;
  teamPosition?: string;
  individualPosition?: string;
  win: boolean;
  item0: number;
  item1: number;
  item2: number;
  item3: number;
  item4: number;
  item5: number;
  summoner1Id: number;
  summoner2Id: number;
  perks?: {
    statPerks?: { offense?: number; flex?: number; defense?: number };
    styles?: { description?: string; style?: number; selections?: { perk?: number }[] }[];
  };
}

export interface RiotMatchDto {
  metadata?: { matchId?: string };
  info?: {
    gameVersion?: string;
    endOfGameResult?: string;
    gameDuration?: number;
    queueId?: number;
    participants?: RiotMatchParticipant[];
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function toMajorMinor(version: string): string {
  const parts = version.split('.');
  return parts.length >= 2 ? `${parts[0]}.${parts[1]}` : version;
}

export function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function roundNum(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function bayesianRankScore(wins: number, games: number, pickRate: number, roleWinRate: number, avgSlotBias = 0): number {
  const prior = roleWinRate > 0 && roleWinRate < 1 ? roleWinRate : 0.5;
  const bayesWr = (wins + 10 * prior) / (games + 10);
  const pop = Math.min(1, pickRate / 0.35);
  return bayesWr * 0.6 + pop * 0.35 + avgSlotBias * 0.05;
}

export class RiotRateLimiter {
  private readonly shortMax: number;
  private readonly shortWindowMs: number;
  private readonly longMax: number;
  private readonly longWindowMs: number;
  private readonly shortStamps: number[] = [];
  private readonly longStamps: number[] = [];
  private blockedUntil = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(shortMax = 18, shortWindowMs = 1050, longMax = 96, longWindowMs = 121_000) {
    this.shortMax = shortMax;
    this.shortWindowMs = shortWindowMs;
    this.longMax = longMax;
    this.longWindowMs = longWindowMs;
  }

  pauseFor(ms: number): void {
    const target = Date.now() + Math.max(0, ms);
    if (target > this.blockedUntil) this.blockedUntil = target;
  }

  acquire(): Promise<void> {
    const next = this.queue.then(() => this.waitForSlot());
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async waitForSlot(): Promise<void> {
    while (true) {
      const now = Date.now();
      if (now < this.blockedUntil) {
        await sleep(this.blockedUntil - now + 25);
        continue;
      }
      while (this.shortStamps.length && now - this.shortStamps[0] >= this.shortWindowMs) this.shortStamps.shift();
      while (this.longStamps.length && now - this.longStamps[0] >= this.longWindowMs) this.longStamps.shift();

      if (this.shortStamps.length < this.shortMax && this.longStamps.length < this.longMax) {
        this.shortStamps.push(now);
        this.longStamps.push(now);
        return;
      }
      const shortWait = this.shortStamps.length >= this.shortMax ? this.shortWindowMs - (now - this.shortStamps[0]) + 25 : 0;
      const longWait = this.longStamps.length >= this.longMax ? this.longWindowMs - (now - this.longStamps[0]) + 50 : 0;
      await sleep(Math.max(shortWait, longWait, 50));
    }
  }
}

async function fetchJsonSimple<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json() as Promise<T>;
}

async function riotGet<T>(url: string, apiKey: string, limiter: RiotRateLimiter): Promise<T | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    await limiter.acquire();
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'X-Riot-Token': apiKey },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      await sleep(1500 * (attempt + 1));
      continue;
    }

    if (res.status === 200) {
      return (await res.json()) as T;
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Riot API authentication failed with HTTP ${res.status}. Verify RIOT_API_KEY.`);
    }
    if (res.status === 404) {
      return null;
    }
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('Retry-After') || '5');
      const waitMs = (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 5) * 1000 + 250;
      limiter.pauseFor(waitMs);
      continue;
    }
    if (res.status >= 500) {
      await sleep(1500 * 2 ** attempt);
      continue;
    }
    return null;
  }
  return null;
}

export async function loadCatalog(): Promise<MetadataCatalog> {
  let fullVersion = '';
  const metaPath = path.join(DATA_DIR, 'meta.json');
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { version?: string };
      if (meta.version) fullVersion = meta.version;
    } catch { /* fallback to ddragon */ }
  }
  if (!fullVersion) {
    const versions = await fetchJsonSimple<string[]>(`${DDRAGON_BASE}/api/versions.json`);
    fullVersion = versions[0];
  }
  const patch = toMajorMinor(fullVersion);

  const champByKey = new Map<number, string>();
  const champIds = new Set<string>();
  const legendaryIds = new Set<number>();
  const bootIds = new Set<number>();
  const bootUpgradeToBase = new Map<number, number>();
  const starterIds = new Set<number>(EXTRA_STARTER_IDS);

  const champsPath = path.join(DATA_DIR, 'champions.json');
  const itemsPath = path.join(DATA_DIR, 'items.json');
  if (fs.existsSync(champsPath) && fs.existsSync(itemsPath)) {
    const champs = JSON.parse(fs.readFileSync(champsPath, 'utf8')) as Champion[];
    const items = JSON.parse(fs.readFileSync(itemsPath, 'utf8')) as Item[];
    for (const c of champs) {
      champByKey.set(Number(c.key), c.id);
      champIds.add(c.id);
    }
    for (const it of items) {
      if (it.category === 'legendary') legendaryIds.add(it.id);
      else if (it.category === 'boots') bootIds.add(it.id);
      else if (it.category === 'boots-upgrade' && it.from.length) bootUpgradeToBase.set(it.id, it.from[0]);
      else if (['starter', 'support', 'jungle'].includes(it.category)) starterIds.add(it.id);
    }
  } else {
    const [champRes, itemRes] = await Promise.all([
      fetchJsonSimple<{ data: Record<string, { id: string; key: string }> }>(`${DDRAGON_BASE}/cdn/${fullVersion}/data/en_US/champion.json`),
      fetchJsonSimple<{ data: Record<string, { name: string; tags?: string[]; from?: string[]; into?: string[]; gold: { total: number; purchasable?: boolean }; maps?: Record<string, boolean>; requiredChampion?: string; requiredAlly?: string; hideFromAll?: boolean }> }>(`${DDRAGON_BASE}/cdn/${fullVersion}/data/en_US/item.json`),
    ]);
    for (const c of Object.values(champRes.data)) {
      champByKey.set(Number(c.key), c.id);
      champIds.add(c.id);
    }
    const allItems = itemRes.data;
    const isBootsPair = (x: typeof allItems[string] | undefined) => !!x && (x.tags || []).includes('Boots') && !!x.from;
    for (const [idStr, item] of Object.entries(allItems)) {
      const id = Number(idStr);
      if (id >= 10000 || (!item.maps?.['11'] && !item.maps?.['12']) || !item.gold?.purchasable || item.requiredChampion || item.requiredAlly || item.hideFromAll) continue;
      const tags = item.tags || [];
      if (tags.includes('Trinket') || tags.includes('Consumable')) continue;
      if (!tags.includes('Boots') && (item.from || []).some((f) => isBootsPair(allItems[f]))) {
        const baseBoot = (item.from || []).map(Number).find((f) => isBootsPair(allItems[String(f)]));
        if (baseBoot) bootUpgradeToBase.set(id, baseBoot);
        continue;
      }
      if (tags.includes('Boots')) {
        if (item.into && item.from) bootIds.add(id);
        else if (!item.into && item.from) bootUpgradeToBase.set(id, Number(item.from[0]));
        continue;
      }
      if (/^Guardian's /.test(item.name) || /Pup|Hatchling|Seedling/.test(item.name) || (tags.includes('GoldPer') && item.gold.total <= 400) || tags.includes('Lane') || /^Doran's|^Cull$/.test(item.name)) {
        starterIds.add(id);
        continue;
      }
      if (!item.into && item.gold.total >= 2000) {
        legendaryIds.add(id);
      }
    }
  }

  return { fullVersion, patch, champByKey, champIds, legendaryIds, bootIds, bootUpgradeToBase, starterIds };
}

interface ItemAcc {
  games: number;
  wins: number;
  slotSum: number;
}

interface KeyAcc {
  games: number;
  wins: number;
}

interface RoleAcc {
  games: number;
  wins: number;
  items: Map<number, ItemAcc>;
  boots: Map<number, KeyAcc>;
  starters: Map<string, { ids: number[]; games: number; wins: number }>;
  runes: Map<string, { primaryStyleId: number; subStyleId: number; selectedPerkIds: number[]; games: number; wins: number }>;
  spells: Map<string, { ids: number[]; games: number; wins: number }>;
}

export class MetaAggregator {
  private readonly catalog: MetadataCatalog;
  private readonly byChampRole = new Map<string, Map<BuildMode, RoleAcc>>();
  sampleGames = 0;

  constructor(catalog: MetadataCatalog) {
    this.catalog = catalog;
  }

  private getRoleAcc(champId: string, role: BuildMode): RoleAcc {
    let roles = this.byChampRole.get(champId);
    if (!roles) {
      roles = new Map();
      this.byChampRole.set(champId, roles);
    }
    let acc = roles.get(role);
    if (!acc) {
      acc = {
        games: 0,
        wins: 0,
        items: new Map(),
        boots: new Map(),
        starters: new Map(),
        runes: new Map(),
        spells: new Map(),
      };
      roles.set(role, acc);
    }
    return acc;
  }

  ingestMatch(match: RiotMatchDto): boolean {
    const info = match.info;
    if (!info) return false;
    if (!info.gameVersion || !info.gameVersion.startsWith(`${this.catalog.patch}.`)) return false;
    if (info.endOfGameResult && info.endOfGameResult !== 'GameComplete') return false;
    const isAram = info.queueId === ARAM_QUEUE_ID;
    const minDuration = isAram ? MIN_ARAM_DURATION_SEC : MIN_DURATION_SEC;
    if (!info.gameDuration || info.gameDuration < minDuration) return false;
    if (info.queueId !== 420 && info.queueId !== 440 && !isAram) return false;
    const weight = info.queueId === 420 ? 1.0 : (isAram ? 0.85 : 0.65);
    const participants = info.participants || [];
    if (!participants.length) return false;

    this.sampleGames += 1;

    for (const p of participants) {
      const role: BuildMode | undefined = isAram
        ? 'ARAM'
        : (ROLE_MAP[p.teamPosition || ''] || ROLE_MAP[p.individualPosition || '']);
      if (!role) continue;
      const champId = this.catalog.champByKey.get(p.championId)
        || (p.championName && this.catalog.champIds.has(p.championName) ? p.championName : null);
      if (!champId) continue;

      const acc = this.getRoleAcc(champId, role);
      const winWeight = p.win ? weight : 0;
      acc.games += weight;
      acc.wins += winWeight;

      const slots = [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5];
      const seenItems = new Set<number>();
      let bootId: number | null = null;
      const starterFound = new Set<number>();

      slots.forEach((rawId, slotIdx) => {
        if (!rawId || rawId <= 0) return;

        if (this.catalog.legendaryIds.has(rawId) && !seenItems.has(rawId)) {
          seenItems.add(rawId);
          const itemAcc = acc.items.get(rawId) || { games: 0, wins: 0, slotSum: 0 };
          itemAcc.games += weight;
          itemAcc.wins += winWeight;
          itemAcc.slotSum += slotIdx * weight;
          acc.items.set(rawId, itemAcc);
        }

        const mappedBoot = this.catalog.bootUpgradeToBase.get(rawId) ?? (this.catalog.bootIds.has(rawId) ? rawId : null);
        if (mappedBoot !== null && bootId === null) {
          bootId = mappedBoot;
        }

        if (SUPPORT_STARTER_IDS.has(rawId)) {
          starterFound.add(WORLD_ATLAS_ID);
        } else if (this.catalog.starterIds.has(rawId)) {
          starterFound.add(rawId);
        }
      });

      if (bootId !== null) {
        const bAcc = acc.boots.get(bootId) || { games: 0, wins: 0 };
        bAcc.games += weight;
        bAcc.wins += winWeight;
        acc.boots.set(bootId, bAcc);
      }

      if (starterFound.size > 0) {
        const ids = [...starterFound].sort((a, b) => a - b);
        const key = ids.join(',');
        const sAcc = acc.starters.get(key) || { ids, games: 0, wins: 0 };
        sAcc.games += weight;
        sAcc.wins += winWeight;
        acc.starters.set(key, sAcc);
      }

      const styles = p.perks?.styles || [];
      const primary = styles.find((s) => s.description === 'primaryStyle');
      const sub = styles.find((s) => s.description === 'subStyle');
      const shards = p.perks?.statPerks;
      if (
        primary?.style && sub?.style && primary.style !== sub.style
        && (primary.selections?.length || 0) >= 4
        && (sub.selections?.length || 0) >= 2
        && shards?.offense && shards?.flex && shards?.defense
      ) {
        const perks = [
          ...primary.selections!.slice(0, 4).map((x) => Number(x.perk)),
          ...sub.selections!.slice(0, 2).map((x) => Number(x.perk)),
          Number(shards.offense),
          Number(shards.flex),
          Number(shards.defense),
        ];
        if (perks.every((id) => id > 0)) {
          const key = `${primary.style}:${sub.style}:${perks.join(',')}`;
          const rAcc = acc.runes.get(key) || {
            primaryStyleId: primary.style,
            subStyleId: sub.style,
            selectedPerkIds: perks,
            games: 0,
            wins: 0,
          };
          rAcc.games += weight;
          rAcc.wins += winWeight;
          acc.runes.set(key, rAcc);
        }
      }

      if (p.summoner1Id > 0 && p.summoner2Id > 0 && p.summoner1Id !== p.summoner2Id) {
        const ids = [p.summoner1Id, p.summoner2Id].sort((a, b) => a - b);
        const key = ids.join(',');
        const spAcc = acc.spells.get(key) || { ids, games: 0, wins: 0 };
        spAcc.games += weight;
        spAcc.wins += winWeight;
        acc.spells.set(key, spAcc);
      }
    }
    return true;
  }

  buildOutput(generatedAt = new Date().toISOString()): MetaBuilds {
    const champions: MetaBuilds['champions'] = {};

    for (const [champId, roles] of this.byChampRole.entries()) {
      const champEntry: Partial<Record<BuildMode, MetaRoleBuild>> = {};
      for (const [role, acc] of roles.entries()) {
        if (acc.games < 1) continue;
        const roleWr = acc.wins / acc.games;

        const coreItems: MetaItemStat[] = [...acc.items.entries()]
          .map(([id, s]) => {
            const pickRate = s.games / acc.games;
            const winRate = s.wins / s.games;
            const avgSlot = s.slotSum / s.games;
            return {
              id,
              games: roundNum(s.games, 2),
              wins: roundNum(s.wins, 2),
              pickRate: roundNum(pickRate, 4),
              winRate: roundNum(winRate, 4),
              rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr, (5 - avgSlot) / 5),
            };
          })
          .sort((a, b) => b.rank - a.rank)
          .slice(0, 12)
          .map(({ rank: _rank, ...rest }) => rest);

        const boots: MetaBootStat[] = [...acc.boots.entries()]
          .map(([id, s]) => {
            const pickRate = s.games / acc.games;
            const winRate = s.wins / acc.games;
            return {
              id,
              games: roundNum(s.games, 2),
              wins: roundNum(s.wins, 2),
              pickRate: roundNum(pickRate, 4),
              winRate: roundNum(winRate, 4),
              rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr),
            };
          })
          .sort((a, b) => b.rank - a.rank)
          .slice(0, 5)
          .map(({ rank: _rank, ...rest }) => rest);

        const starters: MetaStarterStat[] = [...acc.starters.values()]
          .map((s) => {
            const pickRate = s.games / acc.games;
            const winRate = s.wins / s.games;
            return {
              ids: s.ids,
              games: roundNum(s.games, 2),
              wins: roundNum(s.wins, 2),
              pickRate: roundNum(pickRate, 4),
              winRate: roundNum(winRate, 4),
              rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr),
            };
          })
          .sort((a, b) => b.rank - a.rank)
          .slice(0, 5)
          .map(({ rank: _rank, ...rest }) => rest);

        const runes: MetaRuneStat[] = [...acc.runes.values()]
          .map((s) => {
            const pickRate = s.games / acc.games;
            const winRate = s.wins / acc.games;
            return {
              primaryStyleId: s.primaryStyleId,
              subStyleId: s.subStyleId,
              selectedPerkIds: s.selectedPerkIds,
              games: roundNum(s.games, 2),
              wins: roundNum(s.wins, 2),
              winRate: roundNum(winRate, 4),
              rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr),
            };
          })
          .sort((a, b) => b.rank - a.rank)
          .slice(0, 5)
          .map(({ rank: _rank, ...rest }) => rest);

        const spells: MetaSpellStat[] = [...acc.spells.values()]
          .map((s) => {
            const pickRate = s.games / acc.games;
            const winRate = s.wins / acc.games;
            return {
              ids: s.ids,
              games: roundNum(s.games, 2),
              wins: roundNum(s.wins, 2),
              winRate: roundNum(winRate, 4),
              rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr),
            };
          })
          .sort((a, b) => b.rank - a.rank)
          .slice(0, 5)
          .map(({ rank: _rank, ...rest }) => rest);

        champEntry[role] = {
          games: roundNum(acc.games, 2),
          wins: roundNum(acc.wins, 2),
          winRate: roundNum(roleWr, 4),
          coreItems,
          boots,
          starters,
          runes,
          spells,
        };
      }
      if (Object.keys(champEntry).length) {
        champions[champId] = champEntry;
      }
    }

    return {
      patch: this.catalog.patch,
      generatedAt,
      sampleGames: this.sampleGames,
      champions,
    };
  }
}

function mergeRoleBuilds(
  prev: MetaRoleBuild | undefined,
  next: MetaRoleBuild | undefined,
  retentionFactor: number,
): MetaRoleBuild | undefined {
  if (!prev) return next;
  if (retentionFactor <= 0) return next;
  if (!next) {
    const games = roundNum(prev.games * retentionFactor, 2);
    if (games < MIN_EFFECTIVE_GAMES) return undefined;
    const wins = roundNum(prev.wins * retentionFactor, 2);
    return {
      games,
      wins,
      winRate: roundNum(wins / games, 4),
      coreItems: prev.coreItems
        .map((it) => ({ ...it, games: roundNum(it.games * retentionFactor, 2), wins: roundNum(it.wins * retentionFactor, 2) }))
        .filter((it) => it.games >= MIN_EFFECTIVE_GAMES),
      boots: prev.boots
        .map((b) => ({ ...b, games: roundNum(b.games * retentionFactor, 2), wins: roundNum(b.wins * retentionFactor, 2) }))
        .filter((b) => b.games >= MIN_EFFECTIVE_GAMES),
      starters: prev.starters
        .map((st) => ({ ...st, games: roundNum(st.games * retentionFactor, 2), wins: roundNum(st.wins * retentionFactor, 2) }))
        .filter((st) => st.games >= MIN_EFFECTIVE_GAMES),
      runes: prev.runes
        .map((r) => ({ ...r, games: roundNum(r.games * retentionFactor, 2), wins: roundNum(r.wins * retentionFactor, 2) }))
        .filter((r) => r.games >= MIN_EFFECTIVE_GAMES),
      spells: prev.spells
        .map((sp) => ({ ...sp, games: roundNum(sp.games * retentionFactor, 2), wins: roundNum(sp.wins * retentionFactor, 2) }))
        .filter((sp) => sp.games >= MIN_EFFECTIVE_GAMES),
    };
  }

  const prevGames = prev.games * retentionFactor;
  const prevWins = prev.wins * retentionFactor;
  const games = roundNum(prevGames + next.games, 2);
  const wins = roundNum(prevWins + next.wins, 2);
  if (games < MIN_EFFECTIVE_GAMES) return undefined;
  const roleWr = games > 0 ? wins / games : 0.5;

  const itemMap = new Map<number, { id: number; games: number; wins: number; orderSum: number; count: number }>();
  prev.coreItems.forEach((it, idx) => {
    const g = it.games * retentionFactor;
    const w = it.wins * retentionFactor;
    itemMap.set(it.id, { id: it.id, games: g, wins: w, orderSum: idx * g, count: g });
  });
  next.coreItems.forEach((it, idx) => {
    const cur = itemMap.get(it.id) || { id: it.id, games: 0, wins: 0, orderSum: 0, count: 0 };
    cur.games += it.games;
    cur.wins += it.wins;
    cur.orderSum += idx * it.games;
    cur.count += it.games;
    itemMap.set(it.id, cur);
  });
  const coreItems: MetaItemStat[] = [...itemMap.values()]
    .filter((s) => s.games >= MIN_EFFECTIVE_GAMES)
    .map((s) => {
      const pickRate = games > 0 ? s.games / games : 0;
      const winRate = s.games > 0 ? s.wins / s.games : 0.5;
      const avgOrder = s.count > 0 ? s.orderSum / s.count : 6;
      return {
        id: s.id,
        games: roundNum(s.games, 2),
        wins: roundNum(s.wins, 2),
        pickRate: roundNum(pickRate, 4),
        winRate: roundNum(winRate, 4),
        rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr, Math.max(0, (12 - avgOrder) / 12)),
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 12)
    .map(({ rank: _r, ...rest }) => rest);

  const bootMap = new Map<number, { id: number; games: number; wins: number }>();
  for (const b of prev.boots) {
    bootMap.set(b.id, { id: b.id, games: b.games * retentionFactor, wins: b.wins * retentionFactor });
  }
  for (const b of next.boots) {
    const cur = bootMap.get(b.id) || { id: b.id, games: 0, wins: 0 };
    cur.games += b.games;
    cur.wins += b.wins;
    bootMap.set(b.id, cur);
  }
  const boots: MetaBootStat[] = [...bootMap.values()]
    .filter((s) => s.games >= MIN_EFFECTIVE_GAMES)
    .map((s) => {
      const pickRate = games > 0 ? s.games / games : 0;
      const winRate = s.games > 0 ? s.wins / s.games : 0.5;
      return {
        id: s.id,
        games: roundNum(s.games, 2),
        wins: roundNum(s.wins, 2),
        pickRate: roundNum(pickRate, 4),
        winRate: roundNum(winRate, 4),
        rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr),
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 5)
    .map(({ rank: _r, ...rest }) => rest);

  const starterMap = new Map<string, { ids: number[]; games: number; wins: number }>();
  for (const st of prev.starters) {
    const key = st.ids.join(',');
    starterMap.set(key, { ids: st.ids, games: st.games * retentionFactor, wins: st.wins * retentionFactor });
  }
  for (const st of next.starters) {
    const key = st.ids.join(',');
    const cur = starterMap.get(key) || { ids: st.ids, games: 0, wins: 0 };
    cur.games += st.games;
    cur.wins += st.wins;
    starterMap.set(key, cur);
  }
  const starters: MetaStarterStat[] = [...starterMap.values()]
    .filter((s) => s.games >= MIN_EFFECTIVE_GAMES)
    .map((s) => {
      const pickRate = games > 0 ? s.games / games : 0;
      const winRate = s.games > 0 ? s.wins / s.games : 0.5;
      return {
        ids: s.ids,
        games: roundNum(s.games, 2),
        wins: roundNum(s.wins, 2),
        pickRate: roundNum(pickRate, 4),
        winRate: roundNum(winRate, 4),
        rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr),
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 5)
    .map(({ rank: _r, ...rest }) => rest);

  const runeMap = new Map<string, { primaryStyleId: number; subStyleId: number; selectedPerkIds: number[]; games: number; wins: number }>();
  for (const r of prev.runes) {
    const key = `${r.primaryStyleId}:${r.subStyleId}:${r.selectedPerkIds.join(',')}`;
    runeMap.set(key, {
      primaryStyleId: r.primaryStyleId,
      subStyleId: r.subStyleId,
      selectedPerkIds: r.selectedPerkIds,
      games: r.games * retentionFactor,
      wins: r.wins * retentionFactor,
    });
  }
  for (const r of next.runes) {
    const key = `${r.primaryStyleId}:${r.subStyleId}:${r.selectedPerkIds.join(',')}`;
    const cur = runeMap.get(key) || { primaryStyleId: r.primaryStyleId, subStyleId: r.subStyleId, selectedPerkIds: r.selectedPerkIds, games: 0, wins: 0 };
    cur.games += r.games;
    cur.wins += r.wins;
    runeMap.set(key, cur);
  }
  const runes: MetaRuneStat[] = [...runeMap.values()]
    .filter((s) => s.games >= MIN_EFFECTIVE_GAMES)
    .map((s) => {
      const pickRate = games > 0 ? s.games / games : 0;
      const winRate = s.games > 0 ? s.wins / s.games : 0.5;
      return {
        primaryStyleId: s.primaryStyleId,
        subStyleId: s.subStyleId,
        selectedPerkIds: s.selectedPerkIds,
        games: roundNum(s.games, 2),
        wins: roundNum(s.wins, 2),
        winRate: roundNum(winRate, 4),
        rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr),
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 5)
    .map(({ rank: _r, ...rest }) => rest);

  const spellMap = new Map<string, { ids: number[]; games: number; wins: number }>();
  for (const sp of prev.spells) {
    const key = sp.ids.join(',');
    spellMap.set(key, { ids: sp.ids, games: sp.games * retentionFactor, wins: sp.wins * retentionFactor });
  }
  for (const sp of next.spells) {
    const key = sp.ids.join(',');
    const cur = spellMap.get(key) || { ids: sp.ids, games: 0, wins: 0 };
    cur.games += sp.games;
    cur.wins += sp.wins;
    spellMap.set(key, cur);
  }
  const spells: MetaSpellStat[] = [...spellMap.values()]
    .filter((s) => s.games >= MIN_EFFECTIVE_GAMES)
    .map((s) => {
      const pickRate = games > 0 ? s.games / games : 0;
      const winRate = s.games > 0 ? s.wins / s.games : 0.5;
      return {
        ids: s.ids,
        games: roundNum(s.games, 2),
        wins: roundNum(s.wins, 2),
        winRate: roundNum(winRate, 4),
        rank: bayesianRankScore(s.wins, s.games, pickRate, roleWr),
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 5)
    .map(({ rank: _r, ...rest }) => rest);

  return {
    games,
    wins,
    winRate: roundNum(roleWr, 4),
    coreItems,
    boots,
    starters,
    runes,
    spells,
  };
}

export function mergeMetaBuilds(prev: MetaBuilds, fresh: MetaBuilds, maxWindowGames = MAX_WINDOW_GAMES): MetaBuilds {
  if (fresh.sampleGames <= 0) return prev;
  const retentionFactor = prev.sampleGames > 0 && prev.sampleGames + fresh.sampleGames > maxWindowGames
    ? Math.max(0, (maxWindowGames - fresh.sampleGames) / prev.sampleGames)
    : 1;

  const champIds = new Set([...Object.keys(prev.champions), ...Object.keys(fresh.champions)]);
  const champions: MetaBuilds['champions'] = {};

  for (const champId of champIds) {
    const prevRoles = prev.champions[champId] || {};
    const freshRoles = fresh.champions[champId] || {};
    const mergedRoles: Partial<Record<BuildMode, MetaRoleBuild>> = {};
    for (const mode of BUILD_MODES) {
      const merged = mergeRoleBuilds(prevRoles[mode], freshRoles[mode], retentionFactor);
      if (merged) mergedRoles[mode] = merged;
    }
    if (Object.keys(mergedRoles).length) {
      champions[champId] = mergedRoles;
    }
  }

  return {
    patch: fresh.patch,
    generatedAt: fresh.generatedAt,
    sampleGames: Math.round(prev.sampleGames * retentionFactor + fresh.sampleGames),
    champions,
  };
}

async function collectSamplePlayers(apiKey: string, limiter: RiotRateLimiter) {
  const soloHigh: { puuid: string; region: 'europe' | 'asia'; queueId: number }[] = [];
  const flexHigh: { puuid: string; region: 'europe' | 'asia'; queueId: number }[] = [];
  const masterPool: { puuid: string; region: 'europe' | 'asia'; queueId: number }[] = [];
  const seen = new Set<string>();

  for (const { platform, region } of PLATFORMS) {
    for (const q of QUEUES) {
      for (const tier of ['challenger', 'grandmaster', 'master'] as const) {
        const url = `https://${platform}.api.riotgames.com/lol/league/v4/${tier}leagues/by-queue/${q.leagueQueue}`;
        const list = await riotGet<RiotLeagueList>(url, apiKey, limiter);
        const entries = shuffle(list?.entries || []);
        for (const entry of entries) {
          if (!entry.puuid) continue;
          const dedupKey = `${region}:${q.queueId}:${entry.puuid}`;
          if (seen.has(dedupKey)) continue;
          seen.add(dedupKey);
          const item = { puuid: entry.puuid, region, queueId: q.queueId };
          if (tier === 'master') masterPool.push(item);
          else if (q.queueId === 420) soloHigh.push(item);
          else flexHigh.push(item);
        }
      }
    }
  }

  const soloTarget = Math.round(MAX_PUUIDS_TOTAL * 0.8);
  const flexTarget = MAX_PUUIDS_TOTAL - soloTarget;
  const picked = [
    ...shuffle(soloHigh).slice(0, soloTarget),
    ...shuffle(flexHigh).slice(0, flexTarget),
  ];
  if (picked.length < MAX_PUUIDS_TOTAL) {
    picked.push(...shuffle(masterPool).slice(0, MAX_PUUIDS_TOTAL - picked.length));
  }
  return shuffle(picked);
}

function readPreviousSamePatch(patch: string): MetaBuildsWithHistory | null {
  if (!fs.existsSync(OUT_FILE)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')) as MetaBuildsWithHistory;
    if (parsed && parsed.patch === patch && parsed.champions && typeof parsed.sampleGames === 'number') {
      return parsed;
    }
  } catch { /* ignore invalid previous file */ }
  return null;
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const apiKey = process.env.RIOT_API_KEY?.trim();
  if (!apiKey) {
    console.error('Missing RIOT_API_KEY environment variable.');
    process.exit(1);
  }

  console.log('Loading champion and item catalog...');
  const catalog = await loadCatalog();
  console.log(`Target patch: ${catalog.patch} (${catalog.fullVersion})`);

  const previous = readPreviousSamePatch(catalog.patch);
  const alreadyProcessed = new Set<string>(previous?.recentMatchIds || []);
  if (previous) {
    console.log(`Found existing patch ${catalog.patch} snapshot (${previous.sampleGames} games, ${alreadyProcessed.size} tracked IDs).`);
  }

  const limiter = new RiotRateLimiter();
  const players = await collectSamplePlayers(apiKey, limiter);
  console.log(`Sampled ${players.length} high-elo player queues (Challenger/Grandmaster/Master).`);

  const matchQueue: { matchId: string; region: 'europe' | 'asia'; recency: number }[] = [];
  const seenMatches = new Set<string>(alreadyProcessed);
  const aramSamplePlayers = new Set(players.slice(0, Math.ceil(players.length * 0.25)).map((p) => `${p.region}:${p.puuid}`));

  for (const player of players) {
    if (Date.now() - startedAt > MAX_RUNTIME_MS * 0.25) break;
    const count = player.queueId === 420 ? 15 : 10;
    const url = `https://${player.region}.api.riotgames.com/lol/match/v5/matches/by-puuid/${encodeURIComponent(player.puuid)}/ids?queue=${player.queueId}&type=ranked&start=0&count=${count}`;
    const ids = await riotGet<string[]>(url, apiKey, limiter);
    (ids || []).forEach((matchId, idx) => {
      if (!seenMatches.has(matchId)) {
        seenMatches.add(matchId);
        matchQueue.push({ matchId, region: player.region, recency: idx });
      }
    });

    const aramKey = `${player.region}:${player.puuid}`;
    if (aramSamplePlayers.has(aramKey)) {
      aramSamplePlayers.delete(aramKey);
      const aramUrl = `https://${player.region}.api.riotgames.com/lol/match/v5/matches/by-puuid/${encodeURIComponent(player.puuid)}/ids?queue=${ARAM_QUEUE_ID}&start=0&count=10`;
      const aramIds = await riotGet<string[]>(aramUrl, apiKey, limiter);
      (aramIds || []).forEach((matchId, idx) => {
        if (!seenMatches.has(matchId)) {
          seenMatches.add(matchId);
          matchQueue.push({ matchId, region: player.region, recency: idx });
        }
      });
    }
  }

  const sampledMatches = shuffle(matchQueue)
    .sort((a, b) => a.recency - b.recency)
    .slice(0, MAX_MATCHES_TOTAL);
  console.log(`Collected ${matchQueue.length} new unique match IDs; downloading up to ${sampledMatches.length} matches...`);

  const aggregator = new MetaAggregator(catalog);
  const newlyProcessedIds: string[] = [];
  let processed = 0;

  for (const m of sampledMatches) {
    if (Date.now() - startedAt > MAX_RUNTIME_MS) {
      console.log('Time budget reached; saving accumulated matches...');
      break;
    }
    const url = `https://${m.region}.api.riotgames.com/lol/match/v5/matches/${encodeURIComponent(m.matchId)}`;
    const dto = await riotGet<RiotMatchDto>(url, apiKey, limiter);
    processed += 1;
    if (dto) {
      aggregator.ingestMatch(dto);
      newlyProcessedIds.push(m.matchId);
    }
    if (processed % 100 === 0 || processed === sampledMatches.length) {
      console.log(`Processed ${processed}/${sampledMatches.length} matches (valid patch ${catalog.patch} games: ${aggregator.sampleGames})`);
    }
  }

  const freshOutput = aggregator.buildOutput();
  const merged = previous ? mergeMetaBuilds(previous, freshOutput) : freshOutput;
  const combinedHistory = [...(previous?.recentMatchIds || []), ...newlyProcessedIds].slice(-MAX_TRACKED_MATCH_IDS);
  const finalOutput: MetaBuildsWithHistory = {
    ...merged,
    recentMatchIds: combinedHistory,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(finalOutput), 'utf8');
  console.log(`Saved ${Object.keys(finalOutput.champions).length} champions from ${finalOutput.sampleGames} rolling valid games to ${OUT_FILE}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
