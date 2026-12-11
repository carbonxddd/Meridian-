import {
  clamp01,
  cubicBezierPoint,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  segmentProgress,
} from '../../engine/guideChoreography';
import {
  drawDropRipple,
  drawFloatingFileCard,
  drawMiniAppTopBar,
  drawStageCaptionPill,
  getMiniTabCenters,
  lerp,
} from './guideScenePrimitives';

export interface GuideNodeSpec {
  id: string;
  label: string;
  badge: string;
  /** Fractional coordinates inside the map canvas sub-rectangle */
  rx: number;
  ry: number;
  appearAt: number;
  fill: string;
  ring: string;
  onRiskPath: boolean;
  removedInSafeCut: boolean;
}

interface GuideEdgeSpec {
  from: string;
  to: string;
  appearAt: number;
  curve: number;
  onRiskPath: boolean;
  removedInSafeCut: boolean;
}

// 2-shades-darker circles (#3D2419–#881337) for crisp legibility on the sunlit caramel stage
export const MAP_DEMO_NODES: GuideNodeSpec[] = [
  {
    id: 'app',
    label: 'northstar-storefront',
    badge: 'APP',
    rx: 0.22,
    ry: 0.45,
    appearAt: 0.18,
    fill: '#382015',
    ring: '#FFF9F0',
    onRiskPath: true,
    removedInSafeCut: false,
  },
  {
    id: 'checkout',
    label: 'checkout-kit',
    badge: 'LIB',
    rx: 0.44,
    ry: 0.24,
    appearAt: 0.20,
    fill: '#5D3C2E',
    ring: '#F4E6D2',
    onRiskPath: true,
    removedInSafeCut: false,
  },
  {
    id: 'crypto',
    label: 'shared-crypto',
    badge: 'HUB',
    rx: 0.36,
    ry: 0.74,
    appearAt: 0.22,
    fill: '#4D2F23',
    ring: '#E1D4C2',
    onRiskPath: false,
    removedInSafeCut: false,
  },
  {
    id: 'invoice',
    label: 'invoice-builder',
    badge: 'LIB',
    rx: 0.65,
    ry: 0.34,
    appearAt: 0.24,
    fill: '#5D3C2E',
    ring: '#F4E6D2',
    onRiskPath: true,
    removedInSafeCut: false,
  },
  {
    id: 'layout',
    label: 'document-layout',
    badge: 'CUT',
    rx: 0.69,
    ry: 0.66,
    appearAt: 0.255,
    fill: '#6E473B',
    ring: '#FDE68A',
    onRiskPath: true,
    removedInSafeCut: true,
  },
  {
    id: 'pdf',
    label: 'legacy-pdf-core (GPL)',
    badge: 'RISK',
    rx: 0.87,
    ry: 0.50,
    appearAt: 0.27,
    fill: '#881337',
    ring: '#FECACA',
    onRiskPath: true,
    removedInSafeCut: true,
  },
  {
    id: 'lodash',
    label: 'lodash (2 versions)',
    badge: 'DUP',
    rx: 0.17,
    ry: 0.77,
    appearAt: 0.23,
    fill: '#593729',
    ring: '#FCD34D',
    onRiskPath: false,
    removedInSafeCut: false,
  },
];

const MAP_DEMO_EDGES: GuideEdgeSpec[] = [
  { from: 'app', to: 'checkout', appearAt: 0.205, curve: -18, onRiskPath: true, removedInSafeCut: false },
  { from: 'app', to: 'crypto', appearAt: 0.225, curve: 18, onRiskPath: false, removedInSafeCut: false },
  { from: 'app', to: 'lodash', appearAt: 0.235, curve: -10, onRiskPath: false, removedInSafeCut: false },
  { from: 'checkout', to: 'invoice', appearAt: 0.245, curve: -14, onRiskPath: true, removedInSafeCut: false },
  { from: 'checkout', to: 'crypto', appearAt: 0.25, curve: 14, onRiskPath: false, removedInSafeCut: false },
  { from: 'invoice', to: 'layout', appearAt: 0.26, curve: 12, onRiskPath: true, removedInSafeCut: true },
  { from: 'layout', to: 'pdf', appearAt: 0.275, curve: -12, onRiskPath: true, removedInSafeCut: true },
];

/** Layout geometry helpers shared by renderers and cursor choreography */
export function getSceneAnchors(w: number, h: number) {
  const padX = 18;
  const contentTop = 58;
  const contentH = h - contentTop - 16;

  // Home drop box center
  const homeDropCenter = { x: w * 0.72, y: contentTop + contentH * 0.34 };

  // Map canvas box (left 61%) + right drawer (36%)
  const mapTop = contentTop + 36;
  const mapH = h - mapTop - 18;
  const mapX = padX;
  const mapW = Math.floor((w - padX * 2) * 0.61);
  const drawerX = mapX + mapW + 12;
  const drawerW = w - padX - drawerX;

  // Report left drop box & right Ask button
  const reportLeftDrop = { x: padX + (w - padX * 2) * 0.24, y: contentTop + 148 };
  const reportAskPill = { x: padX + (w - padX * 2) * 0.61, y: contentTop + 178 };
  const reportDownloadBtn = { x: w - padX - 118, y: contentTop + 18 };

  // Lab left drop zone & preset button
  const labDropCenter = { x: padX + (w - padX * 2) * 0.24, y: contentTop + 92 };
  const labPresetBtn = { x: padX + (w - padX * 2) * 0.66, y: contentTop + 78 };

  return {
    padX,
    contentTop,
    contentH,
    homeDropCenter,
    mapX,
    mapY: mapTop,
    mapW,
    mapH,
    drawerX,
    drawerY: mapTop,
    drawerW,
    drawerH: mapH,
    reportLeftDrop,
    reportAskPill,
    reportDownloadBtn,
    labDropCenter,
    labPresetBtn,
    mapNodePos: (id: string, dragOffset = { x: 0, y: 0 }) => {
      const node = MAP_DEMO_NODES.find((n) => n.id === id) ?? MAP_DEMO_NODES[0];
      return {
        x: mapX + node.rx * mapW + dragOffset.x,
        y: mapTop + node.ry * mapH + dragOffset.y,
      };
    },
    riskCard1Click: { x: drawerX + drawerW * 0.45, y: mapTop + 82 },
    testCutButton: { x: drawerX + 76, y: mapTop + 126 },
    undoSafelyButton: { x: w - padX - 54, y: contentTop + 14 },
  };
}

/**
 * ACT 1 (0.00 -> 0.17): Home Screen — Dragging & dropping a real lockfile onto the Home drop box.
 */
