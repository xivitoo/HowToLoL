// The recommendation engine with the app's context: the player's champion pool, overrides,
// mastery, history and — with the client connected — the champions the player may pick.
// Also the build shown in the Build view.
import type { BuildMode } from '../../core/data/types.ts';
import { recommendBuild } from '../../core/engine/builds/recommendBuild.ts';
import { championMatchups, suggestCounters, type CounterRequest } from '../../core/engine/counters/suggestCounters.ts';
import { inferRoles, type RolePick } from '../../core/engine/roles.ts';
import { runeGuide, type RuneGuide, type RuneGuideQuery } from '../../core/engine/runes.ts';
import { teamNotes, type TeamNotes, type TeamQuery } from '../../core/engine/team/teamNotes.ts';
import type { Build, BuildRequest, CounterPick } from '../../core/engine/types.ts';
import { Store } from '../../shared/lib/Store.ts';
import type { ClientService } from '../client/index.ts';
import type { DatabaseService } from '../database/index.ts';
import type { MatchHistoryService } from '../matchHistory/index.ts';
import type { SettingsService } from '../settings/index.ts';

export interface BuildTarget { championId: string | null; enemyId: string | null; role: BuildMode | null; enemyIds?: string[] }

export class BuildService {
  readonly store = new Store<{ target: BuildTarget }>({ target: { championId: null, enemyId: null, role: null } });

  constructor(
    private readonly database: DatabaseService,
    private readonly settings: SettingsService,
    private readonly client: ClientService,
    private readonly history: MatchHistoryService,
  ) {}

  private get db() {
    const data = this.database.data;
    if (!data) throw new Error('The database is not loaded');
    return data.db;
  }

  setTarget(target: BuildTarget) { this.store.set({ target }); }

  counters(req: CounterRequest & { useClient?: boolean }): CounterPick[] {
    const s = this.settings.value;
    return suggestCounters(this.db, {
      ...req, pool: s.pool, overrides: s.counterOverrides, mastery: this.client.mastery, history: this.history.learnFrom(),
      pickableIds: req.useClient ? this.client.pickable : null,
    });
  }

  matchups(id: string) { return championMatchups(this.db, id, this.settings.value.counterOverrides); }
  inferRoles(picks: RolePick[]) { return inferRoles(this.db, picks); }
  team(query: TeamQuery): TeamNotes { return teamNotes(this.db, query); }
  runes(query: RuneGuideQuery): RuneGuide { return runeGuide(this.db, query); }

  savedFocus(championId: string | null | undefined) {
    return (championId && this.settings.value.champFocus?.[championId]) || 'balanced';
  }

  setSavedFocus(championId: string, focus: 'balanced' | 'offensive' | 'defensive' | 'utility') {
    const next = { ...(this.settings.value.champFocus || {}) };
    if (focus === 'balanced') delete next[championId];
    else next[championId] = focus;
    this.settings.set({ champFocus: next });
  }

  champNote(championId: string | null | undefined) {
    return (championId && this.settings.value.champNotes?.[championId]) || '';
  }

  setChampNote(championId: string, note: string) {
    const trimmed = note.trim();
    const next = { ...(this.settings.value.champNotes || {}) };
    if (!trimmed) delete next[championId];
    else next[championId] = trimmed;
    this.settings.set({ champNotes: next });
  }

  async build(req: BuildRequest): Promise<Build> {
    const focus = req.focus ?? this.savedFocus(req.championId);
    return recommendBuild(this.db, { ...req, focus, history: this.history.learnFrom() });
  }
}
