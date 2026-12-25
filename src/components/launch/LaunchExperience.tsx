import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { playLaunchPop, type LaunchSoundHandle } from '../../audio/launchSound';

/**
 * Design timeline authored in "design seconds" (matches the native port):
 *   particle 0.90 → ripples 1.70 → fragments 2.70 → monogram 3.90 →
 *   settle + glass pop 4.90 → fragments out / wordmark 5.70 →
 *   dissolve starts 5.95 → end 6.60.
 * The whole take is scaled uniformly onto the user's configured duration
 * (1.5–4.0 s, default 2.8 s). A brief static monogram fade (~0.55 s) replaces
 * it under reduced motion. Preview ignores reduced motion and always plays
 * the configured full take.
 */
const T_PARTICLE_IN = 0.9;
const T_RIPPLES_IN = 1.7;
const T_FRAGMENTS_IN = 2.7;
const T_LOGO_IN = 3.9;
const T_SETTLE = 4.9;
const T_FRAGMENTS_OUT = 5.7;
const T_WORDMARK_IN = 5.7;
const T_FADE_START = 5.95;
const T_END = 6.6;
const REDUCED_TOTAL_SEC = 0.55;

function clampDuration(durationSec: number): number {
  if (!Number.isFinite(durationSec)) return 2.8;
  return Math.min(4, Math.max(1.5, durationSec));
}

export interface LaunchExperienceProps {
  /** Full take duration in seconds (1.5–4.0). */
  durationSec?: number;
  /** Play the original glass-pop once when the monogram settles. */
  launchSound?: boolean;
  /** Reduced motion: brief static monogram fade instead of the full take. */
  reducedMotion?: boolean;
  /** Settings Preview: replay the configured full take, ignoring reduced motion. */
  preview?: boolean;
  onDone: () => void;
}

export function LaunchExperience({
  durationSec = 2.8,
  launchSound = true,
  reducedMotion = false,
  preview = false,
  onDone,
}: LaunchExperienceProps) {
  const [stage, setStage] = useState(0);
  const totalSec = clampDuration(durationSec);
  // Preview is not the real launch path and deliberately ignores reduced motion.
  const reduced = preview ? false : reducedMotion;
  const scale = totalSec / T_END;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const soundRef = useRef<LaunchSoundHandle | null>(null);
  const finishedRef = useRef(false);
  const nonceRef = useRef(0);

  const stopSound = useCallback(() => {
    soundRef.current?.stop();
    soundRef.current = null;
  }, []);

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    stopSound();
    onDoneRef.current();
  }, [stopSound]);

  useEffect(() => {
    nonceRef.current += 1;
    const nonce = nonceRef.current;
    finishedRef.current = false;
    stopSound();
    setStage(0);

    const timers: number[] = [];
    const at = (designSeconds: number, fn: () => void) => {
      timers.push(window.setTimeout(fn, Math.max(0, designSeconds * scale * 1000)));
    };

    if (reduced) {
      // Static monogram on AMOLED black with a ~0.55 s fade — no sound, no motion scenes.
      const end = window.setTimeout(() => {
        if (nonce === nonceRef.current) finish();
      }, REDUCED_TOTAL_SEC * 1000);
      timers.push(end);
    } else {
      let sounded = false;
      at(T_PARTICLE_IN, () => setStage(1));
      at(T_RIPPLES_IN, () => setStage(2));
      at(T_FRAGMENTS_IN, () => setStage(3));
      at(T_LOGO_IN, () => setStage(4));
      at(T_SETTLE, () => {
        setStage(5);
        if (!sounded && launchSound) {
          sounded = true;
          soundRef.current = playLaunchPop();
        }
      });
      at(T_FRAGMENTS_OUT, () => setStage(6));
      at(T_WORDMARK_IN, () => setStage((s) => (s >= 5 ? 6 : s)));
      at(T_FADE_START, () => setStage(7));
      at(T_END, () => {
        if (nonce === nonceRef.current) finish();
      });
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      stopSound();
    };
    // The take is armed once when this overlay instance appears; settings
    // changes never restart or replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, reduced, totalSec, launchSound]);

  // Escape / Back skips immediately and never leaks to Home or the Settings modal.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [finish]);

  // Swallow stray pointer/touch/wheel input on the launch layer; Skip handles its own click.
  const swallow = (e: React.SyntheticEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('.launch-skip')) return;
    e.stopPropagation();
  };

  const style = { '--launch-scale': scale } as CSSProperties;
  const fades = stage >= 7;

  return (
    <div
      className={`launch-overlay ${fades ? 'is-done' : ''} ${reduced ? 'is-reduced' : ''} ${preview ? 'launch-overlay--preview' : ''}`}
      style={style}
      role="presentation"
      aria-label="AR MUSIC launch experience"
      data-launch-stage={stage}
      data-launch-reduced={reduced ? 'true' : 'false'}
      onPointerDown={swallow}
      onPointerMove={swallow}
      onClick={swallow}
      onWheel={swallow}
      onTouchStart={swallow}
      onTouchMove={swallow}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="launch-scene launch-scene--dark" aria-hidden="true" />

      {!reduced && stage >= 1 && <div className="launch-particle" aria-hidden="true" />}

      {!reduced && stage >= 2 && (
        <div className="launch-ripples" aria-hidden="true">
          <span className="launch-ripple" />
          <span className="launch-ripple launch-ripple--2" />
          <span className="launch-ripple launch-ripple--3" />
        </div>
      )}

      {!reduced && stage >= 3 && (
        <div className={`launch-fragments ${stage >= 6 ? 'is-leaving' : ''}`} aria-hidden="true">
          <span className="launch-fragment launch-fragment--1" />
          <span className="launch-fragment launch-fragment--2" />
          <span className="launch-fragment launch-fragment--3" />
          <span className="launch-fragment launch-fragment--4" />
        </div>
      )}

      {reduced ? (
        <div className="launch-logo-wrap launch-logo-wrap--reduced" aria-hidden="true">
          <img src="/icons/ar-icon-512.png" alt="" className="launch-logo launch-logo--reduced" />
        </div>
      ) : (
        stage >= 4 && (
          <div className="launch-logo-wrap" aria-hidden="true">
            <img
              src="/icons/ar-icon-512.png"
              alt=""
              className={`launch-logo ${stage >= 5 ? 'is-settled' : ''}`}
            />
            {stage >= 5 && <div className="launch-logo-sweep" />}
          </div>
        )
      )}

      {!reduced && stage >= 6 && (
        <div className="launch-wordmark" aria-hidden="true">
          AR MUSIC
        </div>
      )}

      <button
        type="button"
        className="launch-skip"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          finish();
        }}
        aria-label="Skip launch animation"
      >
        Skip
      </button>
    </div>
  );
}
