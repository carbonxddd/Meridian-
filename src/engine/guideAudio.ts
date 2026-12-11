export type GuideSoundCueType =
  | 'intro'
  | 'cursor-slide'
  | 'file-drop'
  | 'node-pop'
  | 'path-trace'
  | 'tx-begin'
  | 'draft-appear'
  | 'tx-rollback'
  | 'cypher-ready'
  | 'complete';

export interface GuideSoundCue {
  id: string;
  at: number; // normalized timeline progress [0, 1]
  type: GuideSoundCueType;
  pitchIndex?: number;
  slideDirection?: 'up' | 'down' | 'across';
}

export const GUIDE_SOUND_CUES: GuideSoundCue[] = [
  // Act 1 (0.00 -> 0.17): Drop file on Home
  { id: 'cue-intro', at: 0.01, type: 'intro' },
  { id: 'cue-slide-home-drag', at: 0.035, type: 'cursor-slide', slideDirection: 'across' },
  { id: 'cue-drop-home', at: 0.095, type: 'file-drop', pitchIndex: 0 },
  { id: 'cue-home-ready', at: 0.135, type: 'cypher-ready' },

  // Act 2 (0.17 -> 0.34): Live Project Map + Risk Findings + Dragging circle
  { id: 'cue-node-1', at: 0.185, type: 'node-pop', pitchIndex: 0 },
  { id: 'cue-node-2', at: 0.205, type: 'node-pop', pitchIndex: 1 },
  { id: 'cue-node-3', at: 0.225, type: 'node-pop', pitchIndex: 2 },
  { id: 'cue-node-4', at: 0.245, type: 'node-pop', pitchIndex: 3 },
  { id: 'cue-node-5', at: 0.265, type: 'node-pop', pitchIndex: 4 },
  { id: 'cue-slide-drag-node', at: 0.295, type: 'cursor-slide', slideDirection: 'across' },

  // Act 3 (0.34 -> 0.51): Trace Risk Finding & Open Library Inspector
  { id: 'cue-slide-risk-click', at: 0.355, type: 'cursor-slide', slideDirection: 'across' },
  { id: 'cue-path-trace', at: 0.39, type: 'path-trace' },
  { id: 'cue-slide-inspect-node', at: 0.435, type: 'cursor-slide', slideDirection: 'down' },
  { id: 'cue-inspect-open', at: 0.465, type: 'node-pop', pitchIndex: 5 },

  // Act 4 (0.51 -> 0.68): Safe Test cut-point & One-Click Undo
  { id: 'cue-slide-safe-cut', at: 0.525, type: 'cursor-slide', slideDirection: 'across' },
  { id: 'cue-tx-begin', at: 0.555, type: 'tx-begin' },
  { id: 'cue-draft-appear', at: 0.585, type: 'draft-appear' },
  { id: 'cue-slide-undo', at: 0.625, type: 'cursor-slide', slideDirection: 'up' },
  { id: 'cue-tx-rollback', at: 0.648, type: 'tx-rollback' },

  // Act 5 (0.68 -> 0.85): Drop file in Report & Ask Plain-English Question
  { id: 'cue-slide-report-tab', at: 0.692, type: 'cursor-slide', slideDirection: 'up' },
  { id: 'cue-drop-report', at: 0.742, type: 'file-drop', pitchIndex: 2 },
  { id: 'cue-slide-ask-btn', at: 0.778, type: 'cursor-slide', slideDirection: 'across' },
  { id: 'cue-report-answer', at: 0.808, type: 'cypher-ready' },

  // Act 6 (0.85 -> 1.00): Drop backup/lockfile in Query Lab & Run Preset Check
  { id: 'cue-slide-lab-tab', at: 0.86, type: 'cursor-slide', slideDirection: 'up' },
  { id: 'cue-drop-lab', at: 0.905, type: 'file-drop', pitchIndex: 4 },
  { id: 'cue-lab-result', at: 0.94, type: 'path-trace' },
  { id: 'cue-complete', at: 0.982, type: 'complete' },
];

/**
 * Pure cue-crossing detector: returns sound cues crossed between prevProgress and nextProgress.
 * Ignores backward scrubs and large scrub jumps (> 0.12) so scrubbing never bursts overlapping audio.
 */
export function getTriggeredAudioCues(
  prevProgress: number,
  nextProgress: number
): GuideSoundCue[] {
  const delta = nextProgress - prevProgress;
  if (delta <= 0 || delta > 0.12) {
    return [];
  }
  return GUIDE_SOUND_CUES.filter(
    (cue) => cue.at > prevProgress && cue.at <= nextProgress
  );
}

// Warm C-major pentatonic frequencies for organic studio chime pops
const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

class GuideSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Ignore autoplay rejection until user gesture
      });
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Smooth pink-tinted noise so sliding sounds feel like warm silk/paper glide, never harsh static
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.08 * white) / 1.08;
      data[i] = last * 3.2;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /** Call directly inside click handlers ("Play Guide") to unlock Web Audio cleanly */
  unlock(): void {
    this.getContext();
  }

  private playTone(
    ctx: AudioContext,
    opts: {
      freq: number;
      endFreq?: number;
      type?: OscillatorType;
      startOffset?: number;
      duration: number;
      volume: number;
    }
  ): void {
    const now = ctx.currentTime + (opts.startOffset ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(opts.freq, now);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, opts.endFreq),
        now + opts.duration
      );
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(opts.volume, now + Math.min(0.018, opts.duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + opts.duration + 0.02);
  }

  /**
   * Soft, airy cursor sliding whoosh using a band-pass filtered noise sweep + whisper sine glide.
   */
  private playCursorSlide(ctx: AudioContext, direction: 'up' | 'down' | 'across' = 'across'): void {
    const now = ctx.currentTime;
    const duration = 0.26;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, now);

    const startFreq = direction === 'up' ? 420 : direction === 'down' ? 1150 : 620;
    const endFreq = direction === 'up' ? 1280 : direction === 'down' ? 460 : 980;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.065);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.start(now);
    src.stop(now + duration + 0.02);

    // Subtle soft sine glide underneath for tactile polish
    this.playTone(ctx, {
      freq: direction === 'up' ? 280 : direction === 'down' ? 420 : 330,
      endFreq: direction === 'up' ? 430 : direction === 'down' ? 260 : 390,
      type: 'sine',
      duration: 0.2,
      volume: 0.022,
    });
  }

  /**
   * Tactile file-drop sound: soft low wooden thud + warm ascending two-tone confirmation chime.
   */
  private playFileDrop(ctx: AudioContext, pitchIndex = 0): void {
    const baseHz = PENTATONIC_HZ[pitchIndex % PENTATONIC_HZ.length];
    // Soft landing thud
    this.playTone(ctx, {
      freq: 185,
      endFreq: 92,
      type: 'sine',
      duration: 0.11,
      volume: 0.095,
    });
    // Crisp rising studio confirmation chime
    this.playTone(ctx, {
      freq: baseHz,
      type: 'triangle',
      startOffset: 0.045,
      duration: 0.22,
      volume: 0.075,
    });
    this.playTone(ctx, {
      freq: baseHz * 1.25,
      type: 'sine',
      startOffset: 0.11,
      duration: 0.28,
      volume: 0.065,
    });
  }

  playCue(cue: GuideSoundCue): void {
    if (this.muted) return;
    const ctx = this.getContext();
    if (!ctx || ctx.state !== 'running') return;

    switch (cue.type) {
      case 'intro': {
        this.playTone(ctx, { freq: 261.63, type: 'sine', duration: 0.55, volume: 0.08 });
        this.playTone(ctx, {
          freq: 392.0,
          type: 'triangle',
          startOffset: 0.07,
          duration: 0.55,
          volume: 0.06,
        });
        this.playTone(ctx, {
          freq: 523.25,
          type: 'sine',
          startOffset: 0.14,
          duration: 0.65,
          volume: 0.07,
        });
        break;
      }
      case 'cursor-slide': {
        this.playCursorSlide(ctx, cue.slideDirection ?? 'across');
        break;
      }
      case 'file-drop': {
        this.playFileDrop(ctx, cue.pitchIndex ?? 0);
        break;
      }
      case 'node-pop': {
        const idx = cue.pitchIndex ?? 0;
        const baseHz = PENTATONIC_HZ[idx % PENTATONIC_HZ.length];
        this.playTone(ctx, {
          freq: baseHz * 0.78,
          endFreq: baseHz,
          type: 'sine',
          duration: 0.16,
          volume: 0.09,
        });
        this.playTone(ctx, {
          freq: baseHz * 2,
          type: 'triangle',
          startOffset: 0.015,
          duration: 0.11,
          volume: 0.03,
        });
        break;
      }
      case 'path-trace': {
        const chord = [523.25, 659.25, 783.99, 1046.5];
        chord.forEach((hz, i) => {
          this.playTone(ctx, {
            freq: hz,
            type: 'sine',
            startOffset: i * 0.085,
            duration: 0.36,
            volume: 0.075,
          });
        });
        break;
      }
      case 'tx-begin': {
        this.playTone(ctx, { freq: 440, type: 'triangle', duration: 0.11, volume: 0.07 });
        this.playTone(ctx, {
          freq: 587.33,
          type: 'sine',
          startOffset: 0.06,
          duration: 0.18,
          volume: 0.065,
        });
        break;
      }
      case 'draft-appear': {
        this.playTone(ctx, {
          freq: 349.23,
          endFreq: 440,
          type: 'triangle',
          duration: 0.18,
          volume: 0.065,
        });
        break;
      }
      case 'tx-rollback': {
        this.playTone(ctx, {
          freq: 698.46,
          endFreq: 392.0,
          type: 'sine',
          duration: 0.28,
          volume: 0.075,
        });
        this.playTone(ctx, {
          freq: 523.25,
          type: 'triangle',
          startOffset: 0.16,
          duration: 0.24,
          volume: 0.05,
        });
        break;
      }
      case 'cypher-ready': {
        this.playTone(ctx, { freq: 659.25, type: 'sine', duration: 0.22, volume: 0.06 });
        this.playTone(ctx, {
          freq: 880.0,
          type: 'sine',
          startOffset: 0.08,
          duration: 0.3,
          volume: 0.065,
        });
        break;
      }
      case 'complete': {
        const notes = [523.25, 659.25, 783.99, 1174.66];
        notes.forEach((hz, i) => {
          this.playTone(ctx, {
            freq: hz,
            type: 'sine',
            startOffset: i * 0.055,
            duration: 0.55,
            volume: 0.065,
          });
        });
        break;
      }
    }
  }
}

export const guideSoundEngine = new GuideSoundEngine();
