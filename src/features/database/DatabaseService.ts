// Loads the active database (the downloaded copy when at least as new as the bundled one) with
// the texts of the current language, and downloads a new one from Data Dragon on request or startup.
// Also loads and silently refreshes high-elo meta-builds.json every 24 hours without re-downloading icons.
import { buildDatabase, latestVersion, type Progress } from '../../core/data/builder/buildDatabase.ts';
import { chooseDatabase, compareVersions, loadDatabase, parseMetaBuilds, readMeta } from '../../core/data/store.ts';
import type { DbMeta, DbTexts, MetaBuilds } from '../../core/data/types.ts';
import {
  assetUrl,
  builderIo,
  commitDatabase,
  databaseReader,
  dataFolders,
  fetchJson,
  fetchText,
  META_BUILDS_URL,
  readBundledMetaBuilds,
  readUserMetaBuilds,
  startDatabaseBuild,
  writeUserMetaBuilds,
  type DatabaseSource,
} from '../../platform/index.ts';
import { I18nService } from '../../shared/i18n/I18nService.ts';
import { Store } from '../../shared/lib/Store.ts';
import { GameData } from './GameData.ts';

export const META_REFRESH_MS = 24 * 60 * 60 * 1000;

export interface DatabaseState { data: GameData | null; loaded: boolean; progress: Progress | null }

export function isMetaBuildsStale(meta: MetaBuilds | null | undefined, now = Date.now()): boolean {
  if (!meta || !meta.generatedAt) return true;
  const ts = Date.parse(meta.generatedAt);
  if (Number.isNaN(ts)) return true;
  return now - ts > META_REFRESH_MS;
}

export function pickNewestMetaBuilds(userText: string | null, bundledText: string | null): MetaBuilds | null {
  const user = parseMetaBuilds(userText);
  const bundled = parseMetaBuilds(bundledText);
  if (!user) return bundled;
  if (!bundled) return user;
  const userHasData = user.sampleGames > 0 && Object.keys(user.champions).length > 0;
  const bundledHasData = bundled.sampleGames > 0 && Object.keys(bundled.champions).length > 0;
  if (!userHasData && bundledHasData) return bundled;
  if (!bundledHasData && userHasData) return user;
  const userTs = Date.parse(user.generatedAt);
  const bundledTs = Date.parse(bundled.generatedAt);
  if (Number.isNaN(userTs)) return bundled;
  if (Number.isNaN(bundledTs)) return user;
  return userTs >= bundledTs ? user : bundled;
}

export class DatabaseService {
  readonly store = new Store<DatabaseState>({ data: null, loaded: false, progress: null });
  private readonly i18n: I18nService;
  private source: DatabaseSource | null = null;
  private currentLang = 'en';
  private currentTexts: DbTexts | null = null;
  private currentIconUrl: ((rel: string) => string) | null = null;
  private updating: Promise<DbMeta> | null = null;
  private refreshingMeta: Promise<boolean> | null = null;

  constructor(i18n: I18nService) {
    this.i18n = i18n;
  }

  get data(): GameData | null { return this.store.get().data; }

  private async activeSource(): Promise<DatabaseSource | null> {
    const [user, bundled] = await Promise.all([readMeta(databaseReader('user')), readMeta(databaseReader('bundled'))]);
    return chooseDatabase(user, bundled);
  }

  async load(lang: string): Promise<GameData | null> {
    this.currentLang = lang;
    this.source = await this.activeSource();
    if (!this.source) {
      this.store.set({ data: null, loaded: true });
      return null;
    }
    const read = databaseReader(this.source);
    const [db, folders, textsJson, userMeta, bundledMeta] = await Promise.all([
      loadDatabase(read),
      dataFolders(),
      read(`texts/${lang}.json`),
      readUserMetaBuilds(),
      readBundledMetaBuilds(),
    ]);
    db.metaBuilds = pickNewestMetaBuilds(userMeta, bundledMeta) ?? db.metaBuilds ?? null;
    const texts: DbTexts = JSON.parse(textsJson || (await read('texts/en.json')) || '{"champions":{},"items":{},"runes":{},"summoners":{}}');
    const source = this.source;
    const iconUrl = (rel: string) => assetUrl(folders, source, rel);
    this.currentTexts = texts;
    this.currentIconUrl = iconUrl;
    const data = new GameData(db, texts, iconUrl);
    this.store.set({ data, loaded: true });
    this.i18n.setChampionNames((id) => data.champName(id));
    return data;
  }

  async checkUpdate(): Promise<{ current: string | null; latest: string; outdated: boolean }> {
    const latest = await latestVersion(fetchJson);
    const meta: DbMeta | null = this.data ? this.data.meta : null;
    const current = meta ? meta.version : null;
    return { current, latest, outdated: !current || compareVersions(latest, current) > 0 };
  }

  async update(lang?: string): Promise<DbMeta> {
    if (lang) this.currentLang = lang;
    if (this.updating) return this.updating;
    this.updating = (async () => {
      const preservedMeta = await readUserMetaBuilds().catch(() => null);
      await startDatabaseBuild();
      try {
        const meta = await buildDatabase({ io: builderIo(), onProgress: (progress) => this.store.set({ progress }) });
        await commitDatabase();
        if (preservedMeta && parseMetaBuilds(preservedMeta)) {
          await writeUserMetaBuilds(preservedMeta).catch(() => undefined);
        }
        await this.load(this.currentLang);
        void this.refreshMetaBuilds();
        return meta;
      } finally {
        this.updating = null;
        this.store.set({ progress: null });
      }
    })();
    return this.updating;
  }

  async refreshMetaBuilds(force = false): Promise<boolean> {
    if (this.refreshingMeta) return this.refreshingMeta;
    this.refreshingMeta = (async () => {
      try {
        const current = this.data?.db.metaBuilds ?? null;
        if (!force && !isMetaBuildsStale(current)) return false;
        const text = await fetchText(META_BUILDS_URL);
        const parsed = parseMetaBuilds(text);
        if (!parsed) return false;
        if (current && current.sampleGames > 0 && (parsed.sampleGames <= 0 || Object.keys(parsed.champions).length === 0)) {
          return false;
        }
        if (current && Date.parse(parsed.generatedAt) <= Date.parse(current.generatedAt)) return false;
        await writeUserMetaBuilds(JSON.stringify(parsed));
        if (this.data && this.currentTexts && this.currentIconUrl) {
          const nextDb = { ...this.data.db, metaBuilds: parsed };
          const nextData = new GameData(nextDb, this.currentTexts, this.currentIconUrl);
          this.store.set({ data: nextData });
        }
        return true;
      } catch {
        return false;
      } finally {
        this.refreshingMeta = null;
      }
    })();
    return this.refreshingMeta;
  }

  async autoUpdate(): Promise<boolean> {
    try {
      const { outdated } = await this.checkUpdate();
      if (!outdated) return false;
      await this.update();
      return true;
    } catch {
      return false;
    }
  }
}