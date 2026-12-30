// The settings and their defaults. The file format is the one the Electron versions wrote, so
// settings carried over from them load unchanged.
import { DEFAULT_LANGUAGE } from '../data/locales.ts';

export const PROFILE_KEYS = ['pool', 'counterOverrides', 'preferredPicks', 'preferredBans', 'flashOnD', 'champNotes', 'champFocus'] as const;

export interface OverlaySettings {
  enabled: boolean;
  sounds: boolean;
  opacity: number;
  // Size of the widget, 1 = 100%.
  scale: number;
  // Logical (DPI-independent) position of the widget, null: default place.
  bounds: { x: number; y: number } | null;
  toggleKey: string;
}

export type ThemeMode = 'dark' | 'light';

export interface SettingsData {
  language: string;
  theme: ThemeMode;
  leagueDir: string;
  // Champion ids per role.
  pool: Record<string, string[]>;
  // Preferred pick / ban champion id per role for automatic preselection in Draft.
  preferredPicks: Record<string, string | null>;
  preferredBans: Record<string, string | null>;
  // Enemy champion id -> champions that beat it (replaces the curated list).
  counterOverrides: Record<string, string[]>;
  alwaysOnTop: boolean;
  autoOpenDraft: boolean;
  autoOpenLive: boolean;
  autoImportRunes: boolean;
  autoImportSpells: boolean;
  autoAcceptQueue: boolean;
  autoPreselectPick: boolean;
  autoPreselectBan: boolean;
  flashOnD: boolean;
  // Personal OTP notes per champion id.
  champNotes: Record<string, string>;
  // Saved favorite build focus per champion id.
  champFocus: Record<string, 'balanced' | 'offensive' | 'defensive' | 'utility'>;
  overlay: OverlaySettings;
  profilesMigrated?: boolean;
}

export type ProfileSettings = Pick<SettingsData, typeof PROFILE_KEYS[number]>;

export const DEFAULTS: SettingsData = {
  language: DEFAULT_LANGUAGE,
  theme: 'dark',
  leagueDir: '',
  pool: { TOP: [], JUNGLE: [], MIDDLE: [], BOTTOM: [], SUPPORT: [] },
  preferredPicks: { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, SUPPORT: null },
  preferredBans: { TOP: null, JUNGLE: null, MIDDLE: null, BOTTOM: null, SUPPORT: null },
  counterOverrides: {},
  alwaysOnTop: false,
  autoOpenDraft: true,
  autoOpenLive: true,
  autoImportRunes: false,
  autoImportSpells: false,
  autoAcceptQueue: false,
  autoPreselectPick: false,
  autoPreselectBan: false,
  flashOnD: true,
  champNotes: {},
  champFocus: {},
  overlay: {
    enabled: true,
    sounds: true,
    opacity: 0.92,
    scale: 1,
    bounds: null,
    toggleKey: 'CommandOrControl+Shift+H',
  },
};
