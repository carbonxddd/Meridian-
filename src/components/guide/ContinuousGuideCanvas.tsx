import React, { useEffect, useRef } from 'react';
import { clamp01, easeInOutCubic, segmentProgress } from '../../engine/guideChoreography';
import { drawGlassCursor, drawStageBackdrop } from './guideScenePrimitives';
import {
  evaluateGuideCursor,
  renderHomeDropScene,
  renderLabScene,
  renderMapWorkspaceScene,
  renderReportAskScene,
} from './guideSceneRenderers';

interface ContinuousGuideCanvasProps {
  /** Normalized progress in [0, 1] driven smoothly by requestAnimationFrame */
  progressRef: React.MutableRefObject<number>;
  /** Synced progress value used to re-render when paused and scrubbing */
  displayProgress: number;
  /** Whether the guide animation is actively playing */
  isPlaying: boolean;
}

export const ContinuousGuideCanvas: React.FC<ContinuousGuideCanvasProps> = ({
  progressRef,
  displayProgress,
  isPlaying,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startWallRef = useRef<number>(performance.now());
  const pausedElapsedRef = useRef<number>(0);
  const drawFrameRef = useRef<((now: number) => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 440;

      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const p = clamp01(progressRef.current);
      const elapsedSec = isPlaying
        ? (now - startWallRef.current) * 0.001
        : pausedElapsedRef.current;
      if (isPlaying) {
        pausedElapsedRef.current = elapsedSec;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Sunlit two-shades-lighter Caramel-Terracotta-Sand backdrop
      drawStageBackdrop(ctx, w, h, p, elapsedSec);

      // 2. Smooth crossfaded 6-Act miniature UI scenes across the 60-second timeline
      const homeAlpha = 1 - easeInOutCubic(segmentProgress(p, 0.155, 0.175));
      const mapAlpha =
        easeInOutCubic(segmentProgress(p, 0.16, 0.18)) *
        (1 - easeInOutCubic(segmentProgress(p, 0.672, 0.692)));
      const reportAlpha =
        easeInOutCubic(segmentProgress(p, 0.678, 0.696)) *
        (1 - easeInOutCubic(segmentProgress(p, 0.842, 0.86)));
      const labAlpha = easeInOutCubic(segmentProgress(p, 0.848, 0.866));

      if (homeAlpha > 0.01) {
        renderHomeDropScene(ctx, w, h, p, elapsedSec, homeAlpha);
      }
      if (mapAlpha > 0.01) {
        renderMapWorkspaceScene(ctx, w, h, p, elapsedSec, mapAlpha);
      }
      if (reportAlpha > 0.01) {
        renderReportAskScene(ctx, w, h, p, elapsedSec, reportAlpha);
      }
      if (labAlpha > 0.01) {
        renderLabScene(ctx, w, h, p, elapsedSec, labAlpha);
      }

      // 3. Continuous glass pointer gliding smoothly across all scenes
      const cursor = evaluateGuideCursor(p, w, h);
      drawGlassCursor(ctx, cursor.x, cursor.y, cursor.clickPulse, cursor.opacity, cursor.grabbing);

      ctx.restore();
    };

    drawFrameRef.current = draw;
    draw(performance.now());

    if (!isPlaying) {
      return;
    }

    let rafId = 0;
    const loop = (now: number) => {
      draw(now);
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [progressRef, isPlaying]);

  useEffect(() => {
    if (!isPlaying) {
      drawFrameRef.current?.(performance.now());
    }
  }, [displayProgress, isPlaying]);

  return (
    <div
      ref={containerRef}
      data-testid="continuous-guide-canvas-wrap"
      className="relative w-full h-[380px] sm:h-[420px] lg:h-[445px] rounded-xl overflow-hidden border border-[#E1D4C2]/50 bg-[#6B4A3B]"
    >
      <canvas
        ref={canvasRef}
        data-testid="continuous-guide-canvas"
        aria-label="One-minute animated walkthrough showing dropping files in Home, Report, and Lab, exploring the interactive graph, tracing risks, Safe Test undo, and plain-English answers"
        className="block w-full h-full"
      />
    </div>
  );
};
