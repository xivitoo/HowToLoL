// Automatic neutral objective timers for the in-game overlay (Dragon/Elder, Baron Nashor,
// Voidgrubs, Rift Herald, and Atakhan), synced with live match events and gameTime.
import { useEffect, useRef, useState } from 'react';
import type { FeedEvent, PlayingGame } from '../../../core/live/types.ts';

export type ObjectiveKind = 'dragon' | 'elder' | 'baron' | 'grubs' | 'herald' | 'atakhan';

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
const GRUBS_INITIAL_SPAWN = 360; // 6:00
const HERALD_INITIAL_SPAWN = 900; // 15:00
const ATAKHAN_INITIAL_SPAWN = 1200; // 20:00
const BARON_INITIAL_SPAWN = 1500; // 25:00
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

function computeObjectives(game: PlayingGame, now: number): ObjectiveTimerItem[] {
  const items: ObjectiveTimerItem[] = [];
  const { ally, enemy } = game.objectives;
  const feed = game.feed || [];

  // 1. Dragon / Elder Dragon pit
  const totalDragons = ally.dragons.length + enemy.dragons.length;
  const soulClaimed = ally.dragons.length >= 4 || enemy.dragons.length >= 4;
  const lastDragon = latestEvent(feed, 'dragons');
  const elderNext = soulClaimed || lastDragon?.dragon === 'Elder';

  let dragonSpawnAt: number | null = null;
  if (lastDragon) {
    dragonSpawnAt = lastDragon.t + (elderNext ? ELDER_RESPAWN : DRAGON_RESPAWN);
  } else if (totalDragons === 0) {
    dragonSpawnAt = DRAGON_INITIAL_SPAWN;
  }

  if (dragonSpawnAt !== null) {
    const remaining = Math.max(0, dragonSpawnAt - now);
    const kind: ObjectiveKind = elderNext ? 'elder' : 'dragon';
    const dotColor = elderNext
      ? DRAGON_COLORS.Elder
      : (lastDragon?.dragon ? DRAGON_COLORS[lastDragon.dragon] : undefined);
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

  // 2. Top-side pit progression: Voidgrubs -> Rift Herald -> Atakhan
  const totalGrubs = ally.grubs + enemy.grubs;
  const totalHeralds = ally.heralds + enemy.heralds;
  const totalAtakhan = ally.atakhan + enemy.atakhan;

  if (totalGrubs === 0 && now < HERALD_INITIAL_SPAWN) {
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
  } else if (totalAtakhan === 0 && now < BARON_INITIAL_SPAWN + 300) {
    const remaining = Math.max(0, ATAKHAN_INITIAL_SPAWN - now);
    items.push({
      id: `atakhan:${ATAKHAN_INITIAL_SPAWN}`,
      kind: 'atakhan',
      labelKey: 'obj.atakhanShort',
      remaining,
      spawnAt: ATAKHAN_INITIAL_SPAWN,
      soon: remaining > 0 && remaining <= WARNING_WINDOW,
    });
  }

  // 3. Baron Nashor
  const totalBarons = ally.barons + enemy.barons;
  const lastBaron = latestEvent(feed, 'barons');
  let baronSpawnAt: number | null = null;
  if (lastBaron) {
    baronSpawnAt = lastBaron.t + BARON_RESPAWN;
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

export function useObjectiveTimers(game: PlayingGame): ObjectiveTimerItem[] {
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
    if (shouldChime) playObjectiveChime();
  });

  return objectives;
}