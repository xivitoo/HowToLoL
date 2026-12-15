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

export function setupAutoDraft({ client, database, settings, manual, i18n, toast }: AutoDraftDeps) {
  let acceptedCheck = false;
  let preselectedPickGameId: number | null = null;
  let preselectedBanGameId: number | null = null;
  let inFlight = false;

  const evaluate = async () => {
    const { lcu, phase, draft } = client.store.get();
    if (!lcu.connected) {
      acceptedCheck = false;
      preselectedPickGameId = null;
      preselectedBanGameId = null;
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
    if (phase !== 'ChampSelect' || !draft || inFlight) return;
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

    inFlight = true;
    try {
      // Preselect preferred ban when it is our ban turn.
      if (
        s.autoPreselectBan
        && preselectedBanGameId !== draft.gameId
        && draft.myBanAction
        && draft.myBanAction.isInProgress
        && !draft.myBanAction.championId
      ) {
        const banId = s.preferredBans?.[myRole] || null;
        const banChamp = banId ? data.champ(banId) : null;
        if (banChamp && !unavailable.has(banChamp.id)) {
          preselectedBanGameId = draft.gameId;
          try {
            await client.lcu.request('PATCH', `/lol-champ-select/v1/session/actions/${draft.myBanAction.id}`, {
              championId: Number(banChamp.key),
              completed: false,
            });
            toast.show(i18n.t('draft.autoBanPreselected', { champ: banChamp.id }));
          } catch {
            // Ignore transient LCU errors.
          }
        }
      }

      // Preselect preferred pick during PLANNING or before locking in during BAN_PICK.
      if (
        s.autoPreselectPick
        && preselectedPickGameId !== draft.gameId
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
          preselectedPickGameId = draft.gameId;
          try {
            await client.lcu.request('PATCH', `/lol-champ-select/v1/session/actions/${draft.myPickAction.id}`, {
              championId: Number(pickChamp.key),
              completed: false,
            });
            toast.show(i18n.t('draft.autoPickPreselected', { champ: pickChamp.id }));
          } catch {
            // Ignore transient LCU errors.
          }
        }
      }
    } finally {
      inFlight = false;
    }
  };

  client.store.subscribe(() => { void evaluate(); });
  settings.store.subscribe(() => { void evaluate(); });
  manual.store.subscribe(() => { void evaluate(); });
}