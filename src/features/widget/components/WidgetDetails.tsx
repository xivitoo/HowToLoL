// The widget's horizontal build strip, next skill badge, neutral objective timers,
// and lane opponent items + summoner cooldowns (using pre-resolved payload data).
import type { LivePlayer, PlayingGame } from '../../../core/live/types.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { useTooltip } from '../../../shared/ui/overlays/useTooltip.ts';
import { RankPair } from '../../../shared/ui/RankBadge.tsx';
import {
  baseSpellCooldown,
  effectiveSpellCooldown,
  formatCooldown,
  hasLucidityBoots,
  useEnemySpellTimers,
} from '../hooks/useEnemySpellTimers.ts';
import {
  formatObjectiveTime,
  useObjectiveTimers,
  type ObjectiveTimerItem,
} from '../hooks/useObjectiveTimers.ts';
import type { WidgetItemInfo, WidgetOppInfo, WidgetOppSpell, WidgetPayload } from '../types.ts';

export function WidgetItemBadge({ item }: { item: WidgetItemInfo }) {
  const tooltip = useTooltip(() => <div className="tt-name">{item.name}</div>);
  return (
    <div className="item-icon" data-tip={item.name} {...tooltip}>
      <img src={item.iconUrl} alt={item.name} />
      {item.count && item.count > 1 ? <span className="count">{String(item.count)}</span> : null}
    </div>
  );
}

function ObjectivePill({ item }: { item: ObjectiveTimerItem }) {
  const t = useT();
  const isUp = item.remaining <= 0;
  const spawnTime = formatObjectiveTime(item.spawnAt);
  const tooltip = useTooltip(() => (
    <div>
      <h4>{t(item.labelKey)}</h4>
      <div className="tt-cost">{isUp ? t('overlay.objUp') : t('overlay.objSpawnAt', { time: spawnTime })}</div>
      <div>{t(isUp ? 'overlay.objUpHint' : 'overlay.objSoonHint')}</div>
    </div>
  ));

  return (
    <span
      className={`w-obj-pill ${isUp ? 'up' : ''} ${item.soon ? 'soon' : ''}`}
      {...tooltip}
    >
      {item.dotColor ? <i className="w-obj-dot" style={{ background: item.dotColor }} /> : null}
      <span className="w-obj-name">{t(item.labelKey)}</span>
      <strong>{isUp ? t('overlay.objUp') : formatObjectiveTime(item.remaining)}</strong>
    </span>
  );
}

function EnemySpellButton({
  spell,
  remaining,
  effectiveCd,
  onToggle,
}: {
  spell: WidgetOppSpell;
  remaining: number;
  effectiveCd: number;
  onToggle: () => void;
}) {
  const t = useT();
  const onCd = remaining > 0;
  const tooltip = useTooltip(() => (
    <div>
      <h4>{spell.name}</h4>
      <div className="tt-cost">{`${effectiveCd}s`}</div>
      <div>{t(onCd ? 'overlay.spellResetHint' : 'overlay.spellStartHint')}</div>
    </div>
  ));

  return (
    <button
      type="button"
      data-overlay-click=""
      className={`w-spell-btn ${onCd ? 'on-cd' : ''}`}
      onClick={onToggle}
      {...tooltip}
    >
      <img src={spell.iconUrl} alt={spell.name} />
      <span>{onCd ? formatCooldown(remaining) : t('overlay.spellReady')}</span>
    </button>
  );
}

function CosmicInsightToggle({
  rune,
  active,
  onToggle,
}: {
  rune: { name: string; iconUrl: string | null };
  active: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const tooltip = useTooltip(() => (
    <div>
      <h4>{rune.name}</h4>
      <div>{t('overlay.cosmicHint')}</div>
    </div>
  ));

  return (
    <button
      type="button"
      data-overlay-click=""
      className={`w-cosmic-btn ${active ? 'active' : ''}`}
      onClick={onToggle}
      {...tooltip}
    >
      {rune.iconUrl ? <img src={rune.iconUrl} alt={rune.name} /> : null}
      <span>+18</span>
    </button>
  );
}

function OpponentSpellsRow({
  opp,
  gameTime,
  cosmicRune,
}: {
  opp: WidgetOppInfo;
  gameTime: number;
  cosmicRune: { name: string; iconUrl: string | null };
}) {
  const game = { gameTime } as PlayingGame;
  const playerRef = { name: opp.name, championId: opp.championId } as LivePlayer;
  const { remainingFor, toggleSpell, hasCosmic, toggleCosmic } = useEnemySpellTimers(game);
  const lucidity = hasLucidityBoots(opp.items);
  const cosmic = hasCosmic(playerRef);

  if (!opp.spells.length) return null;
  return (
    <div className="w-opp-spells">
      {opp.spells.map((spell) => {
        const baseCd = baseSpellCooldown(spell.id, spell.cooldown, gameTime);
        const effectiveCd = effectiveSpellCooldown(baseCd, lucidity, cosmic);
        return (
          <EnemySpellButton
            key={`${spell.id}-${spell.slot}`}
            spell={spell}
            remaining={remainingFor(playerRef, spell.slot)}
            effectiveCd={effectiveCd}
            onToggle={() => toggleSpell(playerRef, spell.slot, effectiveCd)}
          />
        );
      })}
      <CosmicInsightToggle rune={cosmicRune} active={cosmic} onToggle={() => toggleCosmic(playerRef)} />
    </div>
  );
}

export function WidgetBuildRow({ payload }: { payload: WidgetPayload }) {
  const t = useT();
  const skill = payload.nextSkill;

  return (
    <div className="w-build-cluster">
      <div className="w-strip">
        {payload.buildStrip.map(({ item, owned }, i) => (
          <div key={`${item.id}-${i}`} className={`w-strip-slot ${owned ? 'owned' : ''}`}>
            <WidgetItemBadge item={item} />
          </div>
        ))}
      </div>
      {skill ? (
        <div className="w-skill" title={`${skill.key} — ${skill.name}`}>
          <div className="skill-key">
            {skill.iconUrl ? <img src={skill.iconUrl} alt={skill.key} /> : null}
            <span>{skill.key}</span>
          </div>
          <div className="w-skill-meta">
            <span className="w-skill-lvl">{t('overlay.nextSkill', { level: skill.level })}</span>
            <strong>{skill.name}</strong>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function WidgetMatchRow({ game, payload, soundEnabled = true }: { game: PlayingGame; payload: WidgetPayload; soundEnabled?: boolean }) {
  const { opp } = payload;
  const objectives = useObjectiveTimers(game, soundEnabled);

  if (!objectives.length && !opp) return null;

  return (
    <div className="w-match">
      {objectives.length ? (
        <div className="w-objectives">
          {objectives.map((item) => <ObjectivePill key={item.id} item={item} />)}
        </div>
      ) : null}
      {opp ? (
        <div className="w-opp-group">
          <div className="w-opp">
            <div className="champ-icon xs" title={opp.champName}>
              {opp.champIconUrl ? <img src={opp.champIconUrl} alt={opp.champName} /> : '+'}
            </div>
            <span className="w-opp-name">{opp.champName}</span>
            <RankPair ranks={opp.ranks} fallback={opp.fallbackRank} compact />
            <div className="w-opp-items">
              {opp.boughtItems.map((item, i) => <WidgetItemBadge key={`${item.id}-${i}`} item={item} />)}
            </div>
          </div>
          <OpponentSpellsRow opp={opp} gameTime={game.gameTime} cosmicRune={payload.cosmicRune} />
        </div>
      ) : null}
    </div>
  );
}
