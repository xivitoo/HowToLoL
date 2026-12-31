// The in-game widget's behaviour, run in the main window: shown only while a match runs (or in
// preview / move mode), hidden with a global hotkey, moved after a press on its move button,
// placed where the player left it. Resolves all display data in the main window so the overlay
// window stays lightweight without duplicating the database in RAM.
import type { PlayingGame } from '../../core/live/types.ts';
import { nativeEvents, registerHotkeys, widgetWindow, windowMessages } from '../../platform/index.ts';
import { Store } from '../../shared/lib/Store.ts';
import type { BuildService } from '../builds/index.ts';
import type { DatabaseService, GameData } from '../database/index.ts';
import {
  bought,
  buildForGame,
  isPlaying,
  needsStarters,
  nextSkill,
  startersCost,
  type GameBuild,
  type LiveGameService,
} from '../liveGame/index.ts';
import type { SettingsService } from '../settings/index.ts';
import { COSMIC_INSIGHT_ID } from './hooks/useEnemySpellTimers.ts';
import {
  SCALE_MAX,
  SCALE_MIN,
  WIDGET_READY,
  WIDGET_SCALE,
  WIDGET_UPDATE,
  type PurchaseAlert,
  type WidgetItemInfo,
  type WidgetOppInfo,
  type WidgetPayload,
  type WidgetSkillInfo,
  type WidgetState,
  type WidgetUpdate,
} from './types.ts';
import { widgetKey } from './widgetKey.ts';

const SAVE_DELAY_MS = 400;

function resolveItem(data: GameData, id: number, count?: number): WidgetItemInfo | null {
  const it = data.item(id);
  if (!it) return null;
  return { id: it.id, name: it.name, iconUrl: data.asset(it.icon), ...(count && count > 1 ? { count } : {}) };
}

function computeAlert(data: GameData, game: PlayingGame, model: GameBuild, starters: boolean, starterTotal: number): PurchaseAlert {
  if (starters) {
    return starterTotal <= game.me.gold ? { key: 'starters', tier: 'full' } : { key: '', tier: 'none' };
  }
  const next = model.build.next;
  if (!next || !data.item(next.id)) return { key: '', tier: 'none' };
  if (next.cost - game.me.gold <= 0) return { key: `full:${next.id}`, tier: 'full' };
  if (next.buy && next.buy.id !== next.id) return { key: `part:${next.id}:${next.buy.id}`, tier: 'part' };
  return { key: '', tier: 'none' };
}

function buildWidgetPayload(data: GameData, game: PlayingGame, model: GameBuild): WidgetPayload {
  const { build, fullIds, opp } = model;
  const startersNeeded = needsStarters(data, game);
  const starterTotal = startersNeeded ? startersCost(data, build) : 0;
  const starters = startersNeeded
    ? build.starters.map((s) => resolveItem(data, s.id, s.count)).filter((x): x is WidgetItemInfo => !!x)
    : [];

  const next = build.next;
  const nextItem = next ? resolveItem(data, next.id) : null;
  const missingGold = next ? next.cost - game.me.gold : 0;
  const buyPartItem = next?.buy && next.buy.id !== next.id ? resolveItem(data, next.buy.id) : null;
  const buyPart = buyPartItem && next?.buy ? { item: buyPartItem, cost: next.buy.cost } : null;
  const why = next?.reasons?.[0] ?? null;

  const ownedSet = new Set(model.owned);
  const buildStrip = fullIds
    .map((id) => {
      const item = resolveItem(data, id);
      return item ? { item, owned: ownedSet.has(id) } : null;
    })
    .filter((x): x is { item: WidgetItemInfo; owned: boolean } => !!x);

  const skill = nextSkill(build, game);
  const myChamp = data.champ(game.me.championId);
  let resolvedSkill: WidgetSkillInfo | null = null;
  if (skill && myChamp) {
    const spell = skill.key === 'R' ? myChamp.spells[3] : myChamp.spells.find((s) => s.key === skill.key);
    resolvedSkill = {
      key: skill.key,
      level: skill.level,
      name: spell ? spell.name : skill.key,
      iconUrl: spell ? data.asset(spell.icon) : null,
    };
  }

  let resolvedOpp: WidgetOppInfo | null = null;
  if (opp) {
    const oppChamp = data.champ(opp.championId);
    const primaryRank = opp.ranks ? { solo: opp.ranks.solo || opp.ranks.flex, flex: null } : null;
    const boughtItems = bought(data, opp.items)
      .map((id) => resolveItem(data, id))
      .filter((x): x is WidgetItemInfo => !!x);
    const spells = opp.spells
      .map((id, slot) => {
        if (typeof id !== 'number' || id <= 0) return null;
        const summ = data.summoner(id);
        if (!summ) return null;
        return { id, slot, name: summ.name, iconUrl: data.asset(summ.icon), cooldown: summ.cooldown || '300' };
      })
      .filter((x): x is WidgetOppInfo['spells'][number] => !!x);
    resolvedOpp = {
      name: opp.name,
      championId: opp.championId || '',
      champName: oppChamp ? oppChamp.name : opp.championId || '?',
      champIconUrl: oppChamp ? data.asset(oppChamp.icon) : '',
      ranks: primaryRank,
      fallbackRank: opp.rank ?? null,
      items: opp.items,
      boughtItems,
      spells,
    };
  }

  const cosmic = data.rune(COSMIC_INSIGHT_ID);

  return {
    gold: game.me.gold,
    gameTime: game.gameTime,
    needsStarters: startersNeeded,
    startersCost: starterTotal,
    starters,
    nextItem,
    missingGold,
    buyPart,
    why,
    alert: computeAlert(data, game, model, startersNeeded, starterTotal),
    buildStrip,
    nextSkill: resolvedSkill,
    opp: resolvedOpp,
    cosmicRune: {
      name: cosmic?.name || 'Cosmic Insight',
      iconUrl: cosmic ? data.asset(cosmic.icon) : null,
    },
    pinned: Boolean(model.pinnedItemId && next?.id === model.pinnedItemId),
    momentum: model.momentum?.state ?? 'even',
  };
}

