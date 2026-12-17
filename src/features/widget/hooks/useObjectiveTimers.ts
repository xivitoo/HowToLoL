// Automatic neutral objective timers for the in-game overlay (Dragon/Elder, Baron Nashor,
// Voidgrubs, and Rift Herald), synced with live match events and gameTime.
import { useEffect, useRef, useState } from 'react';
import type { FeedEvent, PlayingGame } from '../../../core/live/types.ts';

export type ObjectiveKind = 'dragon' | 'elder' | 'baron' | 'grubs' | 'herald';

export interface ObjectiveTimerItem {
  id: string;
  kind: ObjectiveKind;
  labelKey: string;
  dotColor?: string;
  /** Remaining seconds until spawn (0 when already alive on the map). */
  remaining: number;
  /** Exact in-game timestamp (in seconds) when the objective spawns. */
  spawnAt: number;
  /** True during the 30-second window right before spawn. */
  soon: boolean;
}

const DRAGON_COLORS: Record<string, string> = {
  Fire: '#e8613a',
  Water: '#4aa3df',
  Earth: '#a5784b',
  Air: '#d7e3ea',
  Hextech: '#3fd0e0',
  Chemtech: '#7fd35b',
  Elder: '#b77ee8',
};

const DRAGON_INITIAL_SPAWN = 300; // 5:00
const DRAGON_RESPAWN = 300; // 5:00
const ELDER_RESPAWN = 360; // 6:00
const GRUBS_INITIAL_SPAWN = 390; // 6:30
const GRUBS_TOTAL_COUNT = 3;
const HERALD_INITIAL_SPAWN = 900; // 15:00
const BARON_INITIAL_SPAWN = 1200; // 20:00
const BARON_RESPAWN = 360; // 6:00
const WARNING_WINDOW = 30;

export function formatObjectiveTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function playObjectiveChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [440, 659.25];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.11;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.05, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.28);
    });
    setTimeout(() => { void ctx.close(); }, 600);
  } catch { /* audio blocked or unavailable */ }
}

function latestEvent(feed: FeedEvent[], type: string): FeedEvent | undefined {
  // feed is ordered latest-first by readEvents.
  return feed.find((e) => e.type === type);
}

