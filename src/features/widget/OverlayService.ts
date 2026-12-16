// The in-game widget's behaviour, run in the main window: shown only while a match runs (or in
// preview / move mode), hidden with a global hotkey, moved after a press on its move button,
// placed where the player left it. Also notifies listeners when a match build is computed.
import type { PlayingGame } from '../../core/live/types.ts';
import { nativeEvents, registerHotkeys, widgetWindow, windowMessages } from '../../platform/index.ts';
import { Store } from '../../shared/lib/Store.ts';
import type { BuildService } from '../builds/index.ts';
import type { DatabaseService } from '../database/index.ts';
import { buildForGame, isPlaying, type GameBuild, type LiveGameService } from '../liveGame/index.ts';
import type { SettingsService } from '../settings/index.ts';
import { SCALE_MAX, SCALE_MIN, WIDGET_READY, WIDGET_SCALE, WIDGET_UPDATE, type WidgetState, type WidgetUpdate } from './types.ts';
import { widgetKey } from './widgetKey.ts';

const SAVE_DELAY_MS = 400;

export class OverlayService {
  readonly store = new Store<WidgetState>({ gameActive: false, moveMode: false, preview: false, userHidden: false, opacity: 0.92 });
  private model: GameBuild | null = null;
  private modelKey = '';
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
      this.update();
    } else if (!active && !s.preview && s.moveMode) {
      this.store.set({ moveMode: false });
      this.update();
    }
    await this.push();
  }

  private update() {
    const { enabled, opacity } = this.settings.value.overlay;
    const s = this.store.get();
    const visible = enabled && !s.userHidden && (s.gameActive || s.moveMode || s.preview);
    this.store.set({ opacity });
    void widgetWindow.apply(visible, s.moveMode);
    void this.push();
  }

  private async push() {
    const { game, oppOverride } = this.live.store.get();
    const playing = isPlaying(game) && !game.demo && !game.result ? game : null;
    const data = this.database.data;
    if (playing && data) {
      const key = widgetKey(playing, oppOverride);
      if (key !== this.modelKey || !this.model) {
        this.modelKey = key;
        this.model = await buildForGame(this.builds, data, playing, oppOverride);
        this.buildListeners.forEach((fn) => { if (this.model) fn(playing, this.model); });
      }
    } else {
      this.model = null;
      this.modelKey = '';
    }
    const { language, overlay } = this.settings.value;
    const update: WidgetUpdate = { state: this.store.get(), language, overlay, game: playing, model: this.model };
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
    this.store.set({ moveMode, ...(moveMode ? { userHidden: false } : {}) });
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

  async applySettings(): Promise<string[]> {
    const failed = await this.registerShortcuts();
    this.update();
    await widgetWindow.reload();
    return failed;
  }

  reload() { void widgetWindow.reload(); }
}