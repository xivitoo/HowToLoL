// HowToLoL unified Hextech crest emblem — matches public/favicon.svg, share cards, docs, and app icons.
import { useId } from 'react';
import { LOGO_COLORS, LOGO_POLYGONS, LOGO_VIEWBOX } from './logoSvg.ts';

export function BrandHex({ size = 22 }: { size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gGold = `htl-${uid}-g`;
  const gCav = `htl-${uid}-c`;
  const gGlow = `htl-${uid}-w`;
  const gGemTL = `htl-${uid}-tl`;
  const gGemBR = `htl-${uid}-br`;
  const gGemCore = `htl-${uid}-cr`;
  const p = LOGO_POLYGONS;
  const c = LOGO_COLORS;

  return (
    <svg
      className="brand-hex-svg"
      width={size}
      height={size}
      viewBox={LOGO_VIEWBOX}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gGold} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={c.goldLight} />
          <stop offset="48%" stopColor={c.goldMid} />
          <stop offset="100%" stopColor={c.goldDark} />
        </linearGradient>
        <linearGradient id={gCav} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor={c.cavityTop} />
          <stop offset="100%" stopColor={c.cavityBottom} />
        </linearGradient>
        <radialGradient id={gGlow} cx="50%" cy="50%" r="42%">
          <stop offset="0%" stopColor={c.tealBase} stopOpacity="0.42" />
          <stop offset="65%" stopColor={c.tealDeep} stopOpacity="0.12" />
          <stop offset="100%" stopColor={c.cavityBottom} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={gGemTL} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={c.tealHighlight} />
          <stop offset="100%" stopColor={c.tealBright} />
        </linearGradient>
        <linearGradient id={gGemBR} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={c.tealMid} />
          <stop offset="100%" stopColor={c.tealDeep} />
        </linearGradient>
        <linearGradient id={gGemCore} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#e2fffa" stopOpacity="0.92" />
          <stop offset="100%" stopColor={c.tealBright} stopOpacity="0.35" />
        </linearGradient>
      </defs>
      <polygon points={p.outerFrame} fill={c.obsidian} />
      <polygon points={p.bevelOuter} fill={c.goldDark} />
      <polygon points={p.bevelTopLeft} fill={c.goldLight} />
      <polygon points={p.bevelTopRight} fill={c.goldMid} />
      <polygon points={p.bevelRight} fill={c.goldDark} />
      <polygon points={p.bevelBottomRight} fill={c.goldDeep} />
      <polygon points={p.bevelBottomLeft} fill={c.goldDark} />
      <polygon points={p.bevelLeft} fill={c.goldRich} />
      <polygon points={p.cavity} fill={`url(#${gCav})`} />
      <polygon points={p.cavity} fill={`url(#${gGlow})`} />
      <polygon points={p.innerHairline} fill="none" stroke={c.tealBase} strokeWidth="1" strokeOpacity="0.45" />
      <polygon points={p.crownTop} fill={c.goldLight} />
      <polygon points={p.crownBottom} fill={c.goldDark} />
      <polygon points={p.bridgeBar} fill={`url(#${gGold})`} />
      <polygon points={p.pillarLeft} fill={`url(#${gGold})`} />
      <polygon points={p.pillarLeftHighlight} fill={c.goldLight} fillOpacity="0.28" />
      <polygon points={p.pillarRight} fill={`url(#${gGold})`} />
      <polygon points={p.pillarRightHighlight} fill={c.goldDeep} fillOpacity="0.28" />
      <polygon points={p.gemHalo} fill={c.obsidian} />
      <polygon points={p.gemFacetTL} fill={`url(#${gGemTL})`} />
      <polygon points={p.gemFacetTR} fill={c.tealBase} />
      <polygon points={p.gemFacetBL} fill={c.tealMid} />
      <polygon points={p.gemFacetBR} fill={`url(#${gGemBR})`} />
      <polygon points={p.gemCore} fill={`url(#${gGemCore})`} />
    </svg>
  );
}
