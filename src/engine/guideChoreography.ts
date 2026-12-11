export interface GuideChapter {
  id: string;
  index: number;
  label: string;
  shortLabel: string;
  title: string;
  explanation: string;
  steps: string[];
  start: number; // normalized [0, 1]
  end: number;   // normalized [0, 1]
}

/**
 * Total continuous duration of the animated guide in milliseconds (60 seconds).
 * Smoothly runs from 0 -> 1 via requestAnimationFrame across 6 comprehensive plain-English acts.
 */
export const GUIDE_DURATION_MS = 60000;

export const GUIDE_CHAPTERS: GuideChapter[] = [
  {
    id: 'drop-home',
    index: 0,
    label: '01 · Drop on Home',
    shortLabel: '01 · Drop File',
    title: 'Drop any project file right on Home — zero bytes uploaded',
    explanation:
      'Start by dragging a JavaScript, Yarn, pnpm, Python, or Rust project file directly onto the Home drop box — or click Try Sample Storefront. Meridian scans every library and link privately inside your browser in under a second.',
    steps: [
      'Drop package-lock.json, yarn.lock, pnpm-lock.yaml, requirements.txt, or Cargo.lock.',
      'Nothing ever leaves your computer — 0 bytes are uploaded to any server.',
    ],
    start: 0.0,
    end: 0.17,
  },
  {
    id: 'explore-map',
    index: 1,
    label: '02 · Live Project Map',
    shortLabel: '02 · Live Map',
    title: 'See your entire project come alive with instant Risk Findings',
    explanation:
      'Your file immediately becomes an interactive connected map on the left and a plain-English Risk Findings checklist on the right. Meridian spots hidden strict licenses, shared weak spots, duplicate versions, and circular loops automatically.',
    steps: [
      'Drag any circle to rearrange the map, scroll to zoom, or use Load File on the Map bar anytime.',
      'Each Risk Finding explains what was caught and why it matters in everyday sentences.',
    ],
    start: 0.17,
    end: 0.34,
  },
  {
    id: 'trace-inspect',
    index: 2,
    label: '03 · Trace & Inspect',
    shortLabel: '03 · Trace Path',
    title: 'Click any risk or circle to trace exactly how it reached your app',
    explanation:
      'Clicking a Risk Finding lights up the exact multi-layer chain from your app down to the hidden trap. Clicking any circle opens its plain-English license guide, shows who depends on it, and pinpoints the cleanest single link to cut.',
    steps: [
      'Click Trace From My App to see every step connecting your app to a deep library.',
      'Check the Cleanest Place to Replace callout to fix a deep risk without breaking other features.',
    ],
    start: 0.34,
    end: 0.51,
  },
  {
    id: 'safe-test-undo',
    index: 3,
    label: '04 · Safe Test & Undo',
    shortLabel: '04 · Safe Test',
    title: 'Preview cutting a risky library safely — then undo in one click',
    explanation:
      'Before touching real code, click Test Cutting Here to enter Safe Test mode. Meridian removes the library in a temporary amber sandbox so you can verify strict risks drop to zero — then click Keep Change or Undo Safely to restore everything.',
    steps: [
      'Safe Test mode wraps the map in dashed amber so experimental edits never overwrite your map.',
      'Click Undo Safely at any moment to snap your project map back to its exact original state.',
    ],
    start: 0.51,
    end: 0.68,
  },
  {
    id: 'report-ask',
    index: 4,
    label: '05 · Report & Ask',
    shortLabel: '05 · Report & Ask',
    title: 'Drop or paste files in Report, ask questions, and download a report',
    explanation:
      'Open Report to see four clear health tiles at a glance. You can drop another file or paste a quick text chain on the left, ask everyday questions on the right, highlight answers back on the map, or download a clean plain-English audit report.',
    steps: [
      'Drop any lockfile or paste simple lines like "My App -> Checkout -> PDF Tool (GPL-3.0)".',
      'Click one-tap questions like "Any risky licenses?" or download a shareable report file.',
    ],
    start: 0.68,
    end: 0.85,
  },
  {
    id: 'lab-export',
    index: 5,
    label: '06 · Query Lab & Backups',
    shortLabel: '06 · Query Lab',
    title: 'Run custom Relate checks and save or reload backups in Query Lab',
    explanation:
      'When you want deeper control, open Lab to load a saved backup file, run one-click Relate graph checks across your live workspace, inspect exact matched rows, or save a reusable backup of your project map anytime.',
    steps: [
      'Every tab — Home, Map, Report, and Lab — shares the exact same live local project map.',
      'Run built-in Relate presets or export a clean backup file to reopen your map later.',
    ],
    start: 0.85,
    end: 1.0,
  },
];

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.55;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Formats milliseconds into crisp m:ss clock notation (e.g. "0:24", "1:00").
 */
export function formatGuideTime(ms: number): string {
  const safeMs = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSeconds = Math.round(safeMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Maps a global timeline progress [0, 1] into a clamped local [0, 1] segment progress.
 */
export function segmentProgress(progress: number, start: number, end: number): number {
  if (end <= start) return progress >= end ? 1 : 0;
  return clamp01((progress - start) / (end - start));
}

/**
 * Returns the active chapter for any normalized continuous timeline progress [0, 1].
 */
export function getChapterAtProgress(progress: number): GuideChapter {
  const p = clamp01(progress);
  for (let i = 0; i < GUIDE_CHAPTERS.length; i++) {
    const ch = GUIDE_CHAPTERS[i];
    if (p < ch.end || i === GUIDE_CHAPTERS.length - 1) {
      return ch;
    }
  }
  return GUIDE_CHAPTERS[GUIDE_CHAPTERS.length - 1];
}

/**
 * Returns normalized local progress [0, 1] inside the current chapter.
 */
export function getChapterLocalProgress(progress: number): number {
  const ch = getChapterAtProgress(progress);
  return segmentProgress(clamp01(progress), ch.start, ch.end);
}

/**
 * Advances continuous normalized progress smoothly based on frame deltaMs and optional playback speed.
 * Stops cleanly at 1.0 so the modal presents Rewatch / Close choices.
 */
export function advanceGuideProgress(
  currentProgress: number,
  deltaMs: number,
  durationMs: number = GUIDE_DURATION_MS,
  playbackRate: number = 1
): { nextProgress: number; completed: boolean } {
  if (durationMs <= 0) {
    return { nextProgress: 1, completed: true };
  }
  const safeRate = Math.max(0.25, Math.min(playbackRate, 4));
  const safeDelta = Math.max(0, Math.min(deltaMs, 400)) * safeRate;
  const next = clamp01(currentProgress + safeDelta / durationMs);
  return {
    nextProgress: next,
    completed: next >= 1,
  };
}

export function isGuideComplete(progress: number): boolean {
  return clamp01(progress) >= 1;
}

/**
 * Evaluates a point along a cubic Bezier path for continuous smooth cursor motion.
 */
export function cubicBezierPoint(
  t: number,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number }
): { x: number; y: number } {
  const u = clamp01(t);
  const inv = 1 - u;
  const inv2 = inv * inv;
  const u2 = u * u;
  return {
    x: inv2 * inv * p0.x + 3 * inv2 * u * p1.x + 3 * inv * u2 * p2.x + u2 * u * p3.x,
    y: inv2 * inv * p0.y + 3 * inv2 * u * p1.y + 3 * inv * u2 * p2.y + u2 * u * p3.y,
  };
}
