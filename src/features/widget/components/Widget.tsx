// The in-game widget: horizontal HUD bar with next item, build progress, next skill,
// objective timers, and lane opponent info refreshed from the live match.
import { useEffect, useRef } from 'react';
import { widgetWindow } from '../../../platform/index.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import type { PurchaseTier, WidgetUpdate } from '../types.ts';
import { WidgetNext } from './WidgetNext.tsx';
import { WidgetBuildRow, WidgetMatchRow } from './WidgetDetails.tsx';
import { WidgetSize } from './WidgetSize.tsx';

function playBuyChime(tier: PurchaseTier) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = tier === 'full' ? [587.33, 880, 1174.66] : [587.33, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.09;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
    setTimeout(() => { void ctx.close(); }, 600);
  } catch { /* audio blocked or unavailable */ }
}

export function Widget({ update }: { update: WidgetUpdate }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const moveButton = useRef<HTMLSpanElement>(null);
  const lastAlertKey = useRef('');
  const lastLayoutSig = useRef('');
  const { state, game, payload } = update;
  const soundEnabled = update.overlay.sounds !== false;
  const ready = !!(game && payload);
  const alert = payload ? payload.alert : { key: '', tier: 'none' as PurchaseTier };

  useEffect(() => {
    const el = ref.current;
    if (el && alert.key && alert.key !== lastAlertKey.current) {
      el.classList.remove('pulse');
      void el.offsetWidth;
      el.classList.add('pulse');
      if (soundEnabled) playBuyChime(alert.tier);
    }
    lastAlertKey.current = alert.key;
  }, [alert.key, alert.tier, soundEnabled]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!ref.current) return;
      const height = ref.current.offsetHeight + 12;
      const controlsTop = controls.current ? controls.current.getBoundingClientRect().top : height;
      const b = moveButton.current?.getBoundingClientRect();
      const button: [number, number, number, number] = b ? [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] : [0, 0, 0, 0];
      const sig = `${height}:${Math.round(controlsTop)}:${button.join(',')}`;
      if (sig === lastLayoutSig.current) return;
      lastLayoutSig.current = sig;
      void widgetWindow.resize(height, controlsTop, button);
    });
    return () => cancelAnimationFrame(id);
  });

  const move = <span ref={moveButton} className={`w-move ${state.moveMode ? 'on' : ''}`} title={t('overlay.moveButton')}>✥</span>;
  const readyClass = alert.tier === 'full' ? 'ready-full' : alert.tier === 'part' ? 'ready-part' : '';
  return (
    <div id="widget" ref={ref} className={`widget ${readyClass} ${state.moveMode ? 'move' : ''}`} style={{ opacity: state.opacity || 0.92 }}>
      {ready ? (
        <>
          <div className="w-top">
            <WidgetNext payload={payload} />
            <WidgetBuildRow payload={payload} />
            <div className="w-right">
              <span className="gold-text w-gold">{t('common.gold', { n: payload.gold })}</span>
              {move}
            </div>
          </div>
          <WidgetMatchRow game={game} payload={payload} soundEnabled={soundEnabled} />
        </>
      ) : (
        <div className="w-top">
          <span className="w-brand">{t('app.name')}</span>
          <span className="w-muted">{t('overlay.preview')}</span>
          <div className="spacer" />
          {move}
        </div>
      )}
      {state.moveMode ? (
        <div ref={controls} className="w-controls">
          <div className="w-hint">{t('overlay.moveHint')}</div>
          <WidgetSize scale={update.overlay.scale || 1} />
        </div>
      ) : null}
    </div>
  );
}
