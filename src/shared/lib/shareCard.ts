// Generates crisp 960x540 PNG share cards for builds and finished matches using native HTML5 Canvas
// (CSP-safe, zero external dependencies) and copies them to the clipboard with file fallback.
import { LOGO_SVG_DATA_URI } from '../ui/logoSvg.ts';

export interface ShareCardIcon {
  url: string;
  label?: string;
}

export interface BuildShareCardInput {
  championName: string;
  championIcon: string;
  enemyName?: string | null;
  enemyIcon?: string | null;
  modeLabel: string;
  classLabel: string;
  patchLabel: string;
  metaFallbackLabel?: string | null;
  keystoneIcon?: string | null;
  subTreeIcon?: string | null;
  spellIcons: string[];
  starters: ShareCardIcon[];
  boots?: ShareCardIcon | null;
  core: ShareCardIcon[];
  full: ShareCardIcon[];
  labels: {
    vs: string;
    starters: string;
    boots: string;
    core: string;
    full: string;
  };
}

export interface MatchShareCardInput {
  resultLabel: string;
  win: boolean;
  queueLabel: string;
  durationLabel: string;
  dateLabel?: string;
  championName: string;
  championIcon: string;
  opponentName?: string | null;
  opponentIcon?: string | null;
  kdaText: string;
  csText: string;
  goldText?: string;
  items: string[];
  labels: {
    vs: string;
    kda: string;
    cs: string;
    gold: string;
    build: string;
  };
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawIconBox(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  borderColor = '#2a394a',
  circular = false,
) {
  ctx.save();
  if (circular) {
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  } else {
    drawRoundedRect(ctx, x, y, size, size, 8);
  }
  ctx.fillStyle = '#0d1826';
  ctx.fill();
  ctx.clip();
  if (img) {
    ctx.drawImage(img, x, y, size, size);
  }
  ctx.restore();

  ctx.save();
  if (circular) {
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  } else {
    drawRoundedRect(ctx, x, y, size, size, 8);
  }
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawCardFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  accent = '#c8aa6e',
  logoImg: HTMLImageElement | null = null,
) {
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#07111e');
  grad.addColorStop(1, '#040911');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(200, 170, 110, 0.25)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 14, 14, width - 28, height - 28, 16);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.fillRect(14, 14, width - 28, 4);

  // Minimalist BY XIVIOT signature footer with unified Hextech emblem
  const footerText = 'HOWTOLOL  ·  BY XIVIOT';
  ctx.fillStyle = '#7b8a9b';
  ctx.font = '600 13px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(footerText, width - 34, height - 28);
  if (logoImg) {
    const logoSize = 20;
    const textW = ctx.measureText(footerText).width;
    ctx.drawImage(logoImg, width - 34 - textW - 8 - logoSize, height - 43, logoSize, logoSize);
  }
  ctx.textAlign = 'left';
}

function drawBadge(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, bg: string, fg: string, border: string): number {
  ctx.font = '600 14px system-ui, -apple-system, Segoe UI, sans-serif';
  const padX = 12;
  const w = Math.ceil(ctx.measureText(text).width) + padX * 2;
  const h = 28;
  drawRoundedRect(ctx, x, y, w, h, 6);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.fillText(text, x + padX, y + 19);
  return w;
}

async function exportCanvas(canvas: HTMLCanvasElement, filename: string): Promise<'copied' | 'downloaded'> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Canvas export failed');

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    }
  } catch {
    // Fallback to direct download if clipboard image write is blocked
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'downloaded';
}

