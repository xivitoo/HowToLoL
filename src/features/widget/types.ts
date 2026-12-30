// What the main window sends the widget window: the widget's state, settings, and pre-resolved
// live match payload so the widget process never has to load the full database into RAM.
import type { OverlaySettings, ThemeMode } from '../../core/settings/defaults.ts';
import type { Rank } from '../../core/lcu/types.ts';
import type { PlayingGame } from '../../core/live/types.ts';
import type { GameBuild } from '../liveGame/index.ts';

export type PurchaseTier = 'none' | 'part' | 'full';

export interface PurchaseAlert {
  key: string;
  tier: PurchaseTier;
}

export interface WidgetItemInfo {
  id: number;
  name: string;
  iconUrl: string;
  count?: number;
}

export interface WidgetSkillInfo {
  key: string;
  level: number;
  name: string;
  iconUrl: string | null;
}

export interface WidgetOppSpell {
  id: number;
  slot: number;
  name: string;
  iconUrl: string;
  cooldown: string;
}

export interface WidgetRankPair {
  solo: Rank | null;
  flex: Rank | null;
}

export interface WidgetOppInfo {
  name: string | null;
  championId: string;
  champName: string;
  champIconUrl: string;
  ranks: WidgetRankPair | null;
  fallbackRank: Rank | null;
  items: number[];
  boughtItems: WidgetItemInfo[];
  spells: WidgetOppSpell[];
}

export interface WidgetPayload {
  gold: number;
  gameTime: number;
  needsStarters: boolean;
  startersCost: number;
  starters: WidgetItemInfo[];
  nextItem: WidgetItemInfo | null;
  missingGold: number;
  buyPart: { item: WidgetItemInfo; cost: number } | null;
  why: { key: string; params?: Record<string, string | number> } | null;
  alert: PurchaseAlert;
  buildStrip: { item: WidgetItemInfo; owned: boolean }[];
  nextSkill: WidgetSkillInfo | null;
  opp: WidgetOppInfo | null;
  cosmicRune: { name: string; iconUrl: string | null };
  pinned?: boolean;
  momentum?: 'ahead' | 'even' | 'behind';
}

export interface WidgetState {
  gameActive: boolean;
  moveMode: boolean;
  preview: boolean;
  userHidden: boolean;
  opacity: number;
}

export interface WidgetUpdate {
  state: WidgetState;
  language: string;
  theme?: ThemeMode;
  overlay: OverlaySettings;
  game: PlayingGame | null;
  model: GameBuild | null;
  payload: WidgetPayload | null;
}

export const WIDGET_UPDATE = 'widget:update';
export const WIDGET_READY = 'widget:ready';
// From the widget's size slider (move mode) to the main window, which owns the settings.
export const WIDGET_SCALE = 'widget:scale';
export const SCALE_MIN = 0.6;
export const SCALE_MAX = 1.4;
