// Automates queue ready-check acceptance and preferred pick/ban preselection (hover only)
// during champion select when enabled in settings.
import type { I18nService } from '../../shared/i18n/I18nService.ts';
import type { ToastController } from '../../shared/ui/overlays/ToastController.ts';
import type { ClientService } from '../client/index.ts';
import type { DatabaseService } from '../database/index.ts';
import type { SettingsService } from '../settings/index.ts';
import type { ChampSelectService } from './ChampSelectService.ts';

export interface AutoDraftDeps {
  client: ClientService;
  database: DatabaseService;
  settings: SettingsService;
  manual: ChampSelectService;
  i18n: I18nService;
  toast: ToastController;
}

const MAX_RETRIES = 4;
const RETRY_DELAY_MS = 350;

export function setupAutoDraft({ client, database, settings, manual, i18n, toast }: AutoDraftDeps) {
  let acceptedCheck = false;
  let preselectedPickGameId: number | null = null;
  let preselectedBanGameId: number | null = null;
  let banAttempts = 0;
  let pickAttempts = 0;
  let lastGameId: number | null = null;
  let running = false;
  let dirty = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleRetry = () => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { void evaluate(); }, RETRY_DELAY_MS);
  };

  const runOnce = async () => {
    const { lcu, phase, draft } = client.store.get();
    if (!lcu.connected) {
      acceptedCheck = false;
      preselectedPickGameId = null;
      preselectedBanGameId = null;
      lastGameId = null;
      banAttempts = 0;
      pickAttempts = 0;
      clearTimeout(retryTimer);
      return;
    }

    const s = settings.value;

    // 1. Auto-accept Ready Check
    if (phase === 'ReadyCheck') {
      if (s.autoAcceptQueue && !acceptedCheck) {
        acceptedCheck = true;
        try {
          await client.lcu.request('POST', '/lol-matchmaking/v1/ready-check/accept');
          toast.show(i18n.t('draft.autoAccepted'));
        } catch {
          acceptedCheck = false;
        }
      }
      return;
    }
    acceptedCheck = false;

    // 2. Preselect preferred ban and pick during Champion Select
    if (phase !== 'ChampSelect' || !draft) return;

    if (lastGameId !== draft.gameId) {
      lastGameId = draft.gameId;
      banAttempts = 0;
      pickAttempts = 0;
    }

    if (!s.autoPreselectPick && !s.autoPreselectBan) return;

    const data = database.data;
    if (!data) return;

    const me = draft.myTeam.find((m) => m.isMe);
    if (!me) return;
    const myRole = me.role || manual.store.get().myRole;

    const unavailable = new Set<string>([
      ...draft.bans,
      ...draft.myTeam.filter((m) => !m.isMe).flatMap((m) => [m.championId, m.hoverId]).filter((id): id is string => !!id),
      ...draft.theirTeam.map((m) => m.championId).filter((id): id is string => !!id),
    ]);

    // Preselect preferred ban as soon as our ban turn is active.
    if (
      s.autoPreselectBan
      && preselectedBanGameId !== draft.gameId
      && banAttempts < MAX_RETRIES
      && draft.myBanAction
      && draft.myBanAction.isInProgress
      && !draft.myBanAction.championId
    ) {
      const banId = s.preferredBans?.[myRole] || null;
      const banChamp = banId ? data.champ(banId) : null;
      if (banChamp && !unavailable.has(banChamp.id)) {
        banAttempts += 1;
        try {
          await client.lcu.request('PATCH', `/lol-champ-select/v1/session/actions/${draft.myBanAction.id}`, {
            championId: Number(banChamp.key),
            completed: false,
          });
          preselectedBanGameId = draft.gameId;
          toast.show(i18n.t('draft.autoBanPreselected', { champ: banChamp.id }));
        } catch {
          if (banAttempts < MAX_RETRIES) scheduleRetry();
        }
      }
    }

    // Preselect preferred pick during PLANNING or before locking in during BAN_PICK.
    if (
      s.autoPreselectPick
      && preselectedPickGameId !== draft.gameId
      && pickAttempts < MAX_RETRIES
      && draft.myPickAction
      && !me.locked
      && !me.championId
      && !me.hoverId
    ) {
      const pickId = s.preferredPicks?.[myRole] || null;
      const pickChamp = pickId ? data.champ(pickId) : null;
      const pickable = client.pickable;
      const canPick = !pickable.length || (pickChamp && pickable.includes(Number(pickChamp.key)));
      if (pickChamp && canPick && !unavailable.has(pickChamp.id)) {
        pickAttempts += 1;
        try {
          await client.lcu.request('PATCH', `/lol-champ-select/v1/session/actions/${draft.myPickAction.id}`, {
            championId: Number(pickChamp.key),
            completed: false,
          });
          preselectedPickGameId = draft.gameId;
          toast.show(i18n.t('draft.autoPickPreselected', { champ: pickChamp.id }));
        } catch {
          if (pickAttempts < MAX_RETRIES) scheduleRetry();
        }
      }
    }
  };

  const evaluate = async () => {
    if (running) {
      dirty = true;
      return;
    }
    running = true;
    try {
      do {
        dirty = false;
        await runOnce();
      } while (dirty);
    } finally {
      running = false;
    }
  };

  client.store.subscribe(() => { void evaluate(); });
  settings.store.subscribe(() => { void evaluate(); });
  manual.store.subscribe(() => { void evaluate(); });
}