import { clamp01 } from '../../engine/guideChoreography';

export type GuideMiniTab = 'home' | 'map' | 'report' | 'lab';

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

/**
 * Draws the sunlit two-shades-lighter Caramel-Terracotta-Sand canvas backdrop
 * with gentle breathing orbs and soft coordinate grid dots.
 */
export function drawStageBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: number,
  elapsedSec: number
): void {
  const baseGrad = ctx.createLinearGradient(0, 0, w, h);
  baseGrad.addColorStop(0, '#6B4A3B');
  baseGrad.addColorStop(0.5, '#54382B');
  baseGrad.addColorStop(1, '#7A5948');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  const orb1X = w * (0.18 + Math.sin(elapsedSec * 0.36 + p * 4) * 0.08);
  const orb1Y = h * (0.20 + Math.cos(elapsedSec * 0.3 + p * 3) * 0.08);
  const g1 = ctx.createRadialGradient(orb1X, orb1Y, 12, orb1X, orb1Y, w * 0.62);
  g1.addColorStop(0, 'rgba(244, 230, 210, 0.36)');
  g1.addColorStop(0.45, 'rgba(225, 212, 194, 0.18)');
  g1.addColorStop(1, 'rgba(107, 74, 59, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  const orb2X = w * (0.82 + Math.cos(elapsedSec * 0.32 - p * 3.5) * 0.08);
  const orb2Y = h * (0.78 + Math.sin(elapsedSec * 0.28 + p * 2.5) * 0.08);
  const g2 = ctx.createRadialGradient(orb2X, orb2Y, 12, orb2X, orb2Y, w * 0.56);
  g2.addColorStop(0, 'rgba(244, 230, 210, 0.28)');
  g2.addColorStop(0.5, 'rgba(190, 181, 169, 0.14)');
  g2.addColorStop(1, 'rgba(84, 56, 43, 0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);

  // Subtle coordinate dot grid
  const gridStep = 28;
  const offsetX = (elapsedSec * 5) % gridStep;
  const offsetY = (elapsedSec * 3) % gridStep;
  ctx.fillStyle = 'rgba(255, 248, 238, 0.16)';
  for (let gx = -gridStep + offsetX; gx < w + gridStep; gx += gridStep) {
    for (let gy = -gridStep + offsetY; gy < h + gridStep; gy += gridStep) {
      ctx.fillRect(gx, gy, 1.3, 1.3);
    }
  }
}

/**
 * Returns exact top-nav tab center coordinates so cursor glides directly onto real tab targets.
 */
export function getMiniTabCenters(w: number): Record<GuideMiniTab, { x: number; y: number }> {
  const startX = w * 0.39;
  const gap = 64;
  const y = 30;
  return {
    home: { x: startX, y },
    map: { x: startX + gap, y },
    report: { x: startX + gap * 2, y },
    lab: { x: startX + gap * 3, y },
  };
}

/**
 * Draws the miniature Meridian browser top bar so viewers always know which area of the app is shown.
 */
export function drawMiniAppTopBar(
  ctx: CanvasRenderingContext2D,
  w: number,
  activeTab: GuideMiniTab,
  statusText: string,
  safeMode = false
): void {
  const padX = 18;
  const barY = 12;
  const barH = 36;

  ctx.save();
  ctx.fillStyle = 'rgba(42, 26, 18, 0.90)';
  ctx.strokeStyle = safeMode ? 'rgba(252, 211, 77, 0.78)' : 'rgba(244, 230, 210, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(padX, barY, w - padX * 2, barH, 10);
  ctx.fill();
  ctx.stroke();

  // Brand lockup left
  ctx.fillStyle = '#6E473B';
  ctx.strokeStyle = 'rgba(255, 248, 238, 0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(padX + 10, barY + 8, 20, 20, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 10px "Bricolage Grotesque", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('M', padX + 20, barY + 18.5);

  ctx.textAlign = 'left';
  ctx.font = '700 12px "Bricolage Grotesque", sans-serif';
  ctx.fillStyle = '#FFF9F0';
  ctx.fillText('Meridian', padX + 38, barY + 18.5);

  // Center navigation tabs matching the real app (Home · Map · Report · Lab)
  const tabs: { id: GuideMiniTab; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'map', label: 'Map' },
    { id: 'report', label: 'Report' },
    { id: 'lab', label: 'Lab' },
  ];
  const centers = getMiniTabCenters(w);

  for (const tab of tabs) {
    const pos = centers[tab.id];
    const isActive = tab.id === activeTab;
    ctx.font = isActive
      ? '700 11px "Plus Jakarta Sans", sans-serif'
      : '500 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = isActive ? '#FFF9F0' : 'rgba(244, 230, 210, 0.62)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tab.label, pos.x, barY + 18);

    if (isActive) {
      ctx.strokeStyle = '#FFF9F0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pos.x - 16, barY + barH - 5);
      ctx.lineTo(pos.x + 16, barY + barH - 5);
      ctx.stroke();
    }
  }

  // Right status text (unboxed clean metadata)
  ctx.textAlign = 'right';
  ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = safeMode ? '#FDE68A' : 'rgba(244, 230, 210, 0.86)';
  ctx.fillText(statusText, w - padX - 14, barY + 18.5);

  ctx.restore();
}

/**
 * Draws a crisp tactile floating file card (with folded paper corner and subtle shadow)
 * carried by the cursor as it drags & drops files into Home, Report, or Lab.
 */
export function drawFloatingFileCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  fileName: string,
  subtitle: string,
  formatBadge: string,
  tiltRad: number,
  scale: number,
  alpha: number
): void {
  if (alpha <= 0.02 || scale <= 0.05) return;

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);
  ctx.translate(x, y);
  ctx.rotate(tiltRad);
  ctx.scale(scale, scale);

  const cardW = 180;
  const cardH = 54;
  const rx = -cardW * 0.25;
  const ry = -cardH * 0.15;

  ctx.shadowColor = 'rgba(24, 14, 7, 0.52)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;

  // Warm parchment paper surface
  ctx.fillStyle = '#FFF9F0';
  ctx.strokeStyle = '#A78D78';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(rx, ry, cardW, cardH, 10);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Document icon block on left
  ctx.fillStyle = '#4A2E23';
  ctx.beginPath();
  ctx.roundRect(rx + 10, ry + 10, 34, 34, 7);
  ctx.fill();

  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 8.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(formatBadge, rx + 27, ry + 27.5);

  // File name & subtitle
  ctx.textAlign = 'left';
  ctx.fillStyle = '#291C0E';
  ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(fileName, rx + 52, ry + 21);

  ctx.fillStyle = '#6E5A4C';
  ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(subtitle, rx + 52, ry + 36);

  ctx.restore();
}

