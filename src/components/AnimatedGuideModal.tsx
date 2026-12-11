import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  GUIDE_CHAPTERS,
  GUIDE_DURATION_MS,
  advanceGuideProgress,
  formatGuideTime,
  getChapterAtProgress,
} from '../engine/guideChoreography';
import { getTriggeredAudioCues, guideSoundEngine } from '../engine/guideAudio';
import { ContinuousGuideCanvas } from './guide/ContinuousGuideCanvas';

interface AnimatedGuideModalProps {
  open: boolean;
  /** Optional custom duration override (defaults to 60s) */
  durationMs?: number;
  onClose: () => void;
  onComplete: () => void;
}

export const AnimatedGuideModal: React.FC<AnimatedGuideModalProps> = ({
  open,
  durationMs = GUIDE_DURATION_MS,
  onClose,
  onComplete,
}) => {
  const progressRef = useRef(0);
  const completedRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5>(1);
  const [displayProgress, setDisplayProgress] = useState(0);

  useEffect(() => {
    guideSoundEngine.setMuted(muted);
  }, [muted]);

  // Reset cleanly whenever opened as a popup over the current page
  useEffect(() => {
    if (!open) return;
    guideSoundEngine.unlock();
    progressRef.current = 0;
    completedRef.current = false;
    setDisplayProgress(0);
    setIsFinished(false);
    setIsPlaying(true);
  }, [open]);

  // Close cleanly on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (completedRef.current) onComplete();
        else onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, onComplete]);

  // Continuous 60fps playback clock + synchronized file-drop & cursor-slide sound triggers
  useEffect(() => {
    if (!open || !isPlaying || completedRef.current) return;

    let rafId = 0;
    let lastTime = performance.now();
    let lastUiSync = 0;

    const tick = (now: number) => {
      const delta = now - lastTime;
      lastTime = now;

      const prevProgress = progressRef.current;
      const { nextProgress, completed } = advanceGuideProgress(
        prevProgress,
        delta,
        durationMs,
        playbackRate
      );
      progressRef.current = nextProgress;

      const cues = getTriggeredAudioCues(prevProgress, nextProgress);
      for (const cue of cues) {
        guideSoundEngine.playCue(cue);
      }

      if (now - lastUiSync > 65 || completed) {
        lastUiSync = now;
        setDisplayProgress(nextProgress);
      }

      if (completed && !completedRef.current) {
        completedRef.current = true;
        setIsPlaying(false);
        setIsFinished(true);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [open, isPlaying, durationMs, playbackRate]);

  if (!open) return null;

  const activeChapter = getChapterAtProgress(displayProgress);
  const percent = Math.round(displayProgress * 100);
  const elapsedLabel = formatGuideTime(displayProgress * durationMs);
  const totalLabel = formatGuideTime(durationMs);

  const handleScrub = (nextValue: number) => {
    guideSoundEngine.unlock();
    const clamped = Math.max(0, Math.min(0.995, nextValue));
    progressRef.current = clamped;
    completedRef.current = false;
    setIsFinished(false);
    setDisplayProgress(clamped);
  };

  const handleRewatch = () => {
    guideSoundEngine.unlock();
    progressRef.current = 0;
    completedRef.current = false;
    setIsFinished(false);
    setDisplayProgress(0);
    setIsPlaying(true);
  };

  const handleDismiss = () => {
    if (isFinished) {
      onComplete();
    } else {
      onClose();
    }
  };

  const handleToggleSound = () => {
    guideSoundEngine.unlock();
    setMuted((m) => !m);
  };

  const handleToggleSpeed = () => {
    setPlaybackRate((r) => (r === 1 ? 1.5 : 1));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="animated-guide-title"
      data-testid="animated-guide-modal"
      data-guide-progress={percent}
      data-guide-chapter={activeChapter.id}
      data-guide-status={isFinished ? 'finished' : isPlaying ? 'playing' : 'paused'}
      data-guide-muted={muted ? 'true' : 'false'}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#2A1B12]/78"
    >
      {/* Spacious popup cinema guide modal */}
      <div
        style={{
          background:
            'radial-gradient(ellipse 68% 85% at 0% 8%, rgba(225, 212, 194, 0.42) 0%, rgba(167, 141, 120, 0.25) 38%, rgba(92, 63, 50, 0) 70%), radial-gradient(ellipse 64% 84% at 100% 60%, rgba(244, 230, 210, 0.34) 0%, rgba(167, 141, 120, 0.2) 38%, rgba(74, 49, 38, 0) 72%), linear-gradient(135deg, #7A5847 0%, #593C2F 50%, #6D4B3C 100%)',
        }}
        className="w-full max-w-6xl max-h-[94vh] overflow-y-auto rounded-2xl border border-[#E1D4C2]/60 text-[#FFF8EE] shadow-2xl"
      >
        {/* Top Header Bar */}
        <div className="px-6 py-4 border-b border-[#F4E6D2]/25 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-mono font-semibold tracking-[0.06em] text-[#F4E6D2]/90">
              Meridian Walkthrough · {activeChapter.label} · {elapsedLabel} / {totalLabel}
            </div>
            <h2
              id="animated-guide-title"
              className="mt-0.5 font-display text-lg sm:text-2xl font-bold text-[#FFF9F0] truncate"
            >
              {isFinished ? 'You’re ready to inspect your project privately!' : activeChapter.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close animated guide"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#FFF9F0] bg-[#FFF9F0]/15 hover:bg-[#FFF9F0]/25 border border-[#F4E6D2]/40 rounded-lg transition-colors shrink-0 whitespace-nowrap"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            Close
          </button>
        </div>

        {/* Main Body: Big Cinema Stage + Plain-English Breakdown + 6-Chapter Controls */}
        <div className="p-5 sm:p-6 space-y-4">
          {/* Canvas wrapper with end-of-guide Rewatch / Close overlay */}
          <div className="relative">
            <ContinuousGuideCanvas
              progressRef={progressRef}
              displayProgress={displayProgress}
              isPlaying={isPlaying}
            />

            {isFinished && (
              <div
                data-testid="guide-finished-overlay"
                className="absolute inset-0 rounded-xl bg-[#2E1D14]/82 flex items-center justify-center p-6"
              >
                <div className="max-w-lg w-full rounded-2xl border border-[#F4E6D2]/50 bg-[#4A3024]/95 p-6 sm:p-7 text-center space-y-4 shadow-2xl">
                  <div className="mx-auto w-12 h-12 rounded-full bg-[#6E473B] border border-[#FFF8EE]/60 flex items-center justify-center text-[#FFF9F0]">
                    <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="font-display text-xl font-bold text-[#FFF9F0]">
                      Walkthrough Complete
                    </h3>
                    <p className="text-sm text-[#F4E6D2]/90 leading-relaxed">
                      You’ve seen how to drop project files in Home, Report, and Lab, explore your
                      interactive map, trace hidden risks, test fixes safely with one-click undo,
                      and export clean reports.
                    </p>
                  </div>
                  <div className="pt-1 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={handleRewatch}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-[#291C0E] bg-[#FFF8EE] hover:bg-white transition-colors shadow-sm"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                      Rewatch Guide
                    </button>
                    <button
                      type="button"
                      onClick={handleDismiss}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-[#FFF9F0] bg-[#FFF9F0]/15 hover:bg-[#FFF9F0]/25 border border-[#F4E6D2]/45 transition-colors"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                      Close Guide
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2-Column Plain-English Narration Panel */}
          <div className="rounded-xl border border-[#F4E6D2]/35 bg-[#462E23]/88 px-5 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-semibold text-[#F4E6D2]">
                  {activeChapter.label}
                </span>
                <span className="font-mono text-xs font-semibold text-[#E1D4C2] tabular-nums lg:hidden">
                  {elapsedLabel} / {totalLabel}
                </span>
              </div>
              <p className="text-sm text-[#FFF9F0] leading-relaxed">
                {activeChapter.explanation}
              </p>
            </div>

            <div className="lg:col-span-5 lg:border-l lg:border-[#F4E6D2]/20 lg:pl-5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#E1D4C2]">
                  What you can do here
                </span>
                <span className="hidden lg:inline font-mono text-xs font-semibold text-[#F4E6D2] tabular-nums">
                  {elapsedLabel} / {totalLabel}
                </span>
              </div>
              <ul className="space-y-1.5 text-xs sm:text-[13px] text-[#F4E6D2]/92 leading-relaxed">
                {activeChapter.steps.map((step, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#FFF8EE] shrink-0" />
                    <span>{step}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* 6 Chapter Jump Buttons + Playback, Speed, Sound & Scrubber */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {GUIDE_CHAPTERS.map((chapter) => {
                const isActive = chapter.id === activeChapter.id;
                const isDone = displayProgress >= chapter.end;
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    onClick={() => handleScrub(chapter.start + 0.004)}
                    className={`px-3 py-2 rounded-lg text-left border transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#A78D78]/55 border-[#FFF8EE]/85 text-[#FFF9F0]'
                        : isDone
                        ? 'bg-[#5E4133]/75 border-[#E1D4C2]/45 text-[#F4E6D2]'
                        : 'bg-[#462F24]/65 border-[#E1D4C2]/25 text-[#E1D4C2]/85 hover:border-[#F4E6D2]/55'
                    }`}
                  >
                    <div className="text-[11px] font-medium truncate">{chapter.shortLabel}</div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                {isFinished ? (
                  <button
                    type="button"
                    onClick={handleRewatch}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#291C0E] bg-[#FFF8EE] hover:bg-white rounded-lg transition-colors shadow-sm whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Rewatch
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      guideSoundEngine.unlock();
                      setIsPlaying((v) => !v);
                    }}
                    aria-label={isPlaying ? 'Pause animated guide' : 'Resume animated guide'}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#291C0E] bg-[#FFF8EE] hover:bg-white rounded-lg transition-colors shadow-sm whitespace-nowrap"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        Resume
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleRewatch}
                  aria-label="Restart animated guide from beginning"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#FFF9F0] bg-[#FFF9F0]/15 hover:bg-[#FFF9F0]/25 border border-[#F4E6D2]/35 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Restart
                </button>

                <button
                  type="button"
                  onClick={handleToggleSpeed}
                  aria-label={`Change guide playback speed, currently ${playbackRate}x`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#FFF9F0] bg-[#FFF9F0]/15 hover:bg-[#FFF9F0]/25 border border-[#F4E6D2]/35 rounded-lg transition-colors tabular-nums whitespace-nowrap"
                >
                  <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                  {playbackRate}×
                </button>

                <button
                  type="button"
                  onClick={handleToggleSound}
                  aria-label={muted ? 'Unmute guide sound effects' : 'Mute guide sound effects'}
                  aria-pressed={!muted}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#FFF9F0] bg-[#FFF9F0]/15 hover:bg-[#FFF9F0]/25 border border-[#F4E6D2]/35 rounded-lg transition-colors whitespace-nowrap"
                >
                  {muted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                      Muted
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Sound On
                    </>
                  )}
                </button>
              </div>

              <div className="flex-1 min-w-[160px] flex items-center gap-2.5">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.5}
                  value={displayProgress * 100}
                  onChange={(e) => handleScrub(Number(e.target.value) / 100)}
                  aria-label="Guide playback timeline"
                  className="w-full accent-[#FFF8EE] cursor-pointer h-1.5 rounded-lg bg-[#4A3126]"
                />
                <span className="font-mono text-xs text-[#F4E6D2] tabular-nums shrink-0">
                  {elapsedLabel} / {totalLabel}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