export async function shareBuildCard(input: BuildShareCardInput): Promise<'copied' | 'downloaded'> {
  const W = 960;
  const H = 540;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');

  const urls = [
    input.championIcon,
    input.enemyIcon || '',
    input.keystoneIcon || '',
    input.subTreeIcon || '',
    ...input.spellIcons,
    ...input.starters.map((s) => s.url),
    input.boots?.url || '',
    ...input.core.map((c) => c.url),
    ...input.full.map((f) => f.url),
  ];
  const uniqueUrls = [...new Set(urls.filter(Boolean))];
  const loaded = new Map<string, HTMLImageElement | null>();
  const [logoImg] = await Promise.all([
    loadImage(LOGO_SVG_DATA_URI),
    ...uniqueUrls.map(async (u) => { loaded.set(u, await loadImage(u)); }),
  ]);

  drawCardFrame(ctx, W, H, '#c8aa6e', logoImg);

  // Header: Champion + optional Opponent
  drawIconBox(ctx, loaded.get(input.championIcon) ?? null, 36, 38, 84, '#c8aa6e', false);
  ctx.fillStyle = '#f0e6d2';
  ctx.font = '700 32px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(input.championName, 136, 74);

  let badgeX = 136;
  badgeX += drawBadge(ctx, input.modeLabel, badgeX, 88, 'rgba(200, 170, 110, 0.16)', '#f0e6d2', 'rgba(200, 170, 110, 0.45)') + 8;
  badgeX += drawBadge(ctx, input.classLabel, badgeX, 88, 'rgba(10, 200, 185, 0.14)', '#7be8dc', 'rgba(10, 200, 185, 0.4)') + 8;
  badgeX += drawBadge(ctx, input.patchLabel, badgeX, 88, 'rgba(255, 255, 255, 0.06)', '#b8c4d0', 'rgba(255, 255, 255, 0.18)') + 8;
  if (input.metaFallbackLabel) {
    drawBadge(ctx, input.metaFallbackLabel, badgeX, 88, 'rgba(245, 166, 35, 0.16)', '#ffd27d', 'rgba(245, 166, 35, 0.45)');
  }

  if (input.enemyName && input.enemyIcon) {
    ctx.fillStyle = '#7b8a9b';
    ctx.font = '700 16px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${input.labels.vs.toUpperCase()} ${input.enemyName}`, W - 112, 84);
    ctx.textAlign = 'left';
    drawIconBox(ctx, loaded.get(input.enemyIcon) ?? null, W - 96, 46, 60, '#a83c3c', false);
  }

  // Row 1: Runes + Spells | Starters | Boots
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.moveTo(36, 144);
  ctx.lineTo(W - 36, 144);
  ctx.stroke();

  let cursorX = 36;
  if (input.keystoneIcon) {
    drawIconBox(ctx, loaded.get(input.keystoneIcon) ?? null, cursorX, 166, 56, '#c8aa6e', true);
    cursorX += 66;
  }
  if (input.subTreeIcon) {
    drawIconBox(ctx, loaded.get(input.subTreeIcon) ?? null, cursorX, 174, 40, '#3a4b5e', true);
    cursorX += 54;
  }
  input.spellIcons.slice(0, 2).forEach((spUrl, i) => {
    drawIconBox(ctx, loaded.get(spUrl) ?? null, cursorX + i * 54, 170, 46, '#3a4b5e', false);
  });

  // Starters
  const startersX = 340;
  ctx.fillStyle = '#8fa0b3';
  ctx.font = '600 13px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(input.labels.starters.toUpperCase(), startersX, 162);
  input.starters.slice(0, 4).forEach((st, i) => {
    drawIconBox(ctx, loaded.get(st.url) ?? null, startersX + i * 56, 172, 48, '#2d3e50', false);
  });

  // Boots
  if (input.boots) {
    const bootsX = 620;
    ctx.fillText(input.labels.boots.toUpperCase(), bootsX, 162);
    drawIconBox(ctx, loaded.get(input.boots.url) ?? null, bootsX, 172, 48, '#2d3e50', false);
  }

  // Row 2: Core Build
  ctx.fillStyle = '#c8aa6e';
  ctx.font = '700 14px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(input.labels.core.toUpperCase(), 36, 266);

  input.core.slice(0, 3).forEach((item, idx) => {
    const x = 36 + idx * 300;
    const y = 280;
    drawRoundedRect(ctx, x, y, 286, 74, 10);
    ctx.fillStyle = 'rgba(16, 29, 46, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(200, 170, 110, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    drawIconBox(ctx, loaded.get(item.url) ?? null, x + 10, y + 10, 54, '#c8aa6e', false);
    ctx.fillStyle = '#f0e6d2';
    ctx.font = '600 15px system-ui, -apple-system, Segoe UI, sans-serif';
    const name = (item.label || '').slice(0, 22);
    ctx.fillText(name, x + 76, y + 42);
  });

  // Row 3: Full Build Sequence
  ctx.fillStyle = '#8fa0b3';
  ctx.font = '700 14px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(input.labels.full.toUpperCase(), 36, 394);

  input.full.slice(0, 6).forEach((item, idx) => {
    const x = 36 + idx * 92;
    const y = 408;
    drawIconBox(ctx, loaded.get(item.url) ?? null, x, y, 64, '#36495e', false);
    if (idx < input.full.slice(0, 6).length - 1) {
      ctx.fillStyle = '#607285';
      ctx.font = '700 18px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText('›', x + 73, y + 38);
    }
  });

  const safeSlug = input.championName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return exportCanvas(canvas, `howtolol-build-${safeSlug}.png`);
}

