// High-visibility actionable team alerts (missing anti-heal, heavy AD/AP skew, tank wall, heavy CC).
import type { TeamAlert } from '../../../core/engine/types.ts';
import { useT } from '../../../shared/i18n/useT.ts';

export function TeamAlertsBar({ alerts }: { alerts: TeamAlert[] | undefined }) {
  const t = useT();
  if (!alerts || !alerts.length) return null;
  return (
    <div className="team-alerts" role="status">
      {alerts.map((a, i) => (
        <span key={`${a.key}-${i}`} className={`chip ${a.level === 'warn' ? 'minus' : a.level === 'plus' ? 'plus' : 'teal'}`}>
          {t(a.key, a.params)}
        </span>
      ))}
    </div>
  );
}
