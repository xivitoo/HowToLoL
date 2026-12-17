// The champion and item database built from Data Dragon (data/builder). Language-independent
// files; the translated texts live in texts/<lang>.json and are merged in by the UI.

export type Role = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'SUPPORT';
export const ROLES: Role[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'SUPPORT'];

export type BuildMode = Role | 'ARAM';
export const BUILD_MODES: BuildMode[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'SUPPORT', 'ARAM'];

export interface DbMeta {
  schema?: number;
  version: string;
  languages?: string[];
  builtAt: string;
  champions: number;
  items: number;
  failures?: number;
}

export interface ChampionSpell {
  key: string;
  cooldown: string;
  cost: string;
  range: string;
  maxrank: number;
  icon: string;
  labels: string[];
}

export interface ChampionScaling {
  ap: number;
  ad: number;
  attack: number;
  onHit: number;
  attackSpeed: number;
  crit: number;
  critChance: number;
}

export interface Champion {
  id: string;
  key: number;
  tags: string[];
  resource: string;
  info: Record<string, number>;
  stats: Record<string, number>;
  positions: Role[];
  positionRates: Partial<Record<Role, number>> | null;
  archetypes: string[];
  attackType: string;
  damageType: 'AD' | 'AP';
  ratings: Record<string, number>;
  passiveIcon: string;
  spells: ChampionSpell[];
  traits: Record<string, number>;
  scaling?: ChampionScaling;
  icon: string;
}

export interface ItemFeatures {
  stats: Record<string, number>;
  flags: Record<string, boolean>;
  passives: string[];
  values?: Record<string, number>;
}

export interface ItemEffectText {
  name: string;
  text: string;
  active?: boolean;
}

export interface Item {
  id: number;
  nameEn: string;
  gold: { base: number; total: number; sell: number; purchasable?: boolean };
  tags: string[];
  from: number[];
  into: number[];
  category: string;
  maps?: number[];
  features: ItemFeatures;
  effects?: ItemEffectText[];
  icon: string;
}

export interface Rune {
  id: number;
  key: string;
  nameEn: string;
  icon: string;
}

export interface RuneTree extends Rune {
  slots: Rune[][];
}

export interface RuneData {
  trees: RuneTree[];
  shards: { id: number; icon: string }[];
}

export interface SummonerSpell {
  id: number;
  key: string;
  nameEn: string;
  cooldown: string;
  aramOnly?: boolean;
  icon: string;
}

export interface MetaItemStat {
  id: number;
  games: number;
  wins: number;
  pickRate: number;
  winRate: number;
}

export interface MetaBootStat {
  id: number;
  games: number;
  wins: number;
  pickRate: number;
  winRate: number;
}

export interface MetaStarterStat {
  ids: number[];
  games: number;
  wins: number;
  pickRate: number;
  winRate: number;
}

export interface MetaRuneStat {
  primaryStyleId: number;
  subStyleId: number;
  selectedPerkIds: number[];
  games: number;
  wins: number;
  winRate: number;
}

export interface MetaSpellStat {
  ids: number[];
  games: number;
  wins: number;
  winRate: number;
}

export interface MetaRoleBuild {
  games: number;
  wins: number;
  winRate: number;
  coreItems: MetaItemStat[];
  boots: MetaBootStat[];
  starters: MetaStarterStat[];
  runes: MetaRuneStat[];
  spells: MetaSpellStat[];
}

export interface MetaBuilds {
  patch: string;
  generatedAt: string;
  sampleGames: number;
  champions: Record<string, Partial<Record<BuildMode, MetaRoleBuild>>>;
}

export interface RawDatabase {
  meta: DbMeta | null;
  champions: Champion[];
  items: Item[];
  runes: RuneData;
  summoners: SummonerSpell[];
  metaBuilds?: MetaBuilds | null;
}

export interface Db extends RawDatabase {
  byId: Record<string, Champion>;
  byKey: Record<number, Champion>;
  itemById: Record<number, Item>;
  metaBuilds?: MetaBuilds | null;
}

export interface DbTexts {
  champions: Record<string, ChampionTexts>;
  items: Record<number, { name: string; plaintext: string; description: string }>;
  runes: Record<number, { name: string; description?: string }>;
  summoners: Record<string, { name: string; description: string }>;
}

export interface ChampionTexts {
  name: string;
  title: string;
  blurb: string;
  allytips: string[];
  enemytips: string[];
  passive: { name: string; description: string };
  spells: { name: string; description: string; costType: string }[];
}
