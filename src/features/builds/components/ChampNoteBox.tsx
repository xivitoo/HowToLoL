// Compact personal OTP note for the active champion, persisted per user profile.
import { useEffect, useState } from 'react';
import { useService } from '../../../shared/hooks/services.tsx';
import { useT } from '../../../shared/i18n/useT.ts';
import { BuildService } from '../BuildService.ts';

export function ChampNoteBox({ championId }: { championId: string }) {
  const t = useT();
  const builds = useService(BuildService);
  const [draft, setDraft] = useState(() => builds.champNote(championId));
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setDraft(builds.champNote(championId));
    setSavedFlag(false);
  }, [championId, builds]);

  const commit = () => {
    const prev = builds.champNote(championId);
    if (draft.trim() === prev) return;
    builds.setChampNote(championId, draft);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1800);
  };

  return (
    <div className="champ-note">
      <label className="card-kicker" htmlFor={`note-${championId}`}>{t('note.title')}</label>
      <div className="champ-note-row">
        <input
          id={`note-${championId}`}
          className="input champ-note-input"
          value={draft}
          maxLength={180}
          placeholder={t('note.placeholder')}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        />
        {savedFlag ? <span className="chip plus">{t('settings.saved')}</span> : null}
      </div>
    </div>
  );
}