export class OverlayService {
  readonly store = new Store<WidgetState>({ gameActive: false, moveMode: false, preview: false, userHidden: false, opacity: 0.92 });
  private model: GameBuild | null = null;
  private modelKey = '';
  private pushSeq = 0;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly buildListeners: ((game: PlayingGame, model: GameBuild) => void)[] = [];

  constructor(
    private readonly settings: SettingsService,
    private readonly live: LiveGameService,
    private readonly builds: BuildService,
    private readonly database: DatabaseService,
  ) {}

  onGameBuild(fn: (game: PlayingGame, model: GameBuild) => void) {
    this.buildListeners.push(fn);
  }

  async init() {
    const { bounds, scale } = this.settings.value.overlay;
    await widgetWindow.scale(scale);
    if (bounds) await widgetWindow.place(bounds.x, bounds.y);
    await this.registerShortcuts();
    this.live.store.subscribe(() => { void this.onGame(); });
    void nativeEvents.overlayMoved((pos) => this.rememberBounds(pos));
    void nativeEvents.overlayMoveButton(() => this.toggleMove());
    void windowMessages.listen(WIDGET_READY, () => { void widgetWindow.scale(this.settings.value.overlay.scale); void this.push(); });
    void windowMessages.listen<number>(WIDGET_SCALE, (scale) => this.setScale(scale));
    this.update();
  }

  private registerShortcuts(): Promise<string[]> {
    return registerHotkeys([[this.settings.value.overlay.toggleKey, () => this.toggleVisible()]]);
  }

  private rememberBounds(pos: { x: number; y: number }) {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.settings.set({ overlay: { ...this.settings.value.overlay, bounds: { x: Math.round(pos.x), y: Math.round(pos.y) } } });
    }, SAVE_DELAY_MS);
  }

  private async onGame() {
    const { game } = this.live.store.get();
    const active = isPlaying(game) && !game.demo && !game.result;
    const s = this.store.get();
    if (active !== s.gameActive) {
      this.store.set({ gameActive: active, preview: false, moveMode: false, userHidden: false });
      this.update(false);
    } else if (!active && !s.preview && s.moveMode) {
      this.store.set({ moveMode: false });
      this.update(false);
    }
    await this.push();
  }

  private update(shouldPush = true) {
    const { enabled, opacity } = this.settings.value.overlay;
    const s = this.store.get();
    const visible = enabled && !s.userHidden && (s.gameActive || s.moveMode || s.preview);
    this.store.set({ opacity });
    void widgetWindow.apply(visible, s.moveMode);
    if (shouldPush) void this.push();
  }

  private async push() {
    const seq = ++this.pushSeq;
    const { game, oppOverride, focusOverride, pinnedItemId } = this.live.store.get();
    const playing = isPlaying(game) && !game.demo && !game.result ? game : null;
    const data = this.database.data;
    let payload: WidgetPayload | null = null;
    if (playing && data) {
      const savedFocus = typeof this.builds.savedFocus === 'function' ? this.builds.savedFocus(playing.me.championId) : 'balanced';
      const key = `${widgetKey(playing, oppOverride)}:${focusOverride || ''}:${savedFocus}:${pinnedItemId || ''}`;
      if (key !== this.modelKey || !this.model) {
        try {
          const nextModel = await buildForGame(this.builds, data, playing, oppOverride, focusOverride, pinnedItemId);
          if (seq !== this.pushSeq) return;
          const latest = this.live.store.get().game;
          if (!isPlaying(latest) || latest.demo || latest.result) return;
          this.modelKey = key;
          this.model = nextModel;
          this.buildListeners.forEach((fn) => fn(playing, nextModel));
        } catch {
          if (seq === this.pushSeq) this.modelKey = '';
          return;
        }
      }
      if (seq !== this.pushSeq) return;
      if (this.model) payload = buildWidgetPayload(data, playing, this.model);
    } else {
      this.model = null;
      this.modelKey = '';
    }
    if (seq !== this.pushSeq) return;
    const { language, theme, overlay } = this.settings.value;
    const update: WidgetUpdate = { state: this.store.get(), language, theme, overlay, game: playing, model: this.model, payload };
    await windowMessages.send('overlay', WIDGET_UPDATE, update).catch(() => {});
  }

  toggleVisible() {
    this.store.set({ userHidden: !this.store.get().userHidden });
    this.update();
  }

  toggleMove() {
    const s = this.store.get();
    if (!s.gameActive && !s.preview && !s.moveMode) return;
    const moveMode = !s.moveMode;
    this.store.set({
      moveMode,
      ...(moveMode ? { userHidden: false } : !s.gameActive ? { preview: false } : {}),
    });
    this.update();
  }

  setPreview(on: boolean) {
    this.store.set({ preview: on, moveMode: on });
    this.update();
  }

  setScale(value: number) {
    const scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Number(value) || 1));
    this.settings.set({ overlay: { ...this.settings.value.overlay, scale } });
    void widgetWindow.scale(scale);
    void this.push();
  }

  refresh() {
    this.modelKey = '';
    void this.push();
  }

  async applySettings(): Promise<string[]> {
    const failed = await this.registerShortcuts();
    this.update();
    return failed;
  }

  reload() { void widgetWindow.reload(); }
}
