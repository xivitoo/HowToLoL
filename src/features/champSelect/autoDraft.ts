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

const MAX_RETRIES = 20;
const RETRY_DELAY_MS = 700;

export function setupAutoDraft({ client, database, settings, manual, i18n, toast }: AutoDraftDeps) {
  let acceptedCheck = false;
  let intentPickGameId: number | null = null;
  let activePickGameId: number | null = null;
  let banLatchedGameId: number | null = null;
  let banAttemptedGameId: number | null = null;
  let banToastGameId: number | null = null;
  let banErrToastGameId: number | null = null;
  let banAttempts = 0;
  let lastBanAttemptAt = 0;
  let intentAttempts = 0;
  let activePickAttempts = 0;
  let lastGameId: number | null = null;
  let lastBanLogKey = '';
  let running = false;
  let dirty = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const logBanOnce = (key: string, msg: string, extra?: unknown) => {
    if (key === lastBanLogKey) return;
    lastBanLogKey = key;
    console.info(`[autoDraft] ${msg}`, extra ?? '');
  };

  const showBanErrorOnce = (gameId: number, msg: string) => {
    if (banErrToastGameId === gameId) return;
    banErrToastGameId = gameId;
    toast.show(`Pre-ban: ${msg}`, { error: true, ms: 6000 });
  };

  const scheduleRetry = (delay = RETRY_DELAY_MS) => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      void client.refreshChampSelect().finally(() => { void evaluate(); });
    }, Math.max(100, delay));
  };

  const runOnce = async () => {
    const { lcu, phase, draft } = client.store.get();
    if (!lcu.connected) {
      acceptedCheck = false;
      intentPickGameId = null;
      activePickGameId = null;
      banLatchedGameId = null;
      banAttemptedGameId = null;
      banToastGameId = null;
      banErrToastGameId = null;
      lastGameId = null;
      lastBanLogKey = '';
      banAttempts = 0;
      lastBanAttemptAt = 0;
      intentAttempts = 0;
      activePickAttempts = 0;
      clearTimeout(retryTimer);
      return;
    }

    const s = settings.value;

    // 1. Auto-accept Ready Check
    if (phase === 'ReadyCheck') {
      clearTimeout(retryTimer);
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
    if (phase !== 'ChampSelect' || !draft) {
      clearTimeout(retryTimer);
      return;
    }

    if (lastGameId !== draft.gameId) {
      lastGameId = draft.gameId;
      banLatchedGameId = null;
      banAttemptedGameId = null;
      banToastGameId = null;
      banErrToastGameId = null;
      lastBanLogKey = '';
      banAttempts = 0;
      lastBanAttemptAt = 0;
      intentAttempts = 0;
      activePickAttempts = 0;
    }

    if (!s.autoPreselectPick && !s.autoPreselectBan) return;

    const data = database.data;
    if (!data) return;

    const me = draft.myTeam.find((m) => m.isMe);
    if (!me) {
      logBanOnce(`${draft.gameId}:no-me`, 'No local player found in draft.myTeam');
      return;
    }
    const myRole = me.role || manual.store.get().myRole;
    const banId = myRole ? s.preferredBans?.[myRole] || null : null;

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
      if (banLatchedGameId !== draft.gameId) {
        banLatchedGameId = draft.gameId;
        logBanOnce(`${draft.gameId}:latched:${draft.myBanAction.championId}`, 'Ban confirmed in session', draft.myBanAction);
        if (
          s.autoPreselectBan
          && banAttemptedGameId === draft.gameId
          && banToastGameId !== draft.gameId
          && draft.myBanAction.championId === banId
        ) {
          banToastGameId = draft.gameId;
          const confirmedChamp = data.champ(draft.myBanAction.championId);
          toast.show(i18n.t('draft.autoBanPreselected', { champ: confirmedChamp ? confirmedChamp.name : draft.myBanAction.championId }));
        }
      }
    }

    // Preselect preferred ban as soon as our ban turn becomes active (after PLANNING in Normal/Flex/SoloQ, or on our ban turn in Clash).
    if (s.autoPreselectBan && banLatchedGameId !== draft.gameId) {
      const banChamp = banId ? data.champ(banId) : null;

      if (!draft.myBanAction) {
        logBanOnce(`${draft.gameId}:no-ban-action`, `No myBanAction (phase=${draft.phase}, role=${myRole})`);
      } else if (!draft.myBanAction.isInProgress) {
        logBanOnce(`${draft.gameId}:waiting:${draft.phase}`, `Waiting for ban turn (phase=${draft.phase}, actionId=${draft.myBanAction.id})`);
      } else if (!banId) {
        logBanOnce(`${draft.gameId}:no-pref:${myRole}`, `No preferred ban configured for role ${myRole}`, s.preferredBans);
        showBanErrorOnce(draft.gameId, `sin campeón configurado para ${myRole}`);
      } else if (!banChamp) {
        logBanOnce(`${draft.gameId}:bad-champ:${banId}`, `Champion not found in db: ${banId}`);
        showBanErrorOnce(draft.gameId, `campeón desconocido (${banId})`);
      } else if (unbannable.has(banChamp.id)) {
        logBanOnce(`${draft.gameId}:unbannable:${banChamp.id}`, `${banChamp.id} already banned/locked`);
        showBanErrorOnce(draft.gameId, `${banChamp.name} ya bloqueado o fijado`);
      } else if (banAttempts < MAX_RETRIES && !draft.myBanAction.championId) {
        const elapsed = Date.now() - lastBanAttemptAt;
        if (lastBanAttemptAt > 0 && elapsed < RETRY_DELAY_MS) {
          scheduleRetry(RETRY_DELAY_MS - elapsed);
        } else {
          banAttempts += 1;
          lastBanAttemptAt = Date.now();
          banAttemptedGameId = draft.gameId;
          const path = `/lol-champ-select/v1/session/actions/${draft.myBanAction.id}`;
          const body = { championId: Number(banChamp.key), completed: false };
          console.info(`[autoDraft] PATCH ${path} (attempt ${banAttempts}/${MAX_RETRIES})`, body);
          try {
            const res = await client.lcu.request('PATCH', path, body);
            console.info('[autoDraft] PATCH ok', res);
            if (!client.store.get().draft?.myBanAction?.championId && banAttempts < MAX_RETRIES) {
              scheduleRetry(RETRY_DELAY_MS);
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn(`[autoDraft] PATCH failed (attempt ${banAttempts}/${MAX_RETRIES}): ${msg}`);
            showBanErrorOnce(draft.gameId, msg);
            if (banAttempts < MAX_RETRIES) scheduleRetry(RETRY_DELAY_MS);
          }
        }
      } else if (banAttempts >= MAX_RETRIES && !draft.myBanAction.championId) {
        logBanOnce(`${draft.gameId}:exhausted`, 'Reached max retries without LCU applying ban hover');
        showBanErrorOnce(draft.gameId, 'el cliente no aplicó el hover tras reintentar');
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