export function renderHomeDropScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: number,
  elapsedSec: number,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  const a = getSceneAnchors(w, h);
  const padX = a.padX;
  const heroY = a.contentTop;
  const heroH = Math.min(206, a.contentH * 0.64);
  const heroW = w - padX * 2;

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);

  drawMiniAppTopBar(ctx, w, 'home', p >= 0.135 ? '14 libraries mapped · 0 bytes uploaded' : 'Private local workspace');

  // Main Hero Surface
  const heroGrad = ctx.createLinearGradient(padX, heroY, padX + heroW, heroY + heroH);
  heroGrad.addColorStop(0, 'rgba(46, 28, 19, 0.94)');
  heroGrad.addColorStop(1, 'rgba(72, 46, 34, 0.92)');
  ctx.fillStyle = heroGrad;
  ctx.strokeStyle = 'rgba(244, 230, 210, 0.34)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.roundRect(padX, heroY, heroW, heroH, 14);
  ctx.fill();
  ctx.stroke();

  // Left hero copy
  const textX = padX + 24;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(225, 212, 194, 0.85)';
  ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Meridian · Private Project X-Ray powered by Relate', textX, heroY + 20);

  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 20px "Bricolage Grotesque", sans-serif';
  ctx.fillText('Check your project for', textX, heroY + 42);
  ctx.fillText('hidden risks in one second.', textX, heroY + 67);

  ctx.fillStyle = 'rgba(244, 230, 210, 0.82)';
  ctx.font = '400 11px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Drop any lockfile — npm, Yarn, pnpm, Python, or Rust.', textX, heroY + 102);
  ctx.fillText('Scanned 100% inside your browser with zero uploads.', textX, heroY + 118);

  // Two clean hero buttons
  ctx.fillStyle = '#FFF8EE';
  ctx.beginPath();
  ctx.roundRect(textX, heroY + 148, 92, 30, 8);
  ctx.fill();
  ctx.fillStyle = '#291C0E';
  ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Open Map →', textX + 46, heroY + 163);

  ctx.fillStyle = 'rgba(255, 248, 238, 0.14)';
  ctx.strokeStyle = 'rgba(244, 230, 210, 0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(textX + 102, heroY + 148, 128, 30, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFF9F0';
  ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Try Sample Storefront', textX + 166, heroY + 163);

  // Right Drop Box
  const dropX = padX + heroW * 0.54;
  const dropY = heroY + 18;
  const dropW = heroW * 0.43;
  const dropH = heroH - 36;

  const isHoveringDrop = p >= 0.068 && p < 0.098;
  const hasDropped = p >= 0.095;
  const scanT = easeOutCubic(segmentProgress(p, 0.098, 0.135));
  const scanDone = p >= 0.135;

  ctx.save();
  ctx.fillStyle = scanDone
    ? 'rgba(6, 78, 59, 0.34)'
    : isHoveringDrop
    ? 'rgba(244, 230, 210, 0.22)'
    : 'rgba(26, 16, 10, 0.52)';
  ctx.strokeStyle = scanDone
    ? '#6EE7B7'
    : isHoveringDrop
    ? '#FFF9F0'
    : 'rgba(244, 230, 210, 0.45)';
  ctx.lineWidth = isHoveringDrop ? 2.2 : 1.5;
  if (!scanDone) {
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = isHoveringDrop ? -elapsedSec * 22 : 0;
  }
  ctx.beginPath();
  ctx.roundRect(dropX, dropY, dropW, dropH, 12);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  const dropCx = dropX + dropW / 2;
  const dropCy = dropY + dropH / 2;

  if (!hasDropped) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isHoveringDrop ? '#FFF9F0' : '#F4E6D2';
    ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      isHoveringDrop ? 'Release to scan privately!' : 'Drop a project file here',
      dropCx,
      isHoveringDrop ? dropCy - 34 : dropCy - 18
    );

    if (!isHoveringDrop) {
      ctx.fillStyle = 'rgba(225, 212, 194, 0.85)';
      ctx.font = '400 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('npm, Yarn, pnpm, Python, Rust, or text list', dropCx, dropCy + 2);

      ctx.fillStyle = '#FFF8EE';
      ctx.beginPath();
      ctx.roundRect(dropCx - 50, dropCy + 20, 100, 26, 7);
      ctx.fill();
      ctx.fillStyle = '#291C0E';
      ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Choose File', dropCx, dropCy + 33);
    } else {
      ctx.fillStyle = 'rgba(255, 248, 238, 0.78)';
      ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('0 bytes uploaded · runs inside your browser', dropCx, dropCy + 42);
    }
  } else if (!scanDone) {
    // Instant local scan sweep bar
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '700 12.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Scanning package-lock.json locally…', dropCx, dropCy - 18);

    const barW = dropW - 56;
    const bx = dropCx - barW / 2;
    const by = dropCy + 2;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.16)';
    ctx.beginPath();
    ctx.roundRect(bx, by, barW, 10, 5);
    ctx.fill();

    ctx.fillStyle = '#FFF8EE';
    ctx.beginPath();
    ctx.roundRect(bx, by, Math.max(10, barW * scanT), 10, 5);
    ctx.fill();

    ctx.fillStyle = '#E1D4C2';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillText(`${Math.round(scanT * 100)}% · 0 bytes uploaded`, dropCx, dropCy + 28);
  } else {
    // Scan complete card showing exactly what you get immediately!
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#A7F3D0';
    ctx.font = '700 12.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('✓ Project Mapped Privately!', dropCx, dropCy - 26);

    ctx.fillStyle = '#FFF9F0';
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('14 libraries · 19 links discovered', dropCx, dropCy - 4);

    ctx.fillStyle = '#FECACA';
    ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('1 hidden strict license caught 4 layers deep', dropCx, dropCy + 18);

    ctx.fillStyle = 'rgba(244, 230, 210, 0.85)';
    ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Opening interactive Project Map…', dropCx, dropCy + 40);
  }
  ctx.restore();

  // Drop confirmation ripple
  if (p >= 0.095 && p <= 0.135) {
    drawDropRipple(ctx, dropCx, dropCy, segmentProgress(p, 0.095, 0.132), '255, 248, 238');
  }

  // Bottom 3 clean workspace preview cards
  const cardsY = heroY + heroH + 14;
  const cardH = Math.max(62, h - cardsY - 46);
  const gap = 12;
  const cardW = (heroW - gap * 2) / 3;
  const cards = [
    { title: 'Project Map', desc: 'Interactive graph, Risk Findings, and Safe Test undo.' },
    { title: 'Health Report', desc: 'Drop files, ask plain-English questions, download report.' },
    { title: 'Query Lab', desc: 'Run saved Relate checks and export map backups.' },
  ];

  for (let i = 0; i < cards.length; i++) {
    const cx = padX + i * (cardW + gap);
    ctx.fillStyle = 'rgba(42, 26, 18, 0.72)';
    ctx.strokeStyle = 'rgba(244, 230, 210, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cx, cardsY, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(cards[i].title, cx + 14, cardsY + 12);

    ctx.fillStyle = 'rgba(225, 212, 194, 0.82)';
    ctx.font = '400 10px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(cards[i].desc, cx + 14, cardsY + 32, cardW - 28);
  }

  // Floating dragged file card carried onto Home drop zone (0.015 -> 0.098)
  if (p < 0.105) {
    const dragT = easeInOutCubic(segmentProgress(p, 0.025, 0.095));
    const pt = cubicBezierPoint(
      dragT,
      { x: w * 0.14, y: h * 0.86 },
      { x: w * 0.34, y: h * 0.62 },
      { x: w * 0.56, y: h * 0.24 },
      { x: dropCx, y: dropCy }
    );
    const fadeIn = segmentProgress(p, 0.01, 0.03);
    const dropShrink = 1 - segmentProgress(p, 0.095, 0.105);
    drawFloatingFileCard(
      ctx,
      pt.x + 12,
      pt.y + 8,
      'package-lock.json',
      '14 libraries · local project',
      'NPM',
      lerp(-0.08, 0.03, dragT),
      lerp(1, 0.6, 1 - dropShrink),
      fadeIn * dropShrink
    );
  }

  drawStageCaptionPill(
    ctx,
    w,
    h,
    scanDone
      ? 'Zero uploads · 14 libraries mapped & 1 strict license spotted instantly'
      : 'Step 1 · Drag any lockfile onto Home (or click Try Sample Storefront)',
    scanDone ? 'emerald' : 'espresso',
    alpha
  );

  ctx.restore();
}

/**
 * ACTS 2, 3, & 4 (0.17 -> 0.68): Live Project Map, Dragging Circles, Risk Findings,
 * Multi-Hop Trace, Library Inspector, and Reversible Safe Test + Undo.
 */
