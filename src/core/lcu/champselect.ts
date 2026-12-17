// Converts the raw /lol-champ-select/v1/session payload into a compact draft state
// (teams, positions, bans, current action) keyed by Data Dragon champion ids.
import type { Db, Role } from '../data/types.ts';
import type { RawJson } from '../shared/json.ts';
import type { Draft, DraftMember } from './types.ts';

const POSITION: Record<string, Role> = {
  top: 'TOP',
  jungle: 'JUNGLE',
  middle: 'MIDDLE',
  mid: 'MIDDLE',
  bottom: 'BOTTOM',
  adc: 'BOTTOM',
  utility: 'SUPPORT',
  support: 'SUPPORT',
};

const roleOf = (raw: unknown): Role | null => (typeof raw === 'string' ? POSITION[raw.toLowerCase()] || null : null);

// The draft without the inferred roles and rune page (LcuWatcher adds those).
export type SessionDraft = Omit<Draft, 'enemyRoles' | 'allyRoles' | 'myRunes'>;

export function normalizeSession(session: RawJson, db: Db): SessionDraft | null {
  if (!session || !session.myTeam) return null;
  const idOf = (key: number) => (key && db.byKey[key] ? db.byKey[key].id : null);
  const actions: RawJson[] = (session.actions || []).flat();

  const member = (m: RawJson, ally: boolean): DraftMember => ({
    cellId: m.cellId,
    championId: idOf(m.championId),
    hoverId: ally ? idOf(m.championPickIntent) : null,
    role: roleOf(m.assignedPosition),
    isMe: ally && m.cellId === session.localPlayerCellId,
    spells: ally && m.cellId === session.localPlayerCellId ? [m.spell1Id, m.spell2Id] : null,
    locked: actions.some((a) => a.actorCellId === m.cellId && a.type === 'pick' && a.completed),
    puuid: ally && typeof m.puuid === 'string' && m.puuid ? m.puuid : null,
    ranks: null,
  });

  const bans = actions.filter((a) => a.type === 'ban' && a.completed && a.championId).map((a) => idOf(a.championId))
    .filter((id): id is string => !!id);
  for (const id of [...((session.bans || {}).myTeamBans || []), ...((session.bans || {}).theirTeamBans || [])]) {
    const champ = idOf(id);
    if (champ && !bans.includes(champ)) bans.push(champ);
  }
  const myPending = actions.filter((a) => a.actorCellId === session.localPlayerCellId && !a.completed);
  const current = myPending.find((a) => a.isInProgress);
  const pickAct = myPending.find((a) => a.type === 'pick' && a.isInProgress) || myPending.find((a) => a.type === 'pick');
  const banAct = myPending.find((a) => a.type === 'ban' && a.isInProgress) || myPending.find((a) => a.type === 'ban');

  return {
    gameId: session.gameId,
    phase: session.timer ? session.timer.phase : null,
    myTeam: session.myTeam.map((m: RawJson) => member(m, true)),
    theirTeam: (session.theirTeam || []).map((m: RawJson) => member(m, false)),
    bans,
    myAction: current ? { id: current.id, type: current.type } : null,
    myPickAction: pickAct ? { id: pickAct.id, isInProgress: !!pickAct.isInProgress, championId: idOf(pickAct.championId) } : null,
    myBanAction: banAct ? { id: banAct.id, isInProgress: !!banAct.isInProgress, championId: idOf(banAct.championId) } : null,
  };
}
