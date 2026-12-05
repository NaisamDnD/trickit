'use client';

import {
  DEFAULT_ROOM_SETTINGS,
  type PlayerPublicState,
  type RoundSummary,
  type SanitizedGameState,
} from '@lick-it/shared';
import { getCardUrls } from './cards';

export const SHARE_CARD_WIDTH = 1080;
export const SHARE_CARD_HEIGHT = 1350;
export const SHARE_CARD_FILENAME = 'lick-it-results.png';
export const SHARE_CARD_FOOTER_DOMAIN = 'lick-it.vercel.app';
const MAX_STANDINGS_COUNT = 6;
const CARD_IMAGE_TIMEOUT_MS = 6000;

export interface ShareResultsStanding {
  id: string;
  name: string;
  score: number;
  rank: number;
  isWinner: boolean;
}

export interface ShareResultsBestClue {
  roundNumber: number;
  clue: string;
  storytellerId: string;
  storytellerName: string;
  storytellerCardId: string;
  isSweetSpot: boolean;
}

export interface ShareResultsModel {
  roomName: string;
  winners: ShareResultsStanding[];
  standings: ShareResultsStanding[];
  totalPlayers: number;
  bestClue: ShareResultsBestClue | null;
}

export type ShareResultsInput = Pick<
  SanitizedGameState,
  'players' | 'winnerIds' | 'roundHistory'
> & {
  roomName: string;
};

/**
 * Picks the "Best clue" round from roundHistory:
 * - Most recent round whose outcome was the sweet spot (`SOME_GUESSED`)
 * - Otherwise, the last round in roundHistory
 * - Returns null when roundHistory is empty
 */
export function pickBestClue(roundHistory: readonly RoundSummary[]): RoundSummary | null {
  if (roundHistory.length === 0) {
    return null;
  }

  for (let i = roundHistory.length - 1; i >= 0; i--) {
    const round = roundHistory[i];
    if (round && round.outcome === 'SOME_GUESSED') {
      return round;
    }
  }

  return roundHistory[roundHistory.length - 1] ?? null;
}

/**
 * Computes normalized display data for the shareable end-of-game results card.
 */
export function buildShareResultsModel(input: ShareResultsInput): ShareResultsModel {
  const playerById = new Map<string, PlayerPublicState>();
  for (const player of input.players) {
    playerById.set(player.id, player);
  }

  const activePlayers = input.players.filter((p) => !p.isSpectator);
  const sorted = [...activePlayers].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.seatIndex !== b.seatIndex) return a.seatIndex - b.seatIndex;
    return a.name.localeCompare(b.name);
  });

  const winnerIdSet = new Set<string>(input.winnerIds);
  if (winnerIdSet.size === 0 && sorted.length > 0) {
    const topScore = sorted[0]!.score;
    for (const p of sorted) {
      if (p.score === topScore) {
        winnerIdSet.add(p.id);
      }
    }
  }

  const rankedAll: ShareResultsStanding[] = [];
  let prevScore: number | null = null;
  let currentRank = 1;
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]!;
    if (prevScore !== null && p.score < prevScore) {
      currentRank = i + 1;
    }
    prevScore = p.score;
    rankedAll.push({
      id: p.id,
      name: p.name,
      score: p.score,
      rank: currentRank,
      isWinner: winnerIdSet.has(p.id),
    });
  }

  const winners = rankedAll.filter((entry) => entry.isWinner);
  const standings = rankedAll.slice(0, MAX_STANDINGS_COUNT);

  const pickedRound = pickBestClue(input.roundHistory);
  const bestClue: ShareResultsBestClue | null = pickedRound
    ? {
        roundNumber: pickedRound.roundNumber,
        clue: pickedRound.clue,
        storytellerId: pickedRound.storytellerId,
        storytellerName: playerById.get(pickedRound.storytellerId)?.name ?? 'Storyteller',
        storytellerCardId: pickedRound.storytellerCardId,
        isSweetSpot: pickedRound.outcome === 'SOME_GUESSED',
      }
    : null;

  return {
    roomName: input.roomName.trim() || DEFAULT_ROOM_SETTINGS.roomName,
    winners,
    standings,
    totalPlayers: activePlayers.length,
    bestClue,
  };
}