export function renderMapWorkspaceScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: number,
  elapsedSec: number,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  const a = getSceneAnchors(w, h);

  // Act state curves
  const dragT =
    easeInOutCubic(segmentProgress(p, 0.295, 0.318)) *
    (1 - easeInOutCubic(segmentProgress(p, 0.324, 0.34)));
  const pathTraceOn =
    easeInOutCubic(segmentProgress(p, 0.388, 0.412)) *
    (1 - easeInOutCubic(segmentProgress(p, 0.535, 0.555)));
  const inspectorOpen =
    easeInOutCubic(segmentProgress(p, 0.462, 0.482)) *
    (1 - easeInOutCubic(segmentProgress(p, 0.515, 0.532)));
  const safeCutActive =
    easeInOutCubic(segmentProgress(p, 0.555, 0.578)) *
    (1 - easeInOutCubic(segmentProgress(p, 0.648, 0.665)));
  const justUndid =
    easeInOutCubic(segmentProgress(p, 0.648, 0.66)) *
    (1 - easeInOutCubic(segmentProgress(p, 0.672, 0.685)));

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);

  drawMiniAppTopBar(
    ctx,
    w,
    'map',
    safeCutActive > 0.3
      ? 'Safe Test Active · 0 strict licenses'
      : '14 libraries · 19 links · 1 strict license',
    safeCutActive > 0.3
  );

  // Compact Map Toolbar row
  const barY = a.contentTop;
  const barH = 28;
  ctx.fillStyle = safeCutActive > 0.3 ? 'rgba(146, 64, 14, 0.88)' : 'rgba(42, 26, 18, 0.84)';
  ctx.strokeStyle = safeCutActive > 0.3 ? '#FCD34D' : 'rgba(244, 230, 210, 0.3)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(a.padX, barY, w - a.padX * 2, barH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (safeCutActive > 0.3) {
    ctx.fillStyle = '#FEF3C7';
    ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      'Safe Test Active — Removed document-layout · Strict licenses dropped 1 → 0!',
      a.padX + 12,
      barY + barH / 2
    );

    // Keep Change + Undo Safely buttons flush-right inside toolbar
    const undoX = w - a.padX - 98;
    ctx.fillStyle = '#FFF8EE';
    ctx.beginPath();
    ctx.roundRect(undoX, barY + 4, 88, 20, 5);
    ctx.fill();
    ctx.fillStyle = '#291C0E';
    ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Undo Safely', undoX + 44, barY + barH / 2);

    ctx.fillStyle = 'rgba(255, 248, 238, 0.16)';
    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(undoX - 90, barY + 4, 84, 20, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FEF3C7';
    ctx.fillText('Keep Change', undoX - 48, barY + barH / 2);
  } else {
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('14 libraries · 19 links', a.padX + 12, barY + barH / 2);

    ctx.fillStyle = '#FCA5A5';
    ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('· 1 strict license', a.padX + 122, barY + barH / 2);

    const actions = ['Load File', '+ Add', 'Safe Test', 'Clear'];
    let rx = w - a.padX - 10;
    for (let i = actions.length - 1; i >= 0; i--) {
      const lbl = actions[i];
      const bw = lbl === 'Load File' || lbl === 'Safe Test' ? 66 : 48;
      rx -= bw;
      ctx.fillStyle = i === 0 ? '#6E473B' : 'rgba(255, 248, 238, 0.12)';
      ctx.strokeStyle = 'rgba(244, 230, 210, 0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(rx, barY + 4, bw, 20, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFF9F0';
      ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, rx + bw / 2, barY + barH / 2);
      rx -= 6;
    }
  }

  // Left Graph Canvas Frame
  ctx.fillStyle = 'rgba(46, 29, 20, 0.45)';
  ctx.strokeStyle = safeCutActive > 0.25 ? '#FCD34D' : 'rgba(244, 230, 210, 0.34)';
  ctx.lineWidth = safeCutActive > 0.25 ? 2 : 1.15;
  if (safeCutActive > 0.25) {
    ctx.setLineDash([7, 5]);
    ctx.lineDashOffset = -elapsedSec * 24;
  }
  ctx.beginPath();
  ctx.roundRect(a.mapX, a.mapY, a.mapW, a.mapH, 12);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  // Compute node screen coordinates (including interactive drag on shared-crypto in Act 2!)
  const nodeCoords = new Map<string, { x: number; y: number; scale: number; spec: GuideNodeSpec }>();
  for (let i = 0; i < MAP_DEMO_NODES.length; i++) {
    const spec = MAP_DEMO_NODES[i];
    const appearT = segmentProgress(p, spec.appearAt, spec.appearAt + 0.035);
    if (appearT <= 0) continue;
    const scale = easeOutBack(appearT);
    const dragOffset =
      spec.id === 'crypto' ? { x: -34 * dragT, y: -22 * dragT } : { x: 0, y: 0 };
    const floatX = Math.sin(elapsedSec * 1.1 + i * 1.3) * 2.5;
    const floatY = Math.cos(elapsedSec * 0.9 + i * 1.7) * 2.5;
    const base = a.mapNodePos(spec.id, dragOffset);
    nodeCoords.set(spec.id, {
      x: base.x + floatX,
      y: base.y + floatY,
      scale,
      spec,
    });
  }

  // Draw directed curved edges
  for (let i = 0; i < MAP_DEMO_EDGES.length; i++) {
    const edge = MAP_DEMO_EDGES[i];
    const src = nodeCoords.get(edge.from);
    const dst = nodeCoords.get(edge.to);
    if (!src || !dst) continue;

    const drawT = easeInOutCubic(segmentProgress(p, edge.appearAt, edge.appearAt + 0.035));
    if (drawT <= 0.02) continue;

    const dx = dst.x - src.x;
    const dy = dst.y - src.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;

    const x1 = src.x + ux * 21;
    const y1 = src.y + uy * 21;
    const x2Full = dst.x - ux * 23;
    const y2Full = dst.y - uy * 23;
    const cx = (x1 + x2Full) / 2 + nx * edge.curve;
    const cy = (y1 + y2Full) / 2 + ny * edge.curve;

    const q1x = lerp(x1, cx, drawT);
    const q1y = lerp(y1, cy, drawT);
    const q2x = lerp(cx, x2Full, drawT);
    const q2y = lerp(cy, y2Full, drawT);
    const tipX = lerp(q1x, q2x, drawT);
    const tipY = lerp(q1y, q2y, drawT);

    const isCutGhost = edge.removedInSafeCut && safeCutActive > 0.1;
    const isHighlighted = edge.onRiskPath && pathTraceOn > 0.1;
    const isDimmed = !edge.onRiskPath && pathTraceOn > 0.1;

    ctx.save();
    if (isCutGhost) {
      ctx.globalAlpha = lerp(1, 0.45, safeCutActive);
      ctx.setLineDash([5, 5]);
      ctx.lineDashOffset = -elapsedSec * 16;
    } else if (isDimmed) {
      ctx.globalAlpha = lerp(1, 0.22, pathTraceOn);
    }

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(q1x, q1y, tipX, tipY);
    ctx.strokeStyle = isCutGhost
      ? '#FCD34D'
      : isHighlighted
      ? '#FFF9EE'
      : 'rgba(244, 230, 210, 0.58)';
    ctx.lineWidth = isHighlighted ? lerp(1.8, 3.2, pathTraceOn) : 1.75;
    if (isHighlighted) {
      ctx.shadowColor = 'rgba(255, 249, 238, 0.72)';
      ctx.shadowBlur = 10;
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    // Arrowhead
    if (drawT > 0.3 && !isCutGhost) {
      const ang = Math.atan2(tipY - q1y, tipX - q1x);
      const arrow = isHighlighted ? 8 : 6.5;
      ctx.fillStyle = isHighlighted ? '#FFF9EE' : 'rgba(244, 230, 210, 0.85)';
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - arrow * Math.cos(ang - Math.PI / 6), tipY - arrow * Math.sin(ang - Math.PI / 6));
      ctx.lineTo(tipX - arrow * Math.cos(ang + Math.PI / 6), tipY - arrow * Math.sin(ang + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }

    // Traveling light comet along active path
    if (drawT > 0.9 && !isCutGhost && (isHighlighted || pathTraceOn < 0.1)) {
      const speed = isHighlighted ? 0.8 : 0.25;
      const ct = (elapsedSec * speed + i * 0.23) % 1;
      const inv = 1 - ct;
      const px = inv * inv * x1 + 2 * inv * ct * cx + ct * ct * x2Full;
      const py = inv * inv * y1 + 2 * inv * ct * cy + ct * ct * y2Full;
      ctx.beginPath();
      ctx.fillStyle = isHighlighted ? '#FFFFFF' : 'rgba(255, 249, 238, 0.75)';
      ctx.arc(px, py, isHighlighted ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scissors cut badge on the broken invoice -> layout edge during Safe Test
    if (edge.from === 'invoice' && edge.to === 'layout' && safeCutActive > 0.3) {
      const mx = 0.25 * x1 + 0.5 * cx + 0.25 * x2Full;
      const my = 0.25 * y1 + 0.5 * cy + 0.25 * y2Full;
      ctx.globalAlpha = safeCutActive;
      ctx.fillStyle = '#92400E';
      ctx.strokeStyle = '#FCD34D';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(mx - 36, my - 10, 72, 20, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FEF3C7';
      ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✂ Cut safely', mx, my + 0.5);
    }

    ctx.restore();
  }

  // Draw live 2-shades-darker circles
  for (const [, item] of nodeCoords.entries()) {
    const { x, y, scale, spec } = item;
    const isCutGhost = spec.removedInSafeCut && safeCutActive > 0.1;
    const isHighlighted = spec.onRiskPath && pathTraceOn > 0.1;
    const isDimmed = !spec.onRiskPath && pathTraceOn > 0.1;
    const isSelected = spec.id === 'pdf' && inspectorOpen > 0.2;
    const r = 19.5 * Math.min(1.1, scale);

    ctx.save();
    if (isCutGhost) {
      ctx.globalAlpha = lerp(1, 0.36, safeCutActive);
    } else if (isDimmed) {
      ctx.globalAlpha = lerp(1, 0.26, pathTraceOn);
    }

    if (isHighlighted || isSelected) {
      const ringWave = (elapsedSec * 0.95 + spec.rx * 2) % 1;
      ctx.beginPath();
      ctx.strokeStyle = isSelected
        ? `rgba(254, 202, 202, ${(1 - ringWave) * 0.85})`
        : `rgba(255, 249, 238, ${(1 - ringWave) * 0.6 * pathTraceOn})`;
      ctx.lineWidth = 2;
      ctx.arc(x, y, r + 4 + ringWave * 13, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.shadowColor = isHighlighted ? 'rgba(255, 249, 238, 0.45)' : 'rgba(22, 12, 6, 0.46)';
    ctx.shadowBlur = isHighlighted ? 14 : 9;
    ctx.beginPath();
    ctx.fillStyle = isCutGhost ? '#78350F' : spec.fill;
    ctx.strokeStyle = isCutGhost ? '#FCD34D' : isHighlighted ? '#FFFFFF' : spec.ring;
    ctx.lineWidth = isHighlighted || isSelected ? 2.6 : 1.9;
    if (isCutGhost) ctx.setLineDash([4, 3]);
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#FFF9F0';
    ctx.font = '700 8.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isCutGhost ? 'OFF' : spec.badge, x, y + 0.5);

    // Crisp label pill below node
    ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
    const tw = ctx.measureText(spec.label).width;
    const ly = y + r + 13;
    ctx.fillStyle = 'rgba(42, 26, 18, 0.90)';
    ctx.beginPath();
    ctx.roundRect(x - tw / 2 - 5, ly - 7, tw + 10, 14, 4);
    ctx.fill();
    ctx.fillStyle = isCutGhost ? '#FDE68A' : '#FFF9F0';
    ctx.fillText(spec.label, x, ly + 0.5);

    ctx.restore();
  }

  // Right Side Drawer — Risk Findings OR Library Inspector
  ctx.fillStyle = 'rgba(42, 26, 18, 0.88)';
  ctx.strokeStyle = 'rgba(244, 230, 210, 0.32)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.roundRect(a.drawerX, a.drawerY, a.drawerW, a.drawerH, 12);
  ctx.fill();
  ctx.stroke();

  if (inspectorOpen > 0.45) {
    // LIBRARY INSPECTOR VIEW (Act 3 second half)
    ctx.save();
    ctx.globalAlpha = clamp01((inspectorOpen - 0.45) / 0.55);
    const ix = a.drawerX + 14;
    const iw = a.drawerW - 28;
    let iy = a.drawerY + 14;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FCA5A5';
    ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Strict License · Version 0.9.4', ix, iy);

    iy += 16;
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '700 13.5px "Bricolage Grotesque", sans-serif';
    ctx.fillText('legacy-pdf-core 0.9.4', ix, iy);

    iy += 22;
    ctx.fillStyle = 'rgba(244, 230, 210, 0.85)';
    ctx.font = '400 10px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('GPL-3.0-only — Strict share-alike license.', ix, iy);
    ctx.fillText('Used by 1 part · 4 layers deep', ix, iy + 14);

    // Prominent Trace From My App button
    iy += 36;
    ctx.fillStyle = '#6E473B';
    ctx.strokeStyle = '#FFF8EE';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(ix, iy, iw, 26, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Trace From My App', ix + iw / 2, iy + 13);

    // Step-by-step chain box
    iy += 34;
    ctx.fillStyle = 'rgba(244, 230, 210, 0.12)';
    ctx.strokeStyle = 'rgba(244, 230, 210, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(ix, iy, iw, 96, 8);
    ctx.fill();
    ctx.stroke();

    const steps = [
      'Step 1: northstar-storefront',
      'Step 2: checkout-kit',
      'Step 3: invoice-builder',
      'Step 4: document-layout (Cleanest cut)',
      'Step 5: legacy-pdf-core (GPL)',
    ];
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (let s = 0; s < steps.length; s++) {
      ctx.fillStyle = s === 3 ? '#FDE68A' : s === 4 ? '#FCA5A5' : '#FFF9F0';
      ctx.font = s >= 3 ? '700 9.5px "Plus Jakarta Sans", sans-serif' : '500 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(steps[s], ix + 10, iy + 9 + s * 16.5, iw - 18);
    }

    // Bottom Show Impact & Test Removal buttons
    iy += 106;
    const halfW = (iw - 8) / 2;
    ctx.fillStyle = 'rgba(255, 248, 238, 0.12)';
    ctx.strokeStyle = 'rgba(244, 230, 210, 0.32)';
    ctx.beginPath();
    ctx.roundRect(ix, iy, halfW, 24, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFF9F0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Show Impact', ix + halfW / 2, iy + 12);

    ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
    ctx.strokeStyle = '#FCD34D';
    ctx.beginPath();
    ctx.roundRect(ix + halfW + 8, iy, halfW, 24, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FEF3C7';
    ctx.fillText('Test Removal', ix + halfW + 8 + halfW / 2, iy + 12);

    ctx.restore();
  } else {
    // RISK FINDINGS DRAWER VIEW (Acts 2, 3a, and 4)
    const rx = a.drawerX + 12;
    const rw = a.drawerW - 24;

    // Segmented tabs header
    ctx.fillStyle = 'rgba(255, 248, 238, 0.14)';
    ctx.beginPath();
    ctx.roundRect(rx, a.drawerY + 10, rw, 24, 6);
    ctx.fill();

    ctx.fillStyle = '#FFF8EE';
    ctx.beginPath();
    ctx.roundRect(rx + 2, a.drawerY + 12, rw * 0.52, 20, 5);
    ctx.fill();
    ctx.fillStyle = '#291C0E';
    ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      safeCutActive > 0.3 ? 'Risk Findings (2)' : 'Risk Findings (4)',
      rx + 2 + rw * 0.26,
      a.drawerY + 22
    );

    ctx.fillStyle = 'rgba(244, 230, 210, 0.78)';
    ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('All Libraries (14)', rx + rw * 0.76, a.drawerY + 22);

    // Card 1: Strict License Trap (or Emerald Resolved during Safe Test!)
    const c1T = easeOutCubic(segmentProgress(p, 0.21, 0.25));
    if (c1T > 0.02) {
      const c1Y = a.drawerY + 44 + (1 - c1T) * 10;
      const c1H = 98;
      ctx.save();
      ctx.globalAlpha = c1T;

      if (safeCutActive > 0.3) {
        ctx.fillStyle = 'rgba(6, 78, 59, 0.45)';
        ctx.strokeStyle = '#6EE7B7';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(rx, c1Y, rw, c1H, 9);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#A7F3D0';
        ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('✓ Strict license trap eliminated!', rx + 10, c1Y + 12);

        ctx.fillStyle = '#ECFDF5';
        ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('Replacing document-layout cleanly removes', rx + 10, c1Y + 32);
        ctx.fillText('legacy-pdf-core with zero broken neighbors.', rx + 10, c1Y + 46);

        ctx.fillStyle = '#FDE68A';
        ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('Click Undo Safely above to restore original map.', rx + 10, c1Y + 70);
      } else {
        const isCardSelected = pathTraceOn > 0.1;
        ctx.fillStyle = isCardSelected
          ? 'rgba(136, 19, 55, 0.38)'
          : 'rgba(255, 248, 238, 0.09)';
        ctx.strokeStyle = isCardSelected ? '#FECACA' : 'rgba(244, 230, 210, 0.3)';
        ctx.lineWidth = isCardSelected ? 1.5 : 1;
        ctx.beginPath();
        ctx.roundRect(rx, c1Y, rw, c1H, 9);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#FECACA';
        ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('Strict license: legacy-pdf-core', rx + 10, c1Y + 10);

        ctx.fillStyle = 'rgba(244, 230, 210, 0.88)';
        ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('Hidden 4 layers deep (GPL-3.0-only).', rx + 10, c1Y + 26);
        ctx.fillStyle = '#FDE68A';
        ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('✂ Cleanest cut: document-layout', rx + 10, c1Y + 43);

        // Amber Test Cutting Here button
        ctx.fillStyle = 'rgba(245, 158, 11, 0.34)';
        ctx.strokeStyle = '#FCD34D';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(rx + 10, c1Y + 64, 112, 23, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FEF3C7';
        ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Test Cutting Here', rx + 66, c1Y + 75.5);
      }
      ctx.restore();
    }

    // Card 2: Shared Weak Spot
    const c2T = easeOutCubic(segmentProgress(p, 0.24, 0.28));
    if (c2T > 0.02) {
      const c2Y = a.drawerY + 152 + (1 - c2T) * 10;
      ctx.save();
      ctx.globalAlpha = c2T;
      ctx.fillStyle = 'rgba(255, 248, 238, 0.07)';
      ctx.strokeStyle = 'rgba(244, 230, 210, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(rx, c2Y, rw, 54, 9);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#FFF9F0';
      ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Major weak spot: shared-crypto', rx + 10, c2Y + 10);
      ctx.fillStyle = 'rgba(225, 212, 194, 0.82)';
      ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('8 parts rely on it across your project.', rx + 10, c2Y + 28);
      ctx.restore();
    }

    // Card 3: Duplicate Versions
    const c3T = easeOutCubic(segmentProgress(p, 0.265, 0.30));
    if (c3T > 0.02) {
      const c3Y = a.drawerY + 214 + (1 - c3T) * 10;
      if (c3Y + 46 < a.drawerY + a.drawerH) {
        ctx.save();
        ctx.globalAlpha = c3T;
        ctx.fillStyle = 'rgba(255, 248, 238, 0.07)';
        ctx.strokeStyle = 'rgba(244, 230, 210, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(rx, c3Y, rw, 48, 9);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#FFF9F0';
        ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('Duplicate versions: lodash', rx + 10, c3Y + 9);
        ctx.fillStyle = 'rgba(225, 212, 194, 0.82)';
        ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('2 versions loaded side by side.', rx + 10, c3Y + 26);
        ctx.restore();
      }
    }
  }

  // Contextual bottom caption for Acts 2, 3, and 4
  let caption = 'Step 2 · Explore your interactive graph — drag circles freely to organize';
  let tone: 'espresso' | 'amber' | 'emerald' = 'espresso';
  if (justUndid > 0.2) {
    caption = '✓ Restored cleanly in one click — zero permanent changes made';
    tone = 'emerald';
  } else if (safeCutActive > 0.2) {
    caption = 'Step 4 · Safe Test mode lets you prove a fix works before editing real code';
    tone = 'amber';
  } else if (inspectorOpen > 0.3) {
    caption = 'Step 3 · Inspect plain-English license rules and exact step-by-step paths';
  } else if (pathTraceOn > 0.2) {
    caption = 'Step 3 · Clicking a risk lights up the exact 4-layer path from your app';
  }
  drawStageCaptionPill(ctx, w, h, caption, tone, alpha);

  ctx.restore();
}

/**
 * ACT 5 (0.68 -> 0.85): Report & Ask — Drop a second file right in Report, ask plain-English
 * questions, and download a clean audit report.
 */
export function renderReportAskScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: number,
  elapsedSec: number,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  const a = getSceneAnchors(w, h);
  const fullW = w - a.padX * 2;

  const isHoverDrop = p >= 0.72 && p < 0.745;
  const fileDropped = p >= 0.742;
  const askedQuestion = p >= 0.805;
  const downloadGlow = easeInOutCubic(segmentProgress(p, 0.825, 0.845));

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);

  drawMiniAppTopBar(ctx, w, 'report', 'Report & Ask · 100% private in browser');

  // Header Strip
  const hdrY = a.contentTop;
  ctx.fillStyle = 'rgba(42, 26, 18, 0.86)';
  ctx.strokeStyle = 'rgba(244, 230, 210, 0.32)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(a.padX, hdrY, fullW, 38, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 12.5px "Bricolage Grotesque", sans-serif';
  ctx.fillText('Project Health & Questions', a.padX + 14, hdrY + 19);

  // Download Report CTA
  const dlX = w - a.padX - 186;
  ctx.fillStyle = downloadGlow > 0.2 ? '#047857' : '#6E473B';
  ctx.strokeStyle = downloadGlow > 0.2 ? '#6EE7B7' : '#FFF8EE';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(dlX, hdrY + 7, 104, 24, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(downloadGlow > 0.2 ? '✓ Report Ready' : 'Download Report', dlX + 52, hdrY + 19.5);

  ctx.fillStyle = 'rgba(255, 248, 238, 0.14)';
  ctx.strokeStyle = 'rgba(244, 230, 210, 0.32)';
  ctx.beginPath();
  ctx.roundRect(dlX + 110, hdrY + 7, 66, 24, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFF9F0';
  ctx.fillText('Open Map →', dlX + 143, hdrY + 19.5);

  // 4 Crisp Metric Tiles
  const tileY = hdrY + 46;
  const tileH = 48;
  const tileGap = 10;
  const tileW = (fullW - tileGap * 3) / 4;
  const tiles = [
    { label: 'Risky Licenses', value: '1', color: '#FCA5A5' },
    { label: 'Needs Review', value: '1', color: '#FDE68A' },
    { label: 'Duplicates', value: '1', color: '#FFF9F0' },
    { label: 'Top Weak Spot', value: 'shared-crypto', color: '#FFF9F0' },
  ];

  for (let i = 0; i < tiles.length; i++) {
    const tx = a.padX + i * (tileW + tileGap);
    ctx.fillStyle = 'rgba(42, 26, 18, 0.84)';
    ctx.strokeStyle = 'rgba(244, 230, 210, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(tx, tileY, tileW, tileH, 9);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(225, 212, 194, 0.82)';
    ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(tiles[i].label, tx + 11, tileY + 9);

    ctx.fillStyle = tiles[i].color;
    ctx.font = i === 3 ? '700 11.5px "Plus Jakarta Sans", sans-serif' : '700 15px "Bricolage Grotesque", sans-serif';
    ctx.fillText(tiles[i].value, tx + 11, tileY + 24);
  }

  // Two-column main area: Left Load/Paste, Right Ask a Question
  const colY = tileY + tileH + 12;
  const colH = Math.max(160, h - colY - 46);
  const colW = (fullW - 12) / 2;

  // LEFT CARD: Load or Paste (accepts file drop too!)
  ctx.fillStyle = 'rgba(42, 26, 18, 0.88)';
  ctx.strokeStyle = isHoverDrop ? '#FFF9F0' : 'rgba(244, 230, 210, 0.32)';
  ctx.lineWidth = isHoverDrop ? 2 : 1.1;
  ctx.beginPath();
  ctx.roundRect(a.padX, colY, colW, colH, 11);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Load or Paste', a.padX + 14, colY + 12);
  ctx.fillStyle = 'rgba(225, 212, 194, 0.8)';
  ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Drop a file here or paste simple connection chains.', a.padX + 14, colY + 28);

  // Inner paste/drop textarea
  const taX = a.padX + 14;
  const taY = colY + 46;
  const taW = colW - 28;
  const taH = colH - 64;
  ctx.fillStyle = isHoverDrop
    ? 'rgba(244, 230, 210, 0.20)'
    : fileDropped
    ? 'rgba(6, 78, 59, 0.25)'
    : 'rgba(22, 14, 8, 0.62)';
  ctx.strokeStyle = fileDropped
    ? '#6EE7B7'
    : isHoverDrop
    ? '#FFF9F0'
    : 'rgba(244, 230, 210, 0.3)';
  ctx.lineWidth = isHoverDrop ? 1.8 : 1;
  if (isHoverDrop) {
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = -elapsedSec * 20;
  }
  ctx.beginPath();
  ctx.roundRect(taX, taY, taW, taH, 8);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  if (fileDropped) {
    ctx.fillStyle = '#A7F3D0';
    ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('✓ Loaded requirements.txt privately!', taX + 12, taY + 14);
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('My App -> Checkout -> Receipt Tool (MIT)', taX + 12, taY + 36);
    ctx.fillText('My App -> Exporter -> Video Engine (GPL-3.0)', taX + 12, taY + 52);
    ctx.fillStyle = 'rgba(225, 212, 194, 0.8)';
    ctx.fillText('Map & health tiles refreshed instantly.', taX + 12, taY + 74);
  } else {
    ctx.fillStyle = 'rgba(225, 212, 194, 0.68)';
    ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Drop requirements.txt, yarn.lock, or write chains:', taX + 12, taY + 14);
    ctx.fillText('My App -> Checkout -> Receipt Tool (MIT)', taX + 12, taY + 34);
  }

  if (p >= 0.742 && p <= 0.778) {
    drawDropRipple(ctx, taX + taW / 2, taY + taH / 2, segmentProgress(p, 0.742, 0.775), '110, 231, 183');
  }

  // RIGHT CARD: Ask a Question
  const rightX = a.padX + colW + 12;
  ctx.fillStyle = 'rgba(42, 26, 18, 0.88)';
  ctx.strokeStyle = 'rgba(244, 230, 210, 0.32)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(rightX, colY, colW, colH, 11);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Ask a Question', rightX + 14, colY + 12);
  ctx.fillStyle = 'rgba(225, 212, 194, 0.8)';
  ctx.font = '400 9.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Plain-English answers checked against your live map.', rightX + 14, colY + 28);

  // Input box
  const inX = rightX + 14;
  const inY = colY + 46;
  const inW = colW - 78;
  ctx.fillStyle = 'rgba(22, 14, 8, 0.62)';
  ctx.strokeStyle = askedQuestion ? '#FFF8EE' : 'rgba(244, 230, 210, 0.3)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(inX, inY, inW, 26, 7);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = askedQuestion ? '#FFF9F0' : 'rgba(225, 212, 194, 0.55)';
  ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    askedQuestion ? 'Any risky licenses?' : 'Ask about licenses, loops, or weak spots…',
    inX + 10,
    inY + 13.5
  );

  // Ask submit button
  ctx.fillStyle = '#6E473B';
  ctx.beginPath();
  ctx.roundRect(inX + inW + 6, inY, 44, 26, 7);
  ctx.fill();
  ctx.fillStyle = '#FFF9F0';
  ctx.textAlign = 'center';
  ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Ask', inX + inW + 28, inY + 13.5);

  // Quick-question pills
  const pills = ['Any risky licenses?', 'Biggest weak spot?', 'Any circular loops?'];
  let px = inX;
  const py = inY + 34;
  for (let i = 0; i < pills.length; i++) {
    ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
    const pw = ctx.measureText(pills[i]).width + 14;
    const isHit = i === 0 && askedQuestion;
    ctx.fillStyle = isHit ? '#FFF8EE' : 'rgba(255, 248, 238, 0.12)';
    ctx.strokeStyle = isHit ? '#FFF8EE' : 'rgba(244, 230, 210, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, 20, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isHit ? '#291C0E' : '#F4E6D2';
    ctx.textAlign = 'center';
    ctx.fillText(pills[i], px + pw / 2, py + 10.5);
    px += pw + 6;
  }

  // Plain-English Answer Card slides up cleanly
  const ansT = easeOutCubic(segmentProgress(p, 0.805, 0.828));
  if (ansT > 0.02) {
    const ay = py + 28 + (1 - ansT) * 10;
    const ah = Math.max(54, colY + colH - ay - 10);
    ctx.save();
    ctx.globalAlpha = ansT;
    ctx.fillStyle = 'rgba(244, 230, 210, 0.14)';
    ctx.strokeStyle = 'rgba(244, 230, 210, 0.42)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(inX, ay, colW - 28, ah, 8);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('We found 1 strict license hidden 4 layers deep: legacy-pdf-core.', inX + 10, ay + 10, colW - 48);
    ctx.fillStyle = 'rgba(225, 212, 194, 0.85)';
    ctx.font = '400 9.2px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Chain: northstar-storefront → checkout-kit → invoice-builder → document-layout → legacy-pdf-core', inX + 10, ay + 28, colW - 48);

    ctx.fillStyle = '#FDE68A';
    ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Show 5 items on map →', inX + 10, ay + ah - 20);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(225, 212, 194, 0.8)';
    ctx.font = '500 9px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Show how Meridian checked this ⌄', inX + colW - 38, ay + ah - 20);
    ctx.restore();
  }

  // Dragged file card into Report's Load or Paste box (0.695 -> 0.748)
  if (p >= 0.695 && p < 0.754) {
    const dragT = easeInOutCubic(segmentProgress(p, 0.70, 0.742));
    const pt = cubicBezierPoint(
      dragT,
      { x: w * 0.08, y: h * 0.82 },
      { x: w * 0.14, y: h * 0.68 },
      { x: w * 0.22, y: h * 0.56 },
      { x: taX + taW / 2, y: taY + taH / 2 }
    );
    const fadeIn = segmentProgress(p, 0.695, 0.708);
    const shrink = 1 - segmentProgress(p, 0.742, 0.754);
    drawFloatingFileCard(
      ctx,
      pt.x + 10,
      pt.y + 6,
      'requirements.txt',
      'Python project · local scan',
      'PY',
      lerp(-0.07, 0.02, dragT),
      lerp(0.95, 0.6, 1 - shrink),
      fadeIn * shrink
    );
  }

  drawStageCaptionPill(
    ctx,
    w,
    h,
    askedQuestion
      ? 'Step 5 · Get instant plain-English answers and download a clean audit report'
      : 'Step 5 · You can also drop files or paste lists directly inside Report & Ask',
    askedQuestion ? 'emerald' : 'espresso',
    alpha
  );

  ctx.restore();
}

/**
 * ACT 6 (0.85 -> 1.00): Query Lab & Backups — Drop a saved backup or Rust lockfile in Lab,
 * click a saved Relate check, inspect live matched rows, and see the complete workflow summary.
 */
export function renderLabScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: number,
  elapsedSec: number,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  const a = getSceneAnchors(w, h);
  const fullW = w - a.padX * 2;

  const isHoverDrop = p >= 0.888 && p < 0.908;
  const fileDropped = p >= 0.905;
  const checkRan = p >= 0.938;

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);

  drawMiniAppTopBar(ctx, w, 'lab', 'Query Lab · Live Relate Graph & Backups');

  const topY = a.contentTop;
  const topH = 114;
  const leftW = fullW * 0.44;
  const rightX = a.padX + leftW + 12;
  const rightW = fullW - leftW - 12;

  // Left Card: Load Backup or Project File in Lab
  ctx.fillStyle = isHoverDrop
    ? 'rgba(244, 230, 210, 0.20)'
    : fileDropped
    ? 'rgba(6, 78, 59, 0.30)'
    : 'rgba(42, 26, 18, 0.88)';
  ctx.strokeStyle = fileDropped
    ? '#6EE7B7'
    : isHoverDrop
    ? '#FFF9F0'
    : 'rgba(244, 230, 210, 0.38)';
  ctx.lineWidth = isHoverDrop ? 2 : 1.2;
  if (!fileDropped) {
    ctx.setLineDash([6, 4]);
    ctx.lineDashOffset = isHoverDrop ? -elapsedSec * 20 : 0;
  }
  ctx.beginPath();
  ctx.roundRect(a.padX, topY, leftW, topH, 11);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  const lx = a.padX + leftW / 2;
  const ly = topY + topH / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (fileDropped) {
    ctx.fillStyle = '#A7F3D0';
    ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('✓ Loaded Cargo.lock into Query Lab', lx, ly - 16);
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '400 10px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Synced across Home, Map, Report & Lab', lx, ly + 4);

    // Save Backup button pill
    ctx.fillStyle = '#FFF8EE';
    ctx.beginPath();
    ctx.roundRect(lx - 58, ly + 20, 116, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#291C0E';
    ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Save Map Backup', lx, ly + 31.5);
  } else {
    ctx.fillStyle = '#FFF9F0';
    ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(isHoverDrop ? 'Release to load in Lab' : 'Load Backup or Lockfile', lx, ly - 10);
    ctx.fillStyle = 'rgba(225, 212, 194, 0.82)';
    ctx.font = '400 10px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Drop a saved backup or Rust Cargo.lock here', lx, ly + 10);
  }

  if (p >= 0.905 && p <= 0.935) {
    drawDropRipple(ctx, lx, ly, segmentProgress(p, 0.905, 0.934), '110, 231, 183');
  }

  // Right Card: Saved One-Click Relate Checks (Plain-English titles — zero raw code!)
  ctx.fillStyle = 'rgba(42, 26, 18, 0.88)';
  ctx.strokeStyle = 'rgba(244, 230, 210, 0.32)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(rightX, topY, rightW, topH, 11);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('One-Click Relate Graph Checks', rightX + 14, topY + 12);

  const presets = [
    { title: 'Find Strict Licenses', sub: 'Multi-hop path check' },
    { title: 'Top Weak Spots', sub: 'Highest blast radius' },
    { title: 'Duplicate Versions', sub: 'Side-by-side conflicts' },
    { title: 'Circular Loops', sub: 'Closed dependency cycles' },
  ];
  const pw = (rightW - 36) / 2;
  for (let i = 0; i < presets.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = rightX + 14 + col * (pw + 8);
    const by = topY + 34 + row * 36;
    const isHit = i === 0 && checkRan;

    ctx.fillStyle = isHit ? '#FFF8EE' : 'rgba(255, 248, 238, 0.10)';
    ctx.strokeStyle = isHit ? '#FFF8EE' : 'rgba(244, 230, 210, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, pw, 30, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isHit ? '#291C0E' : '#FFF9F0';
    ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(presets[i].title, bx + 9, by + 5);
    ctx.fillStyle = isHit ? '#6E473B' : 'rgba(225, 212, 194, 0.78)';
    ctx.font = '400 8.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(presets[i].sub, bx + 9, by + 17);
  }

  // Bottom Panel: Clean Live Matched Rows Table
  const tblY = topY + topH + 12;
  const tblH = Math.max(122, h - tblY - 46);
  ctx.fillStyle = 'rgba(42, 26, 18, 0.90)';
  ctx.strokeStyle = checkRan ? '#6EE7B7' : 'rgba(244, 230, 210, 0.30)';
  ctx.lineWidth = checkRan ? 1.4 : 1.1;
  ctx.beginPath();
  ctx.roundRect(a.padX, tblY, fullW, tblH, 11);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFF9F0';
  ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    checkRan ? 'Live Relate Results · 2 Matching Risk Paths Found' : 'Live Relate Results',
    a.padX + 14,
    tblY + 12
  );

  if (checkRan) {
    const resT = easeOutCubic(segmentProgress(p, 0.938, 0.962));
    ctx.save();
    ctx.globalAlpha = resT;

    const rows = [
      {
        lib: 'legacy-pdf-core 0.9.4',
        depth: '4 layers deep',
        rule: 'Strict · GPL-3.0-only',
        fix: 'Cut at document-layout',
        alert: true,
      },
      {
        lib: 'codec-wrapper 2.5.1',
        depth: '2 layers deep',
        rule: 'Review · LGPL-3.0',
        fix: 'Cut at media-preview',
        alert: false,
      },
    ];

    for (let r = 0; r < rows.length; r++) {
      const ry = tblY + 38 + r * 36;
      ctx.fillStyle = r === 0 ? 'rgba(136, 19, 55, 0.32)' : 'rgba(255, 248, 238, 0.08)';
      ctx.strokeStyle = r === 0 ? 'rgba(254, 202, 202, 0.42)' : 'rgba(244, 230, 210, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(a.padX + 14, ry, fullW - 28, 28, 7);
      ctx.fill();
      ctx.stroke();

      ctx.textBaseline = 'middle';
      const cy = ry + 14.5;
      ctx.fillStyle = '#FFF9F0';
      ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(rows[r].lib, a.padX + 24, cy);

      ctx.fillStyle = 'rgba(244, 230, 210, 0.85)';
      ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(rows[r].depth, a.padX + fullW * 0.34, cy);

      ctx.fillStyle = rows[r].alert ? '#FECACA' : '#FDE68A';
      ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(rows[r].rule, a.padX + fullW * 0.54, cy);

      ctx.fillStyle = '#A7F3D0';
      ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(rows[r].fix, a.padX + fullW * 0.77, cy);
    }
    ctx.restore();
  } else {
    ctx.fillStyle = 'rgba(225, 212, 194, 0.72)';
    ctx.font = '400 10.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      'Click any Relate check above to inspect live connected paths directly inside your browser.',
      a.padX + 14,
      tblY + 46
    );
  }

  // Dragged file card into Lab's Load Backup/Lockfile area (0.86 -> 0.912)
  if (p >= 0.86 && p < 0.915) {
    const dragT = easeInOutCubic(segmentProgress(p, 0.865, 0.905));
    const pt = cubicBezierPoint(
      dragT,
      { x: w * 0.08, y: h * 0.76 },
      { x: w * 0.14, y: h * 0.52 },
      { x: w * 0.18, y: h * 0.38 },
      { x: lx, y: ly }
    );
    const fadeIn = segmentProgress(p, 0.86, 0.872);
    const shrink = 1 - segmentProgress(p, 0.905, 0.915);
    drawFloatingFileCard(
      ctx,
      pt.x + 10,
      pt.y + 6,
      'Cargo.lock',
      'Rust lockfile / saved backup',
      'RUST',
      lerp(-0.07, 0.02, dragT),
      lerp(0.95, 0.6, 1 - shrink),
      fadeIn * shrink
    );
  }

  drawStageCaptionPill(
    ctx,
    w,
    h,
    checkRan
      ? 'All 4 spaces share one private local map — drop files anywhere & explore safely!'
      : 'Step 6 · Load backups, run custom Relate checks, and export anytime in Lab',
    checkRan ? 'emerald' : 'espresso',
    alpha
  );

  ctx.restore();
}

