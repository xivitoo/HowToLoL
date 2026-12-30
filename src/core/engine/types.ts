// Results of the recommendation engine. Every text is a translation key (shared/json TextKey).
import type { BuildMode, MetaBuilds } from '../data/types.ts';
import type { TextKey } from '../shared/json.ts';

export type BuildClass = 'marksman' | 'mage-burst' | 'mage-battle' | 'mage-artillery' | 'assassin-ad' | 'bruiser'
  | 'ap-bruiser' | 'tank' | 'enchanter' | 'support-tank';

export type ItemStyle = BuildClass | 'onhit' | 'crit-fighter' | 'ap-attacker' | 'caster-ad';

export type BuildFocus = 'balanced' | 'offensive' | 'defensive' | 'utility';
export const BUILD_FOCUSES: readonly BuildFocus[] = ['balanced', 'offensive', 'defensive', 'utility'] as const;

export interface TeamAlert {
  level: 'warn' | 'info' | 'plus';
  key: string;
  params?: Record<string, string | number>;
}

export interface Threats {
  ad: number;
  ap: number;
  healing: number;
  tanks: number;
  burstAD: number;
  burstAP: number;
  cc: number;
  autoAttack: number;
  shields: number;
  empty: boolean;
  live?: boolean;
  defence?: { armor: number; mr: number; hp: number };
  pen?: { armor: number; magic: number };
  antiHeal?: number;
  allyGrievous?: boolean;
}

export interface Reason extends TextKey {
  delta?: number;
}

export interface CounterPick {
  id: string;
  score: number;
  reasons: Reason[];
}

export interface RunePage {
  primaryStyleId: number;
  subStyleId: number;
  selectedPerkIds: number[];
}

export interface RecommendedRunes extends RunePage {
  reasons: string[];
}

export interface SkillOrder {
  max: string[];
  levels: string[] | null;
  known: boolean;
}

export interface Loadout {
  runes: RecommendedRunes | null;
  spells: { ids: number[]; reason: string };
  skills: SkillOrder;
}

export interface BuildItem {
  id: number;
  stats?: string[];
  owned?: boolean;
  reasons: TextKey[];
}

export interface NextPurchase {
  id: number;
  cost: number;
  buy: { id: number; cost: number } | null;
  parts: { id: number; owned: boolean; cost: number }[];
  reasons?: TextKey[];
}

export interface Build extends Loadout {
  championId: string;
  enemyId: string | null;
  role: BuildMode;
  cls: BuildClass;
  style: ItemStyle;
  threats: TextKey[];
  starters: { id: number; count: number }[];
  boots: { id: number; upgrade: number | null; reason: string } | null;
  core: BuildItem[];
  situational: BuildItem[];
  full: number[];
  order: number[];
  next?: NextPurchase | null;
  focus?: BuildFocus;
  suggestedFocus?: { focus: BuildFocus; reason: TextKey } | null;
  teamAlerts?: TeamAlert[];
  metaUsed?: boolean;
  metaPatch?: string | null;
}

export interface LearningEntry {
  id: string;
  championId: string;
  role?: string | null;
  opponentId: string | null;
  enemies: { championId: string | null; position?: string | null; items?: number[] }[];
  items: number[];
  win: boolean | null;
}

export interface BuildRequest {
  championId: string;
  enemyId?: string | null;
  enemyIds?: (string | null)[];
  role?: BuildMode | null;
  enemyItems?: Record<string, number[]> | null;
  enemyStats?: Record<string, { kills?: number; deaths?: number; assists?: number }> | null;
  enemyLevels?: Record<string, number> | null;
  allyItems?: Record<string, number[]> | null;
  ownedItems?: number[] | null;
  hiddenBoots?: { id: number | null; finished: boolean } | null;
  gold?: number | null;
  history?: LearningEntry[] | null;
  metaBuilds?: MetaBuilds | null;
  focus?: BuildFocus | null;
  momentum?: 'ahead' | 'even' | 'behind' | null;
}
