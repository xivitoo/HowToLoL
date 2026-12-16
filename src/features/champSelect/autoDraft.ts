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

const MAX_RETRIES = 15;
const RETRY_DELAY_MS = 600;

export function setupAutoDraft({ client, database, settings, manual, i18n, toast }: AutoDraftDeps) {
  let acceptedCheck = false;
  let intentPickGameId: number | null = null;
  let activePickGameId: number | null = null;
  let banLatchedGameId: number | null = null;
  let banToastGameId: number | null = null;
  let banAttempts = 0;
  let intentAttempts = 0;
  let activePickAttempts = 0;
  let lastGameId: number | null = null;
  let running = false;
  let dirty = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleRetry = () => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      void client.refreshChampSelect();
      void evaluate();
    }, RETRY_DELAY_MS);
  };

  const runOnce = async () => {
    const { lcu, phase, draft } = client.store.get();
    if (!lcu.connected) {
      acceptedCheck = false;
      intentPickGameId = null;
      activePickGameId = null;
      banLatchedGameId = null;
      banToastGameId = null;
      lastGameId = null;
      banAttempts = 0;
      intentAttempts = 0;
      activePickAttempts = 0;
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
      banLatchedGameId = null;
      banToastGameId = null;
      banAttempts = 0;
      intentAttempts = 0;
      activePickAttempts = 0;
    }

    if (!s.autoPreselectPick && !s.autoPreselectBan) return;

    const data = database.data;
    if (!data) return;

    const me = draft.myTeam.find((m) => m.isMe);
    if (!me) return;
    const myRole = me.role || manual.store.get().myRole;

    const lockedChamps = [
      ...draft.bans,
      ...draft.myTeam.filter((m) => !m.isMe).map((m) => m.championId).filter((id): id is string => !!id),
      ...draft.theirTeam.map((m) => m.championId).filter((id): id is string => !!id),
    ];
    const unbannable = new Set<string>(lockedChamps);
    const unpickable = new Set<string>([
      ...lockedChamps,
      ...draft.myTeam.filter((m) => !m.isMe).map((m) => m.hoverId).filter((id): id is string => !!id),
    ]);

    // Latch once the LCU confirms a hovered ban so we never override a manual player selection.
    if (draft.myBanAction?.championId) {
      banLatchedGameId = draft.gameId;
    }

    // Preselect preferred ban as soon as our ban turn becomes active (after PLANNING in Normal/Flex/SoloQ, or on our ban turn in Clash).
    if (
      s.autoPreselectBan
      && banLatchedGameId !== draft.gameId
      && banAttempts < MAX_RETRIES
      && draft.myBanAction
      && draft.myBanAction.isInProgress
      && !draft.myBanAction.championId
    ) {
      const banId = myRole ? s.preferredBans?.[myRole] || null : null;
      const banChamp = banId ? data.champ(banId) : null;
      if (banChamp && !unbannable.has(banChamp.id)) {
        banAttempts += 1;
        try {
          await client.lcu.request('PATCH', `/lol-champ-select/v1/session/actions/${draft.myBanAction.id}`, {
            championId: Number(banChamp.key),
            completed: false,
          });
          if (banToastGameId !== draft.gameId) {
            banToastGameId = draft.gameId;
            toast.show(i18n.t('draft.autoBanPreselected', { champ: banChamp.name }));
          }
          // Verify on the next session tick that LCU did not drop the hover during phase transition.
          if (banAttempts < MAX_RETRIES) scheduleRetry();
        } catch {
          if (banAttempts < MAX_RETRIES) scheduleRetry();
        }
      }
    }

    // Preselect preferred pick:
    // - During PLANNING / before our pick turn, declare pick intent via my-selection (survives the initial 5s intro lock).
    // - During our active pick turn (myPickAction.isInProgress), hover via actions/{id}.
    if (s.autoPreselectPick && !me.locked && !me.championId) {
      const pickId = myRole ? s.preferredPicks?.[myRole] || null : null;
      const pickChamp = pickId ? data.champ(pickId) : null;
      const pickable = client.pickable;
      const canPick = !pickable.length || (pickChamp && pickable.includes(Number(pickChamp.key)));

      if (pickChamp && canPick && !unpickable.has(pickChamp.id)) {
        if (draft.myPickAction && draft.myPickAction.isInProgress) {
          if (activePickGameId !== draft.gameId && activePickAttempts < MAX_RETRIES && !draft.myPickAction.championId) {
            activePickAttempts += 1;
            try {
              await client.lcu.request('PATCH', `/lol-champ-select/v1/session/actions/${draft.myPickAction.id}`, {
                championId: Number(pickChamp.key),
                completed: false,
              });
              activePickGameId = draft.gameId;
              if (intentPickGameId !== draft.gameId) {
                intentPickGameId = draft.gameId;
                toast.show(i18n.t('draft.autoPickPreselected', { champ: pickChamp.name }));
              }
            } catch {
              if (activePickAttempts < MAX_RETRIES) scheduleRetry();
            }
          }
        } else if (intentPickGameId !== draft.gameId && intentAttempts < MAX_RETRIES && !me.hoverId) {
          intentAttempts += 1;
          try {
            await client.lcu.request('PATCH', '/lol-champ-select/v1/session/my-selection', {
              championId: Number(pickChamp.key),
            });
            intentPickGameId = draft.gameId;
            toast.show(i18n.t('draft.autoPickPreselected', { champ: pickChamp.name }));
          } catch {
            if (intentAttempts < MAX_RETRIES) scheduleRetry();
          }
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