/**
 * Draws an expanding confirmation ring when a file is dropped into an area.
 */
export function drawDropRipple(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  t: number,
  color = '255, 248, 238'
): void {
  const u = clamp01(t);
  if (u <= 0 || u >= 1) return;
  ctx.save();
  for (let i = 0; i < 2; i++) {
    const wave = clamp01(u - i * 0.16);
    if (wave <= 0) continue;
    const radius = 18 + wave * 92;
    ctx.beginPath();
    ctx.strokeStyle = `rgba(${color}, ${(1 - wave) * 0.72})`;
    ctx.lineWidth = 2.4 - wave * 1.4;
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws a sleek bottom callout bar anchored cleanly inside the stage.
 */
export function drawStageCaptionPill(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string,
  tone: 'espresso' | 'amber' | 'emerald',
  alpha: number
): void {
  if (!text || alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = clamp01(alpha);
  ctx.font = '600 11.5px "Plus Jakarta Sans", sans-serif';
  const cw = Math.min(w - 36, ctx.measureText(text).width + 30);
  const cx = (w - cw) / 2;
  const cy = h - 38;

  const fill =
    tone === 'amber'
      ? 'rgba(146, 64, 14, 0.95)'
      : tone === 'emerald'
      ? 'rgba(6, 78, 59, 0.94)'
      : 'rgba(42, 26, 18, 0.94)';
  const stroke =
    tone === 'amber'
      ? '#FCD34D'
      : tone === 'emerald'
      ? '#6EE7B7'
      : 'rgba(244, 230, 210, 0.52)';
  const textColor =
    tone === 'amber' ? '#FEF3C7' : tone === 'emerald' ? '#ECFDF5' : '#FFF9F0';

  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.roundRect(cx, cy, cw, 28, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, cy + 14.5);
  ctx.restore();
}

/**
 * Draws the smooth gliding glass cursor pointer with click ripple.
 */
export function drawGlassCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  clickPulse: number,
  opacity: number,
  grabbing = false
): void {
  if (opacity <= 0.02) return;

  ctx.save();
  ctx.globalAlpha = clamp01(opacity);

  if (clickPulse > 0.01) {
    const rippleR = 8 + (1 - clickPulse) * 28;
    ctx.beginPath();
    ctx.strokeStyle = `rgba(255, 249, 238, ${clickPulse * 0.92})`;
    ctx.lineWidth = 2.2;
    ctx.arc(x, y, rippleR, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.translate(x, y);
  if (grabbing) {
    ctx.scale(0.92, 0.92);
  }
  ctx.shadowColor = 'rgba(22, 12, 6, 0.56)';
  ctx.shadowBlur = 9;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 19);
  ctx.lineTo(5.8, 14.8);
  ctx.lineTo(10, 22);
  ctx.lineTo(13, 20.4);
  ctx.lineTo(8.8, 12.8);
  ctx.lineTo(15.2, 12);
  ctx.closePath();
  ctx.fillStyle = '#FFF9F0';
  ctx.strokeStyle = '#291C0E';
  ctx.lineWidth = 1.6;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
