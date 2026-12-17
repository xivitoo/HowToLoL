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
const INTENT_RETRY_DELAY_MS = 500;

export function setupAutoDraft({ client, database, settings, manual, i18n, toast }: AutoDraftDeps) {
  let acceptedCheck = false;
  let banLatchedGameId: number | null = null;
  let banAttemptedGameId: number | null = null;
  let banToastGameId: number | null = null;
  let banErrToastGameId: number | null = null;
  let banAttempts = 0;
  let lastBanAttemptAt = 0;

  let intentPickLatchedGameId: number | null = null;
  let intentAttemptedGameId: number | null = null;
  let intentErrToastGameId: number | null = null;
  let intentAttempts = 0;
  let lastIntentAttemptAt = 0;
  let lastIntentError: string | null = null;

  let activePickLatchedGameId: number | null = null;
  let activePickAttemptedGameId: number | null = null;
  let activePickAttempts = 0;
  let lastActivePickAttemptAt = 0;

  let pickToastGameId: number | null = null;
  let lastGameId: number | null = null;
  let lastBanLogKey = '';
  let lastPickLogKey = '';
  let running = false;
  let dirty = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const logBanOnce = (key: string, msg: string, extra?: unknown) => {
    if (key === lastBanLogKey) return;
    lastBanLogKey = key;
    console.info(`[autoDraft] ${msg}`, extra ?? '');
  };

  const logPickOnce = (key: string, msg: string, extra?: unknown) => {
    if (key === lastPickLogKey) return;
    lastPickLogKey = key;
    console.info(`[autoDraft] ${msg}`, extra ?? '');
  };

  const showBanErrorOnce = (gameId: number, msg: string) => {
    if (banErrToastGameId === gameId) return;
    banErrToastGameId = gameId;
    toast.show(`Pre-ban: ${msg}`, { error: true, ms: 6000 });
  };

  const showIntentErrorOnce = (gameId: number, msg: string) => {
    if (intentErrToastGameId === gameId) return;
    intentErrToastGameId = gameId;
    toast.show(`Pre-pick (planificación): ${msg}`, { error: true, ms: 6000 });
  };

  const scheduleRetry = (delay = RETRY_DELAY_MS) => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      void client.refreshChampSelect().finally(() => { void evaluate(); });
    }, Math.max(100, delay));
  };

  const resetAll = () => {
    acceptedCheck = false;
    banLatchedGameId = null;
    banAttemptedGameId = null;
    banToastGameId = null;
    banErrToastGameId = null;
    banAttempts = 0;
    lastBanAttemptAt = 0;

    intentPickLatchedGameId = null;
    intentAttemptedGameId = null;
    intentErrToastGameId = null;
    intentAttempts = 0;
    lastIntentAttemptAt = 0;
    lastIntentError = null;

    activePickLatchedGameId = null;
    activePickAttemptedGameId = null;
    activePickAttempts = 0;
    lastActivePickAttemptAt = 0;

    pickToastGameId = null;
    lastGameId = null;
    lastBanLogKey = '';
    lastPickLogKey = '';
    clearTimeout(retryTimer);
  };

  const runOnce = async () => {
    const { lcu, phase, draft } = client.store.get();
    if (!lcu.connected) {
      resetAll();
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
      banAttempts = 0;
      lastBanAttemptAt = 0;

      intentPickLatchedGameId = null;
      intentAttemptedGameId = null;
      intentErrToastGameId = null;
      intentAttempts = 0;
      lastIntentAttemptAt = 0;
      lastIntentError = null;

      activePickLatchedGameId = null;
      activePickAttemptedGameId = null;
      activePickAttempts = 0;
      lastActivePickAttemptAt = 0;

      pickToastGameId = null;
      lastBanLogKey = '';
      lastPickLogKey = '';
    }

    if (!s.autoPreselectPick && !s.autoPreselectBan) {
      clearTimeout(retryTimer);
      return;
    }

    const data = database.data;
    if (!data) return;

    const me = draft.myTeam.find((m) => m.isMe);
    if (!me) {
      logBanOnce(`${draft.gameId}:no-me`, 'No local player found in draft.myTeam');
      return;
    }
    const myRole = me.role || manual.store.get().myRole;
    const banId = myRole ? s.preferredBans?.[myRole] || null : null;
    const pickId = myRole ? s.preferredPicks?.[myRole] || null : null;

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

    let nextRetryDelay: number | null = null;
    const requestRetry = (delay: number) => {
      const safe = Math.max(100, delay);
      nextRetryDelay = nextRetryDelay === null ? safe : Math.min(nextRetryDelay, safe);
    };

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
          requestRetry(RETRY_DELAY_MS - elapsed);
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
              requestRetry(RETRY_DELAY_MS);
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn(`[autoDraft] PATCH failed (attempt ${banAttempts}/${MAX_RETRIES}): ${msg}`);
            showBanErrorOnce(draft.gameId, msg);
            if (banAttempts < MAX_RETRIES) requestRetry(RETRY_DELAY_MS);
          }
        }
      } else if (banAttempts >= MAX_RETRIES && !draft.myBanAction.championId) {
        logBanOnce(`${draft.gameId}:exhausted`, 'Reached max retries without LCU applying ban hover');
        showBanErrorOnce(draft.gameId, 'el cliente no aplicó el hover tras reintentar');
      }
    }

    // Confirm pick intent during PLANNING (sets championPickIntent on the team member).
    const confirmedIntent = me.hoverId || (draft.myPickAction && !draft.myPickAction.isInProgress ? draft.myPickAction.championId : null);
    if (confirmedIntent && intentPickLatchedGameId !== draft.gameId) {
      intentPickLatchedGameId = draft.gameId;
      lastIntentError = null;
      logPickOnce(`${draft.gameId}:intent-latched:${confirmedIntent}`, 'Pick intent confirmed in session', { hoverId: me.hoverId, action: draft.myPickAction });
      if (
        s.autoPreselectPick
        && intentAttemptedGameId === draft.gameId
        && pickToastGameId !== draft.gameId
        && confirmedIntent === pickId
      ) {
        pickToastGameId = draft.gameId;
        const confirmedChamp = data.champ(confirmedIntent);
        toast.show(i18n.t('draft.autoPickPreselected', { champ: confirmedChamp ? confirmedChamp.name : confirmedIntent }));
      }
    }

    // Confirm active pick hover once our pick turn is active.
    if (draft.myPickAction?.isInProgress && draft.myPickAction.championId && activePickLatchedGameId !== draft.gameId) {
      activePickLatchedGameId = draft.gameId;
      logPickOnce(`${draft.gameId}:pick-latched:${draft.myPickAction.championId}`, 'Active pick hover confirmed in session', draft.myPickAction);
      if (
        s.autoPreselectPick
        && activePickAttemptedGameId === draft.gameId
        && pickToastGameId !== draft.gameId
        && draft.myPickAction.championId === pickId
      ) {
        pickToastGameId = draft.gameId;
        const confirmedChamp = data.champ(draft.myPickAction.championId);
        toast.show(i18n.t('draft.autoPickPreselected', { champ: confirmedChamp ? confirmedChamp.name : draft.myPickAction.championId }));
      }
    }

    // Preselect preferred pick:
    // - During PLANNING (the ~7s pre-ban declare window), hover via actions/{myPickAction.id} with { championId }.
    // - During our active pick turn (myPickAction.isInProgress), hover via actions/{myPickAction.id} with { championId, completed: false }.
    if (s.autoPreselectPick && !me.locked && !me.championId) {
      const pickChamp = pickId ? data.champ(pickId) : null;
      const pickable = client.pickable;
      const canPick = !pickable.length || (pickChamp && pickable.includes(Number(pickChamp.key)));
      const inPlanning = draft.phase === 'PLANNING' || (!draft.phase && !draft.myBanAction?.isInProgress);

      if (draft.phase && draft.phase !== 'PLANNING' && intentPickLatchedGameId !== draft.gameId && lastIntentError) {
        showIntentErrorOnce(draft.gameId, lastIntentError);
      }

      if (!draft.myPickAction) {
        logPickOnce(`${draft.gameId}:no-pick-action`, `No myPickAction (phase=${draft.phase}, role=${myRole})`);
      } else if (pickChamp && canPick && !unpickable.has(pickChamp.id)) {
        if (draft.myPickAction.isInProgress) {
          if (activePickLatchedGameId !== draft.gameId && activePickAttempts < MAX_RETRIES && !draft.myPickAction.championId) {
            const elapsed = Date.now() - lastActivePickAttemptAt;
            if (lastActivePickAttemptAt > 0 && elapsed < RETRY_DELAY_MS) {
              requestRetry(RETRY_DELAY_MS - elapsed);
            } else {
              activePickAttempts += 1;
              lastActivePickAttemptAt = Date.now();
              activePickAttemptedGameId = draft.gameId;
              const path = `/lol-champ-select/v1/session/actions/${draft.myPickAction.id}`;
              const body = { championId: Number(pickChamp.key), completed: false };
              console.info(`[autoDraft] PATCH pick ${path} (attempt ${activePickAttempts}/${MAX_RETRIES})`, body);
              try {
                await client.lcu.request('PATCH', path, body);
                if (!client.store.get().draft?.myPickAction?.championId && activePickAttempts < MAX_RETRIES) {
                  requestRetry(RETRY_DELAY_MS);
                }
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                console.warn(`[autoDraft] PATCH pick failed (attempt ${activePickAttempts}/${MAX_RETRIES}): ${msg}`);
                if (activePickAttempts < MAX_RETRIES) requestRetry(RETRY_DELAY_MS);
              }
            }
          }
        } else if (inPlanning && intentPickLatchedGameId !== draft.gameId && !confirmedIntent) {
          if (intentAttempts < MAX_RETRIES) {
            const elapsed = Date.now() - lastIntentAttemptAt;
            if (lastIntentAttemptAt > 0 && elapsed < INTENT_RETRY_DELAY_MS) {
              requestRetry(INTENT_RETRY_DELAY_MS - elapsed);
            } else {
              intentAttempts += 1;
              lastIntentAttemptAt = Date.now();
              intentAttemptedGameId = draft.gameId;
              const path = `/lol-champ-select/v1/session/actions/${draft.myPickAction.id}`;
              const body = { championId: Number(pickChamp.key) };
              console.info(`[autoDraft] PATCH pick-intent ${path} (attempt ${intentAttempts}/${MAX_RETRIES})`, body);
              try {
                const res = await client.lcu.request('PATCH', path, body);
                console.info('[autoDraft] PATCH pick-intent ok', res);
                const latest = client.store.get().draft;
                const latestMe = latest?.myTeam.find((m) => m.isMe);
                if (!latestMe?.hoverId && !latest?.myPickAction?.championId && intentAttempts < MAX_RETRIES) {
                  requestRetry(INTENT_RETRY_DELAY_MS);
                }
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                lastIntentError = msg;
                console.warn(`[autoDraft] PATCH pick-intent failed (attempt ${intentAttempts}/${MAX_RETRIES}): ${msg}`);
                if (intentAttempts < MAX_RETRIES) requestRetry(INTENT_RETRY_DELAY_MS);
              }
            }
          } else {
            logPickOnce(`${draft.gameId}:intent-exhausted`, 'Reached max retries without LCU applying pick intent');
            showIntentErrorOnce(draft.gameId, lastIntentError || 'el cliente no aplicó la intención tras reintentar');
          }
        }
      }
    }

    if (nextRetryDelay !== null) {
      scheduleRetry(nextRetryDelay);
    } else {
      clearTimeout(retryTimer);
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
