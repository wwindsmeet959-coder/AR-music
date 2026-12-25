import { useEffect, useState } from 'react';
import { Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import { formatDuration } from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import { ARGlassButton, ARGlassIconButton } from '../glass/ARGlass';
import { ARGlassSlider } from '../glass/ARGlassSlider';

export interface PlayerProgressProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  showTimes?: boolean;
  layer?: number;
}

/** Progress bar with local scrub state so the engine only seeks on commit. */
export function PlayerProgress({ size = 'sm', className = '', showTimes = true, layer = 38 }: PlayerProgressProps) {
  const progress = useAppStore((s) => s.progress);
  const duration = useAppStore((s) => s.duration);
  const currentTrackId = useAppStore((s) => s.currentTrackId);
  const seekTo = useAppStore((s) => s.seekTo);
  const [scrub, setScrub] = useState<number | null>(null);

  useEffect(() => {
    setScrub(null);
  }, [currentTrackId]);

  const safeDur = Math.max(1, duration);
  const value = Math.max(0, Math.min(1, (scrub ?? progress) / safeDur));
  const shown = scrub ?? progress;

  return (
    <div className={`player-progress player-progress--${size} ${className}`}>
      {showTimes && <span className="player-progress__time" aria-hidden="true">{formatDuration(shown)}</span>}
      <ARGlassSlider
        ariaLabel="Playback position"
        value={value}
        onChange={(v) => setScrub(v * safeDur)}
        onCommit={(v) => {
          seekTo(v * safeDur);
          setScrub(null);
        }}
        size={size}
        layer={layer}
        className="player-progress__slider"
        valueText={`${formatDuration(shown)} of ${formatDuration(duration)}`}
      />
      {showTimes && <span className="player-progress__time player-progress__time--total" aria-hidden="true">{formatDuration(duration)}</span>}
    </div>
  );
}

export interface TransportControlsProps {
  size?: 'sm' | 'md' | 'lg';
  layer?: number;
  className?: string;
  /** Hide shuffle/repeat for tight surfaces (e.g. mini-player) */
  minimal?: boolean;
  tone?: 'default' | 'primary';
}

export function TransportControls({ size = 'md', layer = 40, className = '', minimal = false, tone = 'primary' }: TransportControlsProps) {
  const isPlaying = useAppStore((s) => s.isPlaying);
  const shuffle = useAppStore((s) => s.shuffle);
  const repeat = useAppStore((s) => s.repeat);
  const togglePlay = useAppStore((s) => s.togglePlay);
  const next = useAppStore((s) => s.next);
  const previous = useAppStore((s) => s.previous);
  const toggleShuffle = useAppStore((s) => s.toggleShuffle);
  const cycleRepeat = useAppStore((s) => s.cycleRepeat);
  const big = size === 'lg';
  const playSize = big ? 68 : size === 'md' ? 52 : 38;
  const playIcon = big ? 28 : size === 'md' ? 22 : 17;

  return (
    <div className={`transport transport--${size} ${className}`}>
      {!minimal && (
        <ARGlassIconButton
          label={shuffle ? 'Shuffle on' : 'Shuffle off'}
          size={size === 'lg' ? 'md' : 'sm'}
          layer={layer}
          active={shuffle}
          onClick={toggleShuffle}
          className="transport__side"
        >
          <Shuffle size={big ? 19 : 16} strokeWidth={2} aria-hidden="true" />
        </ARGlassIconButton>
      )}
      <ARGlassIconButton label="Previous track" size={size === 'lg' ? 'md' : 'sm'} layer={layer} onClick={previous} className="transport__skip">
        <SkipBack size={big ? 22 : 18} strokeWidth={2} fill="currentColor" aria-hidden="true" />
      </ARGlassIconButton>
      <ARGlassButton
        tone={tone}
        layer={layer + 4}
        active={isPlaying}
        aria-label={isPlaying ? 'Pause' : 'Play'}
        className="transport__play"
        style={{ width: playSize, height: playSize }}
        onClick={togglePlay}
      >
        {isPlaying ? (
          <Pause size={playIcon} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
        ) : (
          <Play size={playIcon} strokeWidth={2.2} fill="currentColor" aria-hidden="true" style={{ marginLeft: big ? 3 : 2 }} />
        )}
      </ARGlassButton>
      <ARGlassIconButton label="Next track" size={size === 'lg' ? 'md' : 'sm'} layer={layer} onClick={() => next(false)} className="transport__skip">
        <SkipForward size={big ? 22 : 18} strokeWidth={2} fill="currentColor" aria-hidden="true" />
      </ARGlassIconButton>
      {!minimal && (
        <ARGlassIconButton
          label={repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat queue' : 'Repeat one'}
          size={size === 'lg' ? 'md' : 'sm'}
          layer={layer}
          active={repeat !== 'off'}
          onClick={cycleRepeat}
          className="transport__side"
        >
          {repeat === 'one' ? (
            <Repeat1 size={big ? 19 : 16} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Repeat size={big ? 19 : 16} strokeWidth={2} aria-hidden="true" />
          )}
        </ARGlassIconButton>
      )}
    </div>
  );
}
