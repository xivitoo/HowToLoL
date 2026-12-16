// The widget's horizontal build strip, next skill badge, neutral objective timers,
// and lane opponent items + summoner cooldowns.
import type { LivePlayer, PlayingGame } from '../../../core/live/types.ts';
import { useT } from '../../../shared/i18n/useT.ts';
import { useTooltip } from '../../../shared/ui/overlays/useTooltip.ts';
import { RankPair } from '../../../shared/ui/RankBadge.tsx';
import { ChampIcon, ItemIcon, useGameData } from '../../database/index.ts';
import { bought, nextSkill, type GameBuild } from '../../liveGame/index.ts';
import {
  baseSpellCooldown,
  COSMIC_INSIGHT_ID,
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
  spellId,
  remaining,
  effectiveCd,
  onToggle,
}: {
  spellId: number;
  remaining: number;
  effectiveCd: number;
  onToggle: () => void;
}) {
  const t = useT();
  const data = useGameData();
  const spell = data.summoner(spellId);
  const onCd = remaining > 0;
  const tooltip = useTooltip(spell ? () => (
    <div>
      <h4>{spell.name}</h4>
      <div className="tt-cost">{`${effectiveCd}s`}</div>
      <div>{t(onCd ? 'overlay.spellResetHint' : 'overlay.spellStartHint')}</div>
    </div>
  ) : null);

  if (!spell) return null;
  return (
    <button
      type="button"
      data-overlay-click=""
      className={`w-spell-btn ${onCd ? 'on-cd' : ''}`}
      onClick={onToggle}
      {...tooltip}
    >
      <img src={data.asset(spell.icon)} alt={spell.name} />
      <span>{onCd ? formatCooldown(remaining) : t('overlay.spellReady')}</span>
    </button>
  );
}

function CosmicInsightToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  const t = useT();
  const data = useGameData();
  const rune = data.rune(COSMIC_INSIGHT_ID);
  const tooltip = useTooltip(() => (
    <div>
      <h4>{rune ? rune.name : 'Cosmic Insight'}</h4>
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
      {rune ? <img src={data.asset(rune.icon)} alt={rune.name} /> : null}
      <span>+18</span>
    </button>
  );
}

function OpponentSpellsRow({ opp, gameTime }: { opp: LivePlayer; gameTime: number }) {
  const data = useGameData();
  const game = { gameTime } as PlayingGame;
  const { remainingFor, toggleSpell, hasCosmic, toggleCosmic } = useEnemySpellTimers(game);
  const lucidity = hasLucidityBoots(opp.items);
  const cosmic = hasCosmic(opp);
  const spells = opp.spells
    .map((id, slot) => ({ id, slot }))
    .filter((entry): entry is { id: number; slot: number } => typeof entry.id === 'number' && entry.id > 0);

  if (!spells.length) return null;
  return (
    <div className="w-opp-spells">
      {spells.map(({ id, slot }) => {
        const spell = data.summoner(id);
        const baseCd = baseSpellCooldown(id, spell?.cooldown || '300', gameTime);
        const effectiveCd = effectiveSpellCooldown(baseCd, lucidity, cosmic);
        return (
          <EnemySpellButton
            key={`${id}-${slot}`}
            spellId={id}
            remaining={remainingFor(opp, slot)}
            effectiveCd={effectiveCd}
            onToggle={() => toggleSpell(opp, slot, effectiveCd)}
          />
        );
      })}
      <CosmicInsightToggle active={cosmic} onToggle={() => toggleCosmic(opp)} />
    </div>
  );
}

export function WidgetBuildRow({ game, model }: { game: PlayingGame; model: GameBuild }) {
  const t = useT();
  const data = useGameData();
  const { build, fullIds } = model;
  const owned = new Set(model.owned);
  const skill = nextSkill(build, game);
  const champ = data.champ(game.me.championId);
  const spell = skill && champ ? (skill.key === 'R' ? champ.spells[3] : champ.spells.find((s) => s.key === skill.key)) : null;

  return (
    <div className="w-build-cluster">
      <div className="w-strip">
        {fullIds.map((id, i) => (
          <div key={`${id}-${i}`} className={owned.has(id) ? 'owned' : ''}>
            <ItemIcon id={id} nameOnly />
          </div>
        ))}
      </div>
      {skill && champ ? (
        <div className="w-skill" title={spell ? `${skill.key} — ${spell.name}` : skill.key}>
          <div className="skill-key">
            {spell ? <img src={data.asset(spell.icon)} alt={skill.key} /> : null}
            <span>{skill.key}</span>
          </div>
          <div className="w-skill-meta">
            <span className="w-skill-lvl">{t('overlay.nextSkill', { level: skill.level })}</span>
            <strong>{spell ? spell.name : skill.key}</strong>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function WidgetMatchRow({ game, model, soundEnabled = true }: { game: PlayingGame; model: GameBuild; soundEnabled?: boolean }) {
  const data = useGameData();
  const { opp } = model;
  const objectives = useObjectiveTimers(game, soundEnabled);

  if (!objectives.length && !opp) return null;

  const primaryRank = opp?.ranks ? { solo: opp.ranks.solo || opp.ranks.flex, flex: null } : null;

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
            <ChampIcon id={opp.championId} size="xs" />
            <span className="w-opp-name">{data.champName(opp.championId)}</span>
            <RankPair ranks={primaryRank} fallback={opp.rank} compact />
            <div className="w-opp-items">
              {bought(data, opp.items).map((id, i) => <ItemIcon key={`${id}-${i}`} id={id} nameOnly />)}
            </div>
          </div>
          <OpponentSpellsRow opp={opp} gameTime={game.gameTime} />
        </div>
      ) : null}
    </div>
  );
}