/**
 * Computes the continuous, silky Bezier cursor trajectory across all 6 acts so the cursor
 * visibly drags files, grabs a graph node, clicks Risk Findings, cuts & undoes Safe Test,
 * switches tabs to Report & Lab, and triggers every demonstrated action cleanly.
 */
export function evaluateGuideCursor(
  p: number,
  w: number,
  h: number
): { x: number; y: number; clickPulse: number; opacity: number; grabbing: boolean } {
  const a = getSceneAnchors(w, h);
  const tabs = getMiniTabCenters(w);

  const clickMoments = [0.095, 0.388, 0.462, 0.555, 0.648, 0.688, 0.742, 0.805, 0.858, 0.905, 0.938];
  let clickPulse = 0;
  for (const m of clickMoments) {
    const dt = p - m;
    if (dt >= 0 && dt < 0.022) {
      clickPulse = Math.max(clickPulse, 1 - dt / 0.022);
    }
  }

  const opacity =
    p < 0.02
      ? segmentProgress(p, 0.005, 0.02)
      : p > 0.975
      ? 1 - segmentProgress(p, 0.975, 1.0)
      : 1;

  const grabbing =
    (p >= 0.025 && p < 0.095) ||
    (p >= 0.295 && p < 0.335) ||
    (p >= 0.70 && p < 0.742) ||
    (p >= 0.865 && p < 0.905);

  const cryptoStart = a.mapNodePos('crypto');
  const cryptoDragged = a.mapNodePos('crypto', { x: -34, y: -22 });
  const pdfPos = a.mapNodePos('pdf');

  // Act 1: Drag file onto Home drop zone
  if (p < 0.17) {
    if (p < 0.095) {
      const t = easeInOutCubic(segmentProgress(p, 0.025, 0.095));
      const pt = cubicBezierPoint(
        t,
        { x: w * 0.14, y: h * 0.86 },
        { x: w * 0.34, y: h * 0.62 },
        { x: w * 0.56, y: h * 0.24 },
        a.homeDropCenter
      );
      return { ...pt, clickPulse, opacity, grabbing };
    }
    const t = easeInOutCubic(segmentProgress(p, 0.12, 0.17));
    const pt = cubicBezierPoint(
      t,
      a.homeDropCenter,
      { x: w * 0.62, y: h * 0.32 },
      { x: w * 0.52, y: h * 0.18 },
      tabs.map
    );
    return { ...pt, clickPulse, opacity, grabbing };
  }

  // Act 2: Watch map bloom, then glide down and drag shared-crypto circle
  if (p < 0.34) {
    if (p < 0.295) {
      const t = easeInOutCubic(segmentProgress(p, 0.23, 0.295));
      const pt = cubicBezierPoint(
        t,
        tabs.map,
        { x: w * 0.42, y: h * 0.36 },
        { x: w * 0.34, y: h * 0.58 },
        cryptoStart
      );
      return { ...pt, clickPulse, opacity, grabbing };
    }
    if (p < 0.322) {
      const t = easeInOutCubic(segmentProgress(p, 0.295, 0.318));
      return {
        x: lerp(cryptoStart.x, cryptoDragged.x, t),
        y: lerp(cryptoStart.y, cryptoDragged.y, t),
        clickPulse,
        opacity,
        grabbing,
      };
    }
    const t = easeInOutCubic(segmentProgress(p, 0.324, 0.34));
    return {
      x: lerp(cryptoDragged.x, cryptoStart.x, t),
      y: lerp(cryptoDragged.y, cryptoStart.y, t),
      clickPulse,
      opacity,
      grabbing,
    };
  }

  // Act 3: Click Risk Finding 1 -> then click legacy-pdf-core circle to open Inspector
  if (p < 0.51) {
    if (p < 0.39) {
      const t = easeInOutCubic(segmentProgress(p, 0.345, 0.388));
      const pt = cubicBezierPoint(
        t,
        cryptoStart,
        { x: w * 0.46, y: h * 0.55 },
        { x: w * 0.62, y: h * 0.34 },
        a.riskCard1Click
      );
      return { ...pt, clickPulse, opacity, grabbing };
    }
    const t = easeInOutCubic(segmentProgress(p, 0.428, 0.462));
    const pt = cubicBezierPoint(
      t,
      a.riskCard1Click,
      { x: w * 0.66, y: h * 0.36 },
      { x: w * 0.58, y: h * 0.44 },
      pdfPos
    );
    return { ...pt, clickPulse, opacity, grabbing };
  }

  // Act 4: Click Test Cutting Here -> then click Undo Safely -> glide to Report tab
  if (p < 0.685) {
    if (p < 0.56) {
      const t = easeInOutCubic(segmentProgress(p, 0.515, 0.555));
      const pt = cubicBezierPoint(
        t,
        pdfPos,
        { x: w * 0.60, y: h * 0.50 },
        { x: w * 0.66, y: h * 0.48 },
        a.testCutButton
      );
      return { ...pt, clickPulse, opacity, grabbing };
    }
    if (p < 0.65) {
      const t = easeInOutCubic(segmentProgress(p, 0.618, 0.648));
      const pt = cubicBezierPoint(
        t,
        a.testCutButton,
        { x: w * 0.66, y: h * 0.32 },
        { x: w * 0.58, y: h * 0.22 },
        a.undoSafelyButton
      );
      return { ...pt, clickPulse, opacity, grabbing };
    }
    const t = easeInOutCubic(segmentProgress(p, 0.662, 0.685));
    const pt = cubicBezierPoint(
      t,
      a.undoSafelyButton,
      { x: w * 0.52, y: h * 0.14 },
      { x: w * 0.53, y: h * 0.10 },
      tabs.report
    );
    return { ...pt, clickPulse, opacity, grabbing };
  }

  // Act 5: Drop file into Report -> Click Ask quick pill -> Hover Download Report -> Lab tab
  if (p < 0.855) {
    if (p < 0.745) {
      const t = easeInOutCubic(segmentProgress(p, 0.70, 0.742));
      const pt = cubicBezierPoint(
        t,
        { x: w * 0.08, y: h * 0.82 },
        { x: w * 0.14, y: h * 0.68 },
        { x: w * 0.22, y: h * 0.56 },
        a.reportLeftDrop
      );
      return { ...pt, clickPulse, opacity, grabbing };
    }
    if (p < 0.81) {
      const t = easeInOutCubic(segmentProgress(p, 0.77, 0.805));
      const pt = cubicBezierPoint(
        t,
        a.reportLeftDrop,
        { x: w * 0.38, y: h * 0.56 },
        { x: w * 0.48, y: h * 0.58 },
        a.reportAskPill
      );
      return { ...pt, clickPulse, opacity, grabbing };
    }
    const t = easeInOutCubic(segmentProgress(p, 0.822, 0.855));
    const pt = cubicBezierPoint(
      t,
      a.reportAskPill,
      { x: w * 0.70, y: h * 0.34 },
      { x: w * 0.64, y: h * 0.14 },
      tabs.lab
    );
    return { ...pt, clickPulse, opacity, grabbing };
  }

  // Act 6: Drop Cargo.lock into Lab -> Click Find Strict Licenses preset
  if (p < 0.908) {
    const t = easeInOutCubic(segmentProgress(p, 0.865, 0.905));
    const pt = cubicBezierPoint(
      t,
      { x: w * 0.08, y: h * 0.76 },
      { x: w * 0.14, y: h * 0.52 },
      { x: w * 0.18, y: h * 0.38 },
      a.labDropCenter
    );
    return { ...pt, clickPulse, opacity, grabbing };
  }
  const t = easeInOutCubic(segmentProgress(p, 0.916, 0.938));
  const pt = cubicBezierPoint(
    t,
    a.labDropCenter,
    { x: w * 0.38, y: h * 0.30 },
    { x: w * 0.54, y: h * 0.26 },
    a.labPresetBtn
  );
  return { ...pt, clickPulse, opacity, grabbing };
}