export async function shareMatchCard(input: MatchShareCardInput): Promise<'copied' | 'downloaded'> {
  const W = 960;
  const H = 540;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');

  const urls = [input.championIcon, input.opponentIcon || '', ...input.items].filter(Boolean);
  const loaded = new Map<string, HTMLImageElement | null>();
  const [logoImg] = await Promise.all([
    loadImage(LOGO_SVG_DATA_URI),
    ...[...new Set(urls)].map(async (u) => { loaded.set(u, await loadImage(u)); }),
  ]);

  const accent = input.win ? '#0ac8b9' : '#d9534f';
  drawCardFrame(ctx, W, H, accent, logoImg);

  // Result Banner
  drawBadge(
    ctx,
    input.resultLabel.toUpperCase(),
    36,
    38,
    input.win ? 'rgba(10, 200, 185, 0.18)' : 'rgba(217, 83, 79, 0.18)',
    input.win ? '#7be8dc' : '#ff9a96',
    accent,
  );
  ctx.fillStyle = '#9aa9b8';
  ctx.font = '600 15px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(`${input.queueLabel}  ·  ${input.durationLabel}${input.dateLabel ? `  ·  ${input.dateLabel}` : ''}`, 175, 58);

  // Champion & Opponent
  drawIconBox(ctx, loaded.get(input.championIcon) ?? null, 36, 92, 108, accent, false);
  ctx.fillStyle = '#f0e6d2';
  ctx.font = '700 38px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(input.championName, 164, 144);

  if (input.opponentName && input.opponentIcon) {
    ctx.fillStyle = '#8fa0b3';
    ctx.font = '600 16px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(`${input.labels.vs} ${input.opponentName}`, 164, 178);
    drawIconBox(ctx, loaded.get(input.opponentIcon) ?? null, W - 108, 106, 72, '#405266', false);
  }

  // Stats Row
  const statBoxes = [
    { label: input.labels.kda.toUpperCase(), value: input.kdaText },
    { label: input.labels.cs.toUpperCase(), value: input.csText },
    ...(input.goldText ? [{ label: input.labels.gold.toUpperCase(), value: input.goldText }] : []),
  ];
  statBoxes.forEach((st, i) => {
    const x = 36 + i * 296;
    const y = 232;
    drawRoundedRect(ctx, x, y, 276, 96, 12);
    ctx.fillStyle = 'rgba(15, 27, 43, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#8fa0b3';
    ctx.font = '600 13px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(st.label, x + 20, y + 32);

    ctx.fillStyle = '#f0e6d2';
    ctx.font = '700 28px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(st.value, x + 20, y + 72);
  });

  // Final Items
  ctx.fillStyle = '#c8aa6e';
  ctx.font = '700 14px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(input.labels.build.toUpperCase(), 36, 372);

  input.items.filter((u) => !!u).slice(0, 7).forEach((url, idx) => {
    drawIconBox(ctx, loaded.get(url) ?? null, 36 + idx * 84, 388, 70, '#36495e', false);
  });

  const safeSlug = input.championName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return exportCanvas(canvas, `howtolol-match-${safeSlug}.png`);
}
