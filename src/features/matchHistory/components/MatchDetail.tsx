// An opened game: both teams, the gold charts, shareable match card and, when the app recorded it,
// the purchase timeline. Details come from the client once and are cached.
import { useState } from 'react';
import { matchTakeaways } from '../../../core/engine/history/takeaways.ts';
import type { CompactGame } from '../../../core/matches/types.ts';
import { useService, useStore } from '../../../shared/hooks/services.tsx';
import { useAsync } from '../../../shared/hooks/useAsync.ts';
import { fmtMinutes } from '../../../shared/lib/format.ts';
import { shareMatchCard } from '../../../shared/lib/shareCard.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { AccountService } from '../../account/index.ts';
import { ClientService } from '../../client/index.ts';
import { ItemIcon, useGameData } from '../../database/index.ts';
import { mine } from '../historyModel.ts';
import { MatchHistoryService } from '../MatchHistoryService.ts';
import { GoldChart } from './GoldChart.tsx';
import { TeamBlock } from './TeamBlock.tsx';

export function MatchDetail({ game: g }: { game: CompactGame }) {
  const t = useT();
  const data = useGameData();
  const service = useService(MatchHistoryService);
  const { history } = useStore(service.store);
  const { profile } = useStore(useService(AccountService).store);
  const connected = useStore(useService(ClientService).store).lcu.connected;
  const [shareNote, setShareNote] = useState<string | null>(null);
  const { value, error } = useAsync(() => service.detail(g.id), [g.id]);
  if (value === undefined && !error) return <p className="muted small">{t('player.loading')}</p>;
  const game = value || g;
  const me = mine(game, profile?.puuid);
  if (!me) return <p className="muted small">{t('history.noDetail')}</p>;
  const local = history.find((h) => String(h.id) === String(game.id));
  const opp = game.players.find((p) => p.team !== me.team && me.pos && p.pos === me.pos) || null;
  const takeaways = game.full ? matchTakeaways(data.db, game, me) : [];
  const iconUrl = (rel: string | null | undefined) => (rel ? data.asset(rel) : '');

  const onShareMatch = async () => {
    try {
      const mins = Math.max(1, game.duration / 60);
      const csm = (me.cs / mins).toFixed(1);
      const status = await shareMatchCard({
        resultLabel: t(me.win ? 'history.win' : 'history.loss'),
        win: me.win,
        queueLabel: t(`queue.${game.type || 'normal'}`),
        durationLabel: fmtMinutes(game.duration),
        championName: data.champName(me.champ),
        championIcon: iconUrl(data.champ(me.champ)?.icon),
        opponentName: opp?.champ ? data.champName(opp.champ) : null,
        opponentIcon: opp?.champ ? iconUrl(data.champ(opp.champ)?.icon) : null,
        kdaText: `${me.k} / ${me.d} / ${me.a}`,
        csText: `${me.cs} (${csm}/m)`,
        goldText: me.gold ? `${(me.gold / 1000).toFixed(1)}k` : undefined,
        items: (me.items || []).filter((id) => id > 0).map((id) => iconUrl(data.item(id)?.icon)),
        labels: {
          vs: t('build.vs'),
          kda: 'KDA',
          cs: 'CS',
          gold: t('live.gold'),
          build: t('build.title'),
        },
      });
      setShareNote(t(status === 'copied' ? 'build.cardCopied' : 'build.cardDownloaded'));
      setTimeout(() => setShareNote(null), 3500);
    } catch {
      setShareNote(t('build.cardFailed'));
      setTimeout(() => setShareNote(null), 3500);
    }
  };

  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <div className="spacer" />
        {shareNote ? <span className="muted small" style={{ marginRight: 8 }}>{shareNote}</span> : null}
        <button className="btn" onClick={() => { void onShareMatch(); }}>{t('history.shareCard')}</button>
      </div>
      {game.full ? (
        <div className="match-teams"><TeamBlock game={game} teamId={me.team} me={me} /><TeamBlock game={game} teamId={me.team === 100 ? 200 : 100} me={me} /></div>
      ) : <p className="muted small">{t(connected ? 'history.noDetail' : 'player.offline')}</p>}
      <div className="muted small match-cols">{t('history.colsHint')}</div>
      {takeaways.length ? (
        <div className="takeaways">
          <div className="card-kicker">{t('takeaway.title')}</div>
          <div className="chips">
            {takeaways.map((item, i) => (
              <span key={`${item.key}-${i}`} className={`chip ${item.tone === 'plus' ? 'plus' : item.tone === 'warn' ? 'minus' : 'teal'}`}>
                {t(item.key, item.params)}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <GoldChart game={game} me={me} />
      {local && local.purchases.length ? (
        <div className="match-buys">
          <div className="card-kicker">{t('history.timeline')}</div>
          <div className="hist-timeline">{local.purchases.map((p, i) => <div key={i} className="hist-buy"><ItemIcon id={p.id} size="sm" /><span className="muted">{fmtMinutes(p.t)}</span></div>)}</div>
        </div>
      ) : null}
    </>
  );
}