interface ResolvedFonts {
  fantasy: string;
  display: string;
  sans: string;
}

function readLoadedFontFamilies(): ResolvedFonts {
  const fallback: ResolvedFonts = {
    fantasy: '"Cinzel", Georgia, serif',
    display: '"Fraunces", Georgia, "Times New Roman", serif',
    sans: '"Manrope", system-ui, -apple-system, sans-serif',
  };

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }

  const rootStyle = window.getComputedStyle(document.documentElement);
  const fantasyVar = rootStyle.getPropertyValue('--font-fantasy').trim();
  const displayVar = rootStyle.getPropertyValue('--font-display').trim();
  const sansVar = rootStyle.getPropertyValue('--font-sans').trim();

  return {
    fantasy: fantasyVar ? `${fantasyVar}, ${fallback.fantasy}` : fallback.fantasy,
    display: displayVar ? `${displayVar}, ${fallback.display}` : fallback.display,
    sans: sansVar ? `${sansVar}, ${fallback.sans}` : fallback.sans,
  };
}

async function ensureFontsReady(fonts: ResolvedFonts): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) {
    return;
  }

  try {
    await document.fonts.ready;
    // Nudge the specific faces/styles drawn on the canvas so lazily-loaded weights are ready.
    await Promise.allSettled([
      document.fonts.load(`700 64px ${fonts.fantasy}`),
      document.fonts.load(`600 18px ${fonts.fantasy}`),
      document.fonts.load(`italic 600 34px ${fonts.display}`),
      document.fonts.load(`700 40px ${fonts.display}`),
      document.fonts.load(`600 22px ${fonts.sans}`),
      document.fonts.load(`700 24px ${fonts.sans}`),
    ]);
  } catch {
    // Ignore font loading errors; Canvas will fall back cleanly.
  }
}