export function computeObjectives(game: PlayingGame, now: number): ObjectiveTimerItem[] {
  const items: ObjectiveTimerItem[] = [];
  const { ally, enemy } = game.objectives;
  const feed = game.feed || [];

  // 1. Dragon / Elder Dragon pit
  const totalDragons = ally.dragons.length + enemy.dragons.length;
  const soulClaimed = ally.dragons.length >= 4 || enemy.dragons.length >= 4;
  const allyDragonAt = ally.lastDragonAt ?? -1;
  const enemyDragonAt = enemy.lastDragonAt ?? -1;
  const objDragonAt = Math.max(allyDragonAt, enemyDragonAt);
  const objDragonType = allyDragonAt >= enemyDragonAt ? ally.lastDragonType : enemy.lastDragonType;
  const lastDragon = latestEvent(feed, 'dragons');
  const lastDragonAt = Math.max(objDragonAt, lastDragon?.t ?? -1);
  const lastDragonType = (lastDragon && lastDragon.t >= objDragonAt ? lastDragon.dragon : objDragonType) ?? lastDragon?.dragon ?? null;
  const elderNext = soulClaimed || lastDragonType === 'Elder';

  let dragonSpawnAt: number | null = null;
  if (lastDragonAt >= 0) {
    dragonSpawnAt = lastDragonAt + (elderNext ? ELDER_RESPAWN : DRAGON_RESPAWN);
  } else if (totalDragons === 0) {
    dragonSpawnAt = DRAGON_INITIAL_SPAWN;
  }

  if (dragonSpawnAt !== null) {
    const remaining = Math.max(0, dragonSpawnAt - now);
    const kind: ObjectiveKind = elderNext ? 'elder' : 'dragon';
    const dotColor = elderNext
      ? DRAGON_COLORS.Elder
      : (lastDragonType ? DRAGON_COLORS[lastDragonType] : undefined);
    items.push({
      id: `${kind}:${dragonSpawnAt}`,
      kind,
      labelKey: elderNext ? 'dragon.Elder' : 'obj.dragonsShort',
      dotColor,
      remaining,
      spawnAt: dragonSpawnAt,
      soon: remaining > 0 && remaining <= WARNING_WINDOW,
    });
  }

  // 2. Top-side pit progression: Voidgrubs (6:30) -> Rift Herald (15:00) -> Baron Nashor (20:00)
  const totalGrubs = ally.grubs + enemy.grubs;
  const totalHeralds = ally.heralds + enemy.heralds;

  if (totalGrubs < GRUBS_TOTAL_COUNT && now < HERALD_INITIAL_SPAWN) {
    const remaining = Math.max(0, GRUBS_INITIAL_SPAWN - now);
    items.push({
      id: `grubs:${GRUBS_INITIAL_SPAWN}`,
      kind: 'grubs',
      labelKey: 'obj.grubsShort',
      remaining,
      spawnAt: GRUBS_INITIAL_SPAWN,
      soon: remaining > 0 && remaining <= WARNING_WINDOW,
    });
  } else if (totalHeralds === 0 && now < BARON_INITIAL_SPAWN) {
    const remaining = Math.max(0, HERALD_INITIAL_SPAWN - now);
    items.push({
      id: `herald:${HERALD_INITIAL_SPAWN}`,
      kind: 'herald',
      labelKey: 'obj.heraldsShort',
      remaining,
      spawnAt: HERALD_INITIAL_SPAWN,
      soon: remaining > 0 && remaining <= WARNING_WINDOW,
    });
  }

  // 3. Baron Nashor
  const totalBarons = ally.barons + enemy.barons;
  const objBaronAt = Math.max(ally.lastBaronAt ?? -1, enemy.lastBaronAt ?? -1);
  const lastBaron = latestEvent(feed, 'barons');
  const lastBaronAt = Math.max(objBaronAt, lastBaron?.t ?? -1);
  let baronSpawnAt: number | null = null;
  if (lastBaronAt >= 0) {
    baronSpawnAt = lastBaronAt + BARON_RESPAWN;
  } else if (totalBarons === 0 && now >= BARON_INITIAL_SPAWN - 360) {
    baronSpawnAt = BARON_INITIAL_SPAWN;
  }

  if (baronSpawnAt !== null) {
    const remaining = Math.max(0, baronSpawnAt - now);
    items.push({
      id: `baron:${baronSpawnAt}`,
      kind: 'baron',
      labelKey: 'obj.baronsShort',
      remaining,
      spawnAt: baronSpawnAt,
      soon: remaining > 0 && remaining <= WARNING_WINDOW,
    });
  }

  return items;
}

export function useObjectiveTimers(game: PlayingGame, soundEnabled = true): ObjectiveTimerItem[] {
  const anchorRef = useRef({ gameTime: game.gameTime, wallMs: performance.now() });
  const prevGameTimeRef = useRef(game.gameTime);
  const alertedRef = useRef(new Set<string>());
  const [, setTick] = useState(0);

  useEffect(() => {
    if (game.gameTime < prevGameTimeRef.current - 5) {
      alertedRef.current.clear();
    }
    prevGameTimeRef.current = game.gameTime;
    anchorRef.current = { gameTime: game.gameTime, wallMs: performance.now() };
  }, [game.gameTime]);

  useEffect(() => {
    const id = setInterval(() => {
      setTick((n) => n + 1);
    }, 250);
    return () => clearInterval(id);
  }, []);

  const now = anchorRef.current.gameTime + (performance.now() - anchorRef.current.wallMs) / 1000;
  const objectives = computeObjectives(game, now);

  useEffect(() => {
    let shouldChime = false;
    for (const obj of objectives) {
      if (obj.soon && !alertedRef.current.has(obj.id)) {
        alertedRef.current.add(obj.id);
        shouldChime = true;
      }
    }
    if (shouldChime && soundEnabled) playObjectiveChime();
  });

  return objectives;
}
