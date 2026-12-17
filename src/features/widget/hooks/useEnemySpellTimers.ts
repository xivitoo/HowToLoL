// Live enemy summoner spell cooldown tracker for the in-game overlay.
// Automatically accounts for Ionian Boots of Lucidity (+10 summoner haste) and Unleashed Teleport,
// with a one-click toggle per enemy for Cosmic Insight (+18 summoner haste).
import { useEffect, useRef, useState } from 'react';
import type { LivePlayer, PlayingGame } from '../../../core/live/types.ts';
import { playerKey } from '../../liveGame/gameModel.ts';

const LUCIDITY_BOOTS_IDS = new Set([3158, 3171]);
export const COSMIC_INSIGHT_ID = 8347;

const enemyKey = (enemy: LivePlayer): string => playerKey(enemy) || 'unknown';

export function hasLucidityBoots(items: number[]): boolean {
  return items.some((id) => LUCIDITY_BOOTS_IDS.has(id));
}

export function baseSpellCooldown(spellId: number, rawCooldown: string, gameTime: number): number {
  // Teleport upgrades to Unleashed Teleport at 10:00 (600s) with 240s base cooldown.
  if (spellId === 12 && gameTime >= 600) return 240;
  const parsed = Number.parseFloat(rawCooldown);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 300;
}

export function effectiveSpellCooldown(baseCd: number, lucidity: boolean, cosmic: boolean): number {
  const haste = (lucidity ? 10 : 0) + (cosmic ? 18 : 0);
  return Math.round(baseCd / (1 + haste / 100));
}

export function formatCooldown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${secs}s`;
}

export function useEnemySpellTimers(game: PlayingGame) {
  const [expiresAt, setExpiresAt] = useState<Record<string, number>>({});
  const [cosmicByEnemy, setCosmicByEnemy] = useState<Record<string, boolean>>({});
  const anchorRef = useRef({ gameTime: game.gameTime, wallMs: performance.now() });
  const prevGameTimeRef = useRef(game.gameTime);
  const [, setTick] = useState(0);

  // Sync gameTime anchor and reset timers if a new match starts.
  useEffect(() => {
    if (game.gameTime < prevGameTimeRef.current - 5) {
      setExpiresAt({});
      setCosmicByEnemy({});
    }
    prevGameTimeRef.current = game.gameTime;
    anchorRef.current = { gameTime: game.gameTime, wallMs: performance.now() };
  }, [game.gameTime]);

  const currentGameTime = () =>
    anchorRef.current.gameTime + (performance.now() - anchorRef.current.wallMs) / 1000;

  const hasActiveTimers = Object.values(expiresAt).some((end) => end > currentGameTime());

  useEffect(() => {
    if (!hasActiveTimers) return;
    const id = setInterval(() => {
      const now = currentGameTime();
      setExpiresAt((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [k, end] of Object.entries(prev)) {
          if (end > now) next[k] = end;
          else changed = true;
        }
        return changed ? next : prev;
      });
      setTick((n) => n + 1);
    }, 500);
    return () => clearInterval(id);
  }, [hasActiveTimers]);

  const now = currentGameTime();

  const remainingFor = (enemy: LivePlayer, slot: number): number => {
    const key = `${enemyKey(enemy)}:${slot}`;
    const end = expiresAt[key];
    return end && end > now ? end - now : 0;
  };

  const toggleSpell = (enemy: LivePlayer, slot: number, cooldownSeconds: number) => {
    const key = `${enemyKey(enemy)}:${slot}`;
    const liveNow = currentGameTime();
    setExpiresAt((prev) => {
      const current = prev[key];
      if (current && current > liveNow) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: liveNow + cooldownSeconds };
    });
  };

  const hasCosmic = (enemy: LivePlayer): boolean => !!cosmicByEnemy[enemyKey(enemy)];

  const toggleCosmic = (enemy: LivePlayer) => {
    const key = enemyKey(enemy);
    setCosmicByEnemy((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return { remainingFor, toggleSpell, hasCosmic, toggleCosmic };
}