function loadCrossOriginImage(url: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const img = new window.Image();
    let settled = false;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), CARD_IMAGE_TIMEOUT_MS);

    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finish(img);
      } else {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = text.slice(0, mid).trimEnd() + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return text.slice(0, Math.max(1, lo)).trimEnd() + ellipsis;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const words = normalized.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (!current) {
      // Single very long word
      if (lines.length === maxLines - 1) {
        lines.push(truncateText(ctx, word, maxWidth));
        return lines;
      }
      lines.push(truncateText(ctx, word, maxWidth));
      continue;
    }

    if (lines.length === maxLines - 1) {
      const remaining = [current, ...words.slice(i)].join(' ');
      lines.push(truncateText(ctx, remaining, maxWidth));
      return lines;
    }

    lines.push(current);
    current = word;
  }

  if (current) {
    lines.push(truncateText(ctx, current, maxWidth));
  }

  return lines.slice(0, maxLines);
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fill: string,
): void {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx + radius, cy);
  ctx.lineTo(cx, cy + radius);
  ctx.lineTo(cx - radius, cy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: string,
): void {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawGoldHairline(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  alpha = 0.85,
): void {
  const grad = ctx.createLinearGradient(x1, y, x2, y);
  grad.addColorStop(0, 'rgba(182, 154, 98, 0)');
  grad.addColorStop(0.2, `rgba(182, 154, 98, ${0.45 * alpha})`);
  grad.addColorStop(0.5, `rgba(235, 209, 145, ${0.9 * alpha})`);
  grad.addColorStop(0.8, `rgba(182, 154, 98, ${0.45 * alpha})`);
  grad.addColorStop(1, 'rgba(182, 154, 98, 0)');
  ctx.save();
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawCrownEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();

  // Soft gold aura
  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 48);
  glow.addColorStop(0, 'rgba(235, 209, 145, 0.42)');
  glow.addColorStop(1, 'rgba(235, 209, 145, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 48, 0, Math.PI * 2);
  ctx.fill();

  // Circular gold medallion
  const coinGrad = ctx.createLinearGradient(cx - 28, cy - 28, cx + 28, cy + 28);
  coinGrad.addColorStop(0, '#F7E3AC');
  coinGrad.addColorStop(0.5, '#D4BA82');
  coinGrad.addColorStop(1, '#9A7C42');
  ctx.fillStyle = coinGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#FFF8E8';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Crown silhouette inside medallion
  ctx.fillStyle = '#172B27';
  ctx.beginPath();
  ctx.moveTo(cx - 14, cy + 10);
  ctx.lineTo(cx - 16, cy - 4);
  ctx.lineTo(cx - 6, cy + 2);
  ctx.lineTo(cx, cy - 11);
  ctx.lineTo(cx + 6, cy + 2);
  ctx.lineTo(cx + 16, cy - 4);
  ctx.lineTo(cx + 14, cy + 10);
  ctx.closePath();
  ctx.fill();

  // Crown base bar
  roundedRectPath(ctx, cx - 14, cy + 11, 28, 3.5, 1.5);
  ctx.fill();

  ctx.restore();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const srcRatio = img.naturalWidth / img.naturalHeight;
  const dstRatio = w / h;

  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (srcRatio > dstRatio) {
    sw = img.naturalHeight * dstRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / dstRatio;
    sy = (img.naturalHeight - sh) / 2;
  }

  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

/**
 * Renders the 1080x1350 LICK IT game results PNG onto a Canvas 2D surface and returns a Blob.
 */
export async function renderShareResultsImage(input: ShareResultsInput): Promise<Blob> {
  const model = buildShareResultsModel(input);
  const fonts = readLoadedFontFamilies();

  const cardImagePromise = model.bestClue
    ? loadCrossOriginImage(getCardUrls(model.bestClue.storytellerCardId).thumbnailUrl)
    : Promise.resolve(null);

  const [, cardImage] = await Promise.all([ensureFontsReady(fonts), cardImagePromise]);

  const canvas = document.createElement('canvas');
  canvas.width = SHARE_CARD_WIDTH;
  canvas.height = SHARE_CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context');
  }

  const W = SHARE_CARD_WIDTH;
  const H = SHARE_CARD_HEIGHT;

  // 1. Deep Enchanted Forest Background
  const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.16, 40, W * 0.5, H * 0.45, H * 0.85);
  bgGrad.addColorStop(0, '#233F37');
  bgGrad.addColorStop(0.45, '#152A25');
  bgGrad.addColorStop(1, '#091412');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient warm lantern halo near top and cool midnight glow near bottom
  const topGlow = ctx.createRadialGradient(W * 0.5, 190, 10, W * 0.5, 190, 440);
  topGlow.addColorStop(0, 'rgba(235, 209, 145, 0.14)');
  topGlow.addColorStop(1, 'rgba(235, 209, 145, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, W, 620);

  const bottomGlow = ctx.createRadialGradient(W * 0.5, H - 220, 10, W * 0.5, H - 220, 520);
  bottomGlow.addColorStop(0, 'rgba(78, 168, 152, 0.12)');
  bottomGlow.addColorStop(1, 'rgba(78, 168, 152, 0)');
  ctx.fillStyle = bottomGlow;
  ctx.fillRect(0, H - 680, W, 680);

  // Subtle starlight motes in the background margins
  const motes: Array<[number, number, number, number]> = [
    [118, 128, 3.2, 0.55],
    [962, 128, 3.2, 0.55],
    [152, 188, 2.0, 0.35],
    [928, 188, 2.0, 0.35],
    [88, 412, 2.2, 0.28],
    [992, 412, 2.2, 0.28],
    [96, 860, 2.4, 0.3],
    [984, 860, 2.4, 0.3],
    [122, 1218, 2.6, 0.45],
    [958, 1218, 2.6, 0.45],
  ];
  for (const [mx, my, mr, alpha] of motes) {
    ctx.save();
    ctx.fillStyle = `rgba(245, 206, 120, ${alpha})`;
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Double-Gilded Storybook Frame
  const frameGrad = ctx.createLinearGradient(36, 36, W - 36, H - 36);
  frameGrad.addColorStop(0, 'rgba(235, 209, 145, 0.82)');
  frameGrad.addColorStop(0.5, 'rgba(182, 154, 98, 0.55)');
  frameGrad.addColorStop(1, 'rgba(235, 209, 145, 0.82)');

  ctx.save();
  roundedRectPath(ctx, 34, 34, W - 68, H - 68, 30);
  ctx.strokeStyle = frameGrad;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  roundedRectPath(ctx, 48, 48, W - 96, H - 96, 22);
  ctx.strokeStyle = 'rgba(182, 154, 98, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  // Corner filigree stars
  drawFourPointStar(ctx, 74, 74, 8, 2.5, 'rgba(235, 209, 145, 0.78)');
  drawFourPointStar(ctx, W - 74, 74, 8, 2.5, 'rgba(235, 209, 145, 0.78)');
  drawFourPointStar(ctx, 74, H - 74, 8, 2.5, 'rgba(235, 209, 145, 0.78)');
  drawFourPointStar(ctx, W - 74, H - 74, 8, 2.5, 'rgba(235, 209, 145, 0.78)');

  // 3. Top Header: Kicker + LICK IT Title + Room Name
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Kicker with flanking hairlines
  drawGoldHairline(ctx, 180, 392, 92, 0.75);
  drawGoldHairline(ctx, 688, 900, 92, 0.75);
  drawDiamond(ctx, 404, 92, 4, '#EBD191');
  drawDiamond(ctx, 676, 92, 4, '#EBD191');

  ctx.font = `600 15px ${fonts.fantasy}`;
  ctx.fillStyle = '#D4BA82';
  ctx.fillText('THE FINAL CHAPTER', W / 2, 93);

  // Main LICK IT Title
  ctx.font = `700 66px ${fonts.fantasy}`;
  const titleGrad = ctx.createLinearGradient(0, 118, 0, 182);
  titleGrad.addColorStop(0, '#FFF6DA');
  titleGrad.addColorStop(0.55, '#EBD191');
  titleGrad.addColorStop(1, '#B69A62');
  ctx.shadowColor = 'rgba(4, 10, 14, 0.75)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = titleGrad;
  ctx.fillText('LICK IT', W / 2, 152);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Room Name
  ctx.font = `italic 500 26px ${fonts.display}`;
  ctx.fillStyle = 'rgba(240, 229, 207, 0.92)';
  const safeRoomName = truncateText(ctx, model.roomName, 760);
  ctx.fillText(safeRoomName, W / 2, 198);
  ctx.restore();

  // Layout coordinates adapt slightly if there is no Best Clue round
  const hasBestClue = model.bestClue !== null;
  const panelX = 82;
  const panelW = W - panelX * 2; // 916

  // 4. Winner Banner (Starlit Midnight Plaque)
  const winnerY = hasBestClue ? 224 : 252;
  const winnerH = 198;

  ctx.save();
  ctx.shadowColor = 'rgba(4, 10, 16, 0.58)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 12;
  roundedRectPath(ctx, panelX, winnerY, panelW, winnerH, 24);
  const winBg = ctx.createLinearGradient(panelX, winnerY, panelX, winnerY + winnerH);
  winBg.addColorStop(0, 'rgba(29, 41, 69, 0.94)');
  winBg.addColorStop(1, 'rgba(17, 26, 46, 0.96)');
  ctx.fillStyle = winBg;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Inner top radial gold highlight inside banner
  ctx.save();
  roundedRectPath(ctx, panelX, winnerY, panelW, winnerH, 24);
  ctx.clip();
  const bannerHalo = ctx.createRadialGradient(W / 2, winnerY + 24, 8, W / 2, winnerY + 24, 340);
  bannerHalo.addColorStop(0, 'rgba(235, 209, 145, 0.22)');
  bannerHalo.addColorStop(1, 'rgba(235, 209, 145, 0)');
  ctx.fillStyle = bannerHalo;
  ctx.fillRect(panelX, winnerY, panelW, winnerH);
  ctx.restore();

  roundedRectPath(ctx, panelX, winnerY, panelW, winnerH, 24);
  ctx.strokeStyle = 'rgba(235, 209, 145, 0.72)';
  ctx.lineWidth = 2;
  ctx.stroke();

  roundedRectPath(ctx, panelX + 7, winnerY + 7, panelW - 14, winnerH - 14, 18);
  ctx.strokeStyle = 'rgba(182, 154, 98, 0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Crown medallion sitting near top of winner banner
  drawCrownEmblem(ctx, W / 2, winnerY + 40);

  const isTie = model.winners.length > 1;
  const winnerLabel = isTie ? 'TIED FOR VICTORY' : 'CHAMPION';
  const winnerNamesText =
    model.winners.length === 0
      ? 'Tale Complete'
      : model.winners.length === 1
        ? model.winners[0]!.name
        : model.winners.length === 2
          ? `${model.winners[0]!.name} & ${model.winners[1]!.name}`
          : `${model.winners.slice(0, -1).map((w) => w.name).join(', ')} & ${model.winners[model.winners.length - 1]!.name}`;
  const winnerScore = model.winners[0]?.score ?? 0;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = `700 14px ${fonts.fantasy}`;
  ctx.fillStyle = '#EBD191';
  ctx.fillText(winnerLabel, W / 2, winnerY + 88);

  const nameFontSize = isTie ? 34 : 42;
  ctx.font = `700 ${nameFontSize}px ${fonts.display}`;
  ctx.fillStyle = '#FFF8E8';
  const fittedWinners = truncateText(ctx, winnerNamesText, panelW - 88);
  ctx.fillText(fittedWinners, W / 2, winnerY + 126);

  // Burgundy Wax-Seal Score Pill
  const scorePillText = `${winnerScore} pts`;
  ctx.font = `700 18px ${fonts.sans}`;
  const pillW = Math.max(116, ctx.measureText(scorePillText).width + 40);
  const pillH = 34;
  const pillX = W / 2 - pillW / 2;
  const pillY = winnerY + 150;

  roundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  const sealGrad = ctx.createLinearGradient(pillX, pillY, pillX, pillY + pillH);
  sealGrad.addColorStop(0, '#8D4955');
  sealGrad.addColorStop(1, '#582630');
  ctx.fillStyle = sealGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(235, 209, 145, 0.78)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#FFE8A6';
  ctx.fillText(scorePillText, W / 2, pillY + pillH / 2 + 0.5);
  ctx.restore();

  // 5. Final Standings (Antique Parchment Sheet, Top 6)
  const standingsY = winnerY + winnerH + 24;
  const rowCount = Math.max(1, model.standings.length);
  const rowHeight = 49;
  const rowGap = 7;
  const standingsHeaderH = 62;
  const standingsPadBottom = 20;
  const standingsH = hasBestClue
    ? Math.max(300, standingsHeaderH + rowCount * rowHeight + (rowCount - 1) * rowGap + standingsPadBottom)
    : standingsHeaderH + rowCount * (rowHeight + 8) + (rowCount - 1) * rowGap + 34;
  const actualRowHeight = hasBestClue ? rowHeight : rowHeight + 8;

  ctx.save();
  ctx.shadowColor = 'rgba(4, 10, 16, 0.55)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  roundedRectPath(ctx, panelX, standingsY, panelW, standingsH, 24);
  const parchGrad = ctx.createLinearGradient(panelX, standingsY, panelX + panelW, standingsY + standingsH);
  parchGrad.addColorStop(0, '#F7EEDC');
  parchGrad.addColorStop(0.55, '#F0E5CF');
  parchGrad.addColorStop(1, '#E5D5B7');
  ctx.fillStyle = parchGrad;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  roundedRectPath(ctx, panelX, standingsY, panelW, standingsH, 24);
  ctx.strokeStyle = '#B69A62';
  ctx.lineWidth = 2;
  ctx.stroke();

  roundedRectPath(ctx, panelX + 8, standingsY + 8, panelW - 16, standingsH - 16, 18);
  ctx.strokeStyle = 'rgba(182, 154, 98, 0.42)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Standings Header
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 18px ${fonts.fantasy}`;
  ctx.fillStyle = '#713D46';
  ctx.fillText('FINAL STANDINGS', panelX + 36, standingsY + 38);

  const countLabel =
    model.totalPlayers > MAX_STANDINGS_COUNT
      ? `TOP ${MAX_STANDINGS_COUNT} OF ${model.totalPlayers}`
      : `${model.totalPlayers} ${model.totalPlayers === 1 ? 'PLAYER' : 'PLAYERS'}`;
  ctx.textAlign = 'right';
  ctx.font = `700 13px ${fonts.sans}`;
  ctx.fillStyle = '#5F4D3E';
  ctx.fillText(countLabel, panelX + panelW - 36, standingsY + 38);
  ctx.restore();

  drawGoldHairline(ctx, panelX + 32, panelX + panelW - 32, standingsY + 58, 0.9);

  // Standings Rows
  const maxScore = Math.max(1, ...model.standings.map((s) => s.score));
  const listAreaH = standingsH - standingsHeaderH - standingsPadBottom;
  const contentRowsH = rowCount * actualRowHeight + (rowCount - 1) * rowGap;
  const rowsStartY = standingsY + standingsHeaderH + Math.max(0, (listAreaH - contentRowsH) / 2);

  model.standings.forEach((entry, idx) => {
    const ry = rowsStartY + idx * (actualRowHeight + rowGap);
    const rx = panelX + 30;
    const rw = panelW - 60;

    ctx.save();
    roundedRectPath(ctx, rx, ry, rw, actualRowHeight, 14);
    if (entry.isWinner) {
      ctx.fillStyle = 'rgba(235, 209, 145, 0.34)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(182, 154, 98, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(255, 251, 242, 0.72)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(182, 154, 98, 0.34)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const rowMidY = ry + actualRowHeight / 2;

    // Rank Medallion
    const badgeCx = rx + 28;
    ctx.beginPath();
    ctx.arc(badgeCx, rowMidY, 16, 0, Math.PI * 2);
    if (entry.isWinner) {
      ctx.fillStyle = '#713D46';
      ctx.fill();
      ctx.strokeStyle = '#EBD191';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#202A46';
      ctx.fill();
      ctx.strokeStyle = 'rgba(212, 186, 130, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 15px ${fonts.sans}`;
    ctx.fillStyle = entry.isWinner ? '#FFE8A6' : '#F0E5CF';
    ctx.fillText(String(entry.rank), badgeCx, rowMidY + 0.5);

    // Player Name
    ctx.textAlign = 'left';
    ctx.font = `${entry.isWinner ? 700 : 600} 22px ${fonts.sans}`;
    ctx.fillStyle = '#172B27';
    const safeName = truncateText(ctx, entry.name, 420);
    ctx.fillText(safeName, rx + 58, rowMidY + 0.5);

    // Subtle Gold Progress Track (right side before score)
    const barW = 200;
    const barH = 8;
    const barX = rx + rw - 118 - barW - 22;
    const barY = rowMidY - barH / 2;
    roundedRectPath(ctx, barX, barY, barW, barH, 4);
    ctx.fillStyle = 'rgba(182, 154, 98, 0.24)';
    ctx.fill();

    const fillW = Math.max(10, Math.round((Math.max(0, entry.score) / maxScore) * barW));
    roundedRectPath(ctx, barX, barY, fillW, barH, 4);
    const barGrad = ctx.createLinearGradient(barX, barY, barX + fillW, barY);
    if (entry.isWinner) {
      barGrad.addColorStop(0, '#9B7E43');
      barGrad.addColorStop(1, '#713D46');
    } else {
      barGrad.addColorStop(0, '#243D32');
      barGrad.addColorStop(1, '#4EA898');
    }
    ctx.fillStyle = barGrad;
    ctx.fill();

    // Score
    ctx.textAlign = 'right';
    ctx.font = `700 22px ${fonts.sans}`;
    ctx.fillStyle = entry.isWinner ? '#713D46' : '#2E221A';
    ctx.fillText(`${entry.score} pts`, rx + rw - 24, rowMidY + 0.5);

    ctx.restore();
  });

  // 6. Best Clue Showcase (Midnight Sanctuary Panel + Storyteller Card Thumbnail)
  if (model.bestClue) {
    const bestY = standingsY + standingsH + 24;
    const footerTopY = H - 102;
    const bestH = Math.max(250, Math.min(336, footerTopY - bestY - 16));

    ctx.save();
    ctx.shadowColor = 'rgba(4, 10, 16, 0.62)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;
    roundedRectPath(ctx, panelX, bestY, panelW, bestH, 24);
    const clueBg = ctx.createLinearGradient(panelX, bestY, panelX + panelW, bestY + bestH);
    clueBg.addColorStop(0, 'rgba(20, 32, 54, 0.92)');
    clueBg.addColorStop(1, 'rgba(16, 33, 31, 0.95)');
    ctx.fillStyle = clueBg;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    roundedRectPath(ctx, panelX, bestY, panelW, bestH, 24);
    ctx.strokeStyle = 'rgba(212, 186, 130, 0.62)';
    ctx.lineWidth = 2;
    ctx.stroke();

    roundedRectPath(ctx, panelX + 7, bestY + 7, panelW - 14, bestH - 14, 18);
    ctx.strokeStyle = 'rgba(182, 154, 98, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    let textLeftX = panelX + 42;
    let textMaxW = panelW - 84;

    // Draw storyteller card thumbnail if it loaded cleanly
    if (cardImage) {
      const cardPadY = 26;
      const cardH = bestH - cardPadY * 2;
      const cardW = Math.round((cardH * 2) / 3);
      const cardX = panelX + 30;
      const cardY = bestY + cardPadY;

      ctx.save();
      ctx.shadowColor = 'rgba(4, 10, 16, 0.72)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 8;
      roundedRectPath(ctx, cardX, cardY, cardW, cardH, 14);
      ctx.fillStyle = '#0D1B18';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.save();
      roundedRectPath(ctx, cardX, cardY, cardW, cardH, 14);
      ctx.clip();
      drawCoverImage(ctx, cardImage, cardX, cardY, cardW, cardH);
      ctx.restore();

      roundedRectPath(ctx, cardX, cardY, cardW, cardH, 14);
      ctx.strokeStyle = '#EBD191';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      roundedRectPath(ctx, cardX + 4, cardY + 4, cardW - 8, cardH - 8, 10);
      ctx.strokeStyle = 'rgba(248, 240, 223, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      textLeftX = cardX + cardW + 34;
      textMaxW = panelX + panelW - textLeftX - 34;
    }

    // Best Clue Metadata Pill + Chapter Tag
    ctx.save();
    const badgeY = bestY + 34;
    const badgeH = 30;
    const badgeW = 128;

    roundedRectPath(ctx, textLeftX, badgeY, badgeW, badgeH, 15);
    ctx.fillStyle = '#713D46';
    ctx.fill();
    ctx.strokeStyle = 'rgba(235, 209, 145, 0.75)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 13px ${fonts.fantasy}`;
    ctx.fillStyle = '#FFE8A6';
    ctx.fillText('BEST CLUE', textLeftX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

    ctx.textAlign = 'left';
    ctx.font = `600 14px ${fonts.fantasy}`;
    ctx.fillStyle = '#D4BA82';
    const subTag = model.bestClue.isSweetSpot
      ? `SWEET SPOT · CHAPTER ${model.bestClue.roundNumber}`
      : `CHAPTER ${model.bestClue.roundNumber}`;
    ctx.fillText(subTag, textLeftX + badgeW + 16, badgeY + badgeH / 2 + 0.5);

    // Clue Quote Text (auto-sized for readability)
    const quotedClue = `“${model.bestClue.clue}”`;
    let quoteFontSize = quotedClue.length > 68 ? 28 : quotedClue.length > 42 ? 32 : 36;
    ctx.font = `italic 600 ${quoteFontSize}px ${fonts.display}`;
    let lines = wrapText(ctx, quotedClue, textMaxW, 3);
    if (lines.length === 3 && quoteFontSize > 28) {
      quoteFontSize = 28;
      ctx.font = `italic 600 ${quoteFontSize}px ${fonts.display}`;
      lines = wrapText(ctx, quotedClue, textMaxW, 3);
    }

    const lineHeight = Math.round(quoteFontSize * 1.32);
    const quoteAreaTop = badgeY + badgeH + 22;
    const quoteAreaBottom = bestY + bestH - 64;
    const quoteBlockH = lines.length * lineHeight;
    const quoteStartY =
      quoteAreaTop + Math.max(0, (quoteAreaBottom - quoteAreaTop - quoteBlockH) / 2) + lineHeight / 2;

    ctx.fillStyle = '#FFF8E8';
    lines.forEach((line, i) => {
      ctx.fillText(line, textLeftX, quoteStartY + i * lineHeight);
    });

    // Hairline + Storyteller Attribution
    const attrY = bestY + bestH - 36;
    drawGoldHairline(ctx, textLeftX, textLeftX + Math.min(220, textMaxW), attrY - 22, 0.65);

    ctx.font = `500 19px ${fonts.sans}`;
    ctx.fillStyle = '#D8C5A5';
    const prefix = 'Whispered by ';
    ctx.fillText(prefix, textLeftX, attrY);
    const prefixW = ctx.measureText(prefix).width;

    ctx.font = `700 20px ${fonts.display}`;
    ctx.fillStyle = '#EBD191';
    const safeStoryteller = truncateText(ctx, model.bestClue.storytellerName, textMaxW - prefixW);
    ctx.fillText(safeStoryteller, textLeftX + prefixW, attrY);
    ctx.restore();
  }

  // 7. Footer: lick-it.vercel.app
  const footerY = H - 76;
  drawGoldHairline(ctx, 130, 370, footerY, 0.72);
  drawGoldHairline(ctx, W - 370, W - 130, footerY, 0.72);
  drawDiamond(ctx, 386, footerY, 4, '#EBD191');
  drawDiamond(ctx, W - 386, footerY, 4, '#EBD191');

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 20px ${fonts.sans}`;
  ctx.fillStyle = '#EBD191';
  ctx.fillText(SHARE_CARD_FOOTER_DOMAIN, W / 2, footerY + 1);
  ctx.restore();

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Failed to encode results image'));
      }
    }, 'image/png');
  });
}

export type ShareResultsOutcome = 'shared' | 'downloaded' | 'cancelled';

function buildShareText(model: ShareResultsModel): string {
  const winnerText =
    model.winners.length === 0
      ? 'We just finished a game of LICK IT!'
      : model.winners.length === 1
        ? `${model.winners[0]!.name} won in ${model.roomName} with ${model.winners[0]!.score} pts!`
        : `${model.winners.map((w) => w.name).join(' & ')} tied for victory in ${model.roomName} (${model.winners[0]!.score} pts)!`;
  return `${winnerText} Play at https://${SHARE_CARD_FOOTER_DOMAIN}`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: unknown }).name === 'AbortError';
}

export interface ShareOrDownloadDeps {
  renderImage?: (input: ShareResultsInput) => Promise<Blob>;
  download?: (blob: Blob, filename: string) => void;
}

/**
 * Generates the 1080x1350 PNG and shares it via the Web Share API when file sharing
 * is supported, falling back to a direct PNG download on any non-AbortError failure.
 * Returns `'cancelled'` silently when the user dismisses the native share sheet (`AbortError`).
 */
export async function shareOrDownloadGameResults(
  input: ShareResultsInput,
  deps: ShareOrDownloadDeps = {},
): Promise<ShareResultsOutcome> {
  const model = buildShareResultsModel(input);
  const render = deps.renderImage ?? renderShareResultsImage;
  const download = deps.download ?? downloadBlob;
  const blob = await render(input);

  const supportsFileShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof File === 'function';

  if (supportsFileShare) {
    const file = new File([blob], SHARE_CARD_FILENAME, { type: 'image/png' });
    let canShareFiles = false;
    try {
      canShareFiles = navigator.canShare({ files: [file] });
    } catch {
      canShareFiles = false;
    }

    if (canShareFiles) {
      try {
        await navigator.share({
          files: [file],
          title: `LICK IT — ${model.roomName}`,
          text: buildShareText(model),
        });
        return 'shared';
      } catch (err) {
        if (isAbortError(err)) {
          return 'cancelled';
        }
        // Any non-user-cancellation share error falls through to direct PNG download.
      }
    }
  }

  download(blob, SHARE_CARD_FILENAME);
  return 'downloaded';
}
