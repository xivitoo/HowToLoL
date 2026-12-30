// Compact 1-click build focus selector (Balanced / Offensive / Defensive / Utility) with an optional
// subtle suggestion badge when enemy threats or live momentum favor a specific lens.
import { BUILD_FOCUSES, type BuildFocus } from '../../../core/engine/types.ts';
import type { TextKey } from '../../../core/shared/json.ts';
import { useT } from '../../../shared/i18n/useT.ts';

interface Props {
  value: BuildFocus;
  suggested?: { focus: BuildFocus; reason: TextKey } | null;
  onChange: (focus: BuildFocus) => void;
  compact?: boolean;
}

export function FocusSelector({ value, suggested, onChange, compact = false }: Props) {
  const t = useT();
  const showSuggest = suggested && suggested.focus !== value;
  return (
    <div className={`focus-bar ${compact ? 'compact' : ''}`}>
      <div className="tabs focus-tabs" role="group" aria-label={t('focus.label')}>
        {BUILD_FOCUSES.map((f) => (
          <button
            key={f}
            type="button"
            className={`tab ${value === f ? 'active' : ''}`}
            onClick={() => onChange(f)}
          >
            {t(`focus.${f}`)}
          </button>
        ))}
      </div>
      {showSuggest ? (
        <button
          type="button"
          className="chip teal focus-suggest"
          title={t('focus.applySuggest')}
          onClick={() => onChange(suggested.focus)}
        >
          {t(suggested.reason.key, suggested.reason.params)}
        </button>
      ) : null}
    </div>
  );
}
