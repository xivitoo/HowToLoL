// Single source of truth for the HowToLoL Hextech crest logo geometry and colors.
// Consumed by <BrandHex /> (JSX, zero dangerouslySetInnerHTML), shareCard.ts (Canvas data URI),
// and kept in exact sync with public/favicon.svg, docs/index.html, and src-tauri/icons/*.

export const LOGO_VIEWBOX = '0 0 64 64';

export const LOGO_POLYGONS = {
  outerFrame: '32,2 58,17 58,47 32,62 6,47 6,17',
  bevelOuter: '32,4.2 56,18 56,46 32,59.8 8,46 8,18',
  bevelTopLeft: '32,4.2 8,18 12.6,20.8 32,9.6',
  bevelTopRight: '32,4.2 56,18 51.4,20.8 32,9.6',
  bevelRight: '56,18 56,46 51.4,43.2 51.4,20.8',
  bevelBottomRight: '56,46 32,59.8 32,54.4 51.4,43.2',
  bevelBottomLeft: '32,59.8 8,46 12.6,43.2 32,54.4',
  bevelLeft: '8,46 8,18 12.6,20.8 12.6,43.2',
  cavity: '32,9.6 51.4,20.8 51.4,43.2 32,54.4 12.6,43.2 12.6,20.8',
  innerHairline: '32,12 49.3,22 49.3,42 32,52 14.7,42 14.7,22',
  crownTop: '32,13.4 33.9,15.5 32,17.6 30.1,15.5',
  crownBottom: '32,50.6 33.9,48.5 32,46.4 30.1,48.5',
  pillarLeft: '17,22.8 23.2,19.2 23.2,44.8 17,41.2',
  pillarLeftHighlight: '17,22.8 20.1,21 20.1,43 17,41.2',
  pillarRight: '47,22.8 40.8,19.2 40.8,44.8 47,41.2',
  pillarRightHighlight: '47,22.8 43.9,21 43.9,43 47,41.2',
  bridgeBar: '21.5,28.8 42.5,28.8 42.5,35.2 21.5,35.2',
  gemHalo: '32,18.6 40.4,32 32,45.4 23.6,32',
  gemFacetTL: '32,20.2 32,32 25.1,32',
  gemFacetTR: '32,20.2 38.9,32 32,32',
  gemFacetBL: '25.1,32 32,32 32,43.8',
  gemFacetBR: '32,32 38.9,32 32,43.8',
  gemCore: '32,26.2 35.4,32 32,37.8 28.6,32',
} as const;

export const LOGO_COLORS = {
  obsidian: '#030811',
  cavityTop: '#0d2038',
  cavityBottom: '#040a14',
  goldLight: '#f4ebd7',
  goldMid: '#c8aa6e',
  goldRich: '#ab8a4a',
  goldDark: '#7c602e',
  goldDeep: '#4d3917',
  tealHighlight: '#b0fff6',
  tealBright: '#3ee8da',
  tealBase: '#0ac8b9',
  tealMid: '#078c9c',
  tealDeep: '#045666',
} as const;

export function buildLogoSvg(idPrefix = 'htl'): string {
  const p = LOGO_POLYGONS;
  const c = LOGO_COLORS;
  const gGold = `${idPrefix}-g`;
  const gCav = `${idPrefix}-c`;
  const gGlow = `${idPrefix}-w`;
  const gGemTL = `${idPrefix}-tl`;
  const gGemBR = `${idPrefix}-br`;
  const gGemCore = `${idPrefix}-cr`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO_VIEWBOX}" width="64" height="64">
  <defs>
    <linearGradient id="${gGold}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c.goldLight}"/>
      <stop offset="48%" stop-color="${c.goldMid}"/>
      <stop offset="100%" stop-color="${c.goldDark}"/>
    </linearGradient>
    <linearGradient id="${gCav}" x1="50%" y1="0%" x2="50%" y2="100%">
      <stop offset="0%" stop-color="${c.cavityTop}"/>
      <stop offset="100%" stop-color="${c.cavityBottom}"/>
    </linearGradient>
    <radialGradient id="${gGlow}" cx="50%" cy="50%" r="42%">
      <stop offset="0%" stop-color="${c.tealBase}" stop-opacity="0.42"/>
      <stop offset="65%" stop-color="${c.tealDeep}" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="${c.cavityBottom}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${gGemTL}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c.tealHighlight}"/>
      <stop offset="100%" stop-color="${c.tealBright}"/>
    </linearGradient>
    <linearGradient id="${gGemBR}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c.tealMid}"/>
      <stop offset="100%" stop-color="${c.tealDeep}"/>
    </linearGradient>
    <linearGradient id="${gGemCore}" x1="50%" y1="0%" x2="50%" y2="100%">
      <stop offset="0%" stop-color="#e2fffa" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="${c.tealBright}" stop-opacity="0.35"/>
    </linearGradient>
  </defs>
  <polygon points="${p.outerFrame}" fill="${c.obsidian}"/>
  <polygon points="${p.bevelOuter}" fill="${c.goldDark}"/>
  <polygon points="${p.bevelTopLeft}" fill="${c.goldLight}"/>
  <polygon points="${p.bevelTopRight}" fill="${c.goldMid}"/>
  <polygon points="${p.bevelRight}" fill="${c.goldDark}"/>
  <polygon points="${p.bevelBottomRight}" fill="${c.goldDeep}"/>
  <polygon points="${p.bevelBottomLeft}" fill="${c.goldDark}"/>
  <polygon points="${p.bevelLeft}" fill="${c.goldRich}"/>
  <polygon points="${p.cavity}" fill="url(#${gCav})"/>
  <polygon points="${p.cavity}" fill="url(#${gGlow})"/>
  <polygon points="${p.innerHairline}" fill="none" stroke="${c.tealBase}" stroke-width="1" stroke-opacity="0.45"/>
  <polygon points="${p.crownTop}" fill="${c.goldLight}"/>
  <polygon points="${p.crownBottom}" fill="${c.goldDark}"/>
  <polygon points="${p.bridgeBar}" fill="url(#${gGold})"/>
  <polygon points="${p.pillarLeft}" fill="url(#${gGold})"/>
  <polygon points="${p.pillarLeftHighlight}" fill="${c.goldLight}" fill-opacity="0.28"/>
  <polygon points="${p.pillarRight}" fill="url(#${gGold})"/>
  <polygon points="${p.pillarRightHighlight}" fill="${c.goldDeep}" fill-opacity="0.28"/>
  <polygon points="${p.gemHalo}" fill="${c.obsidian}"/>
  <polygon points="${p.gemFacetTL}" fill="url(#${gGemTL})"/>
  <polygon points="${p.gemFacetTR}" fill="${c.tealBase}"/>
  <polygon points="${p.gemFacetBL}" fill="${c.tealMid}"/>
  <polygon points="${p.gemFacetBR}" fill="url(#${gGemBR})"/>
  <polygon points="${p.gemCore}" fill="url(#${gGemCore})"/>
</svg>`;
}

export const LOGO_SVG_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildLogoSvg('htlCard'))}`;
