import { ChevronUp, Pause, Play, SkipForward } from 'lucide-react';
import { Artwork } from '../../data/Artwork';
import { byId } from '../../data/catalog';
import { selectCurrentTrack, useAppStore } from '../../store/useAppStore';
import { ARGlassIconButton, ARGlassPanel } from '../glass/ARGlass';

/**
 * Floating mini-player used on tablet and mobile. Tapping the body expands the
 * shared Now Playing surface (full-screen player) with a continuous transition.
 */
export function MiniPlayer() {
  const track = useAppStore(selectCurrentTrack);
  const currentTrackId = useAppStore((s) => s.currentTrackId);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const progress = useAppStore((s) => s.progress);
  const duration = Math.max(1, useAppStore((s) => s.duration));
  const playerOpen = useAppStore((s) => s.playerOpen);
  const togglePlay = useAppStore((s) => s.togglePlay);
  const next = useAppStore((s) => s.next);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const pct = Math.max(0, Math.min(100, (progress / duration) * 100));
  if (!currentTrackId || !byId.track(currentTrackId)) return null;
  const artist = byId.artist(track.artistId);

  return (
    <ARGlassPanel
      kind="panel"
      layer={58}
      radius={30}
      mode="card"
      dragStrength={0.06}
      className={`mini-player ${playerOpen ? 'is-hidden' : ''}`}
      active={isPlaying}
      activeGlow={0.35}
      look={{ frost: 1.35, reflection: 1.2, thickness: 1.3, shadow: 1.3, tint: 0.06, dim: 0.2, bloom: 0.55 }}
      aria-label="Mini player"
    >
      <button
        type="button"
        className="mini-player__main"
        onClick={openPlayer}
        aria-label={`Open player for ${track.title} by ${artist?.name}`}
      >
        <span className="mini-player__art" aria-hidden="true">
          <Artwork artStyle={track.artStyle} palette={track.palette} title={track.title} src={track.remote?.artworkUrl} />
        </span>
        <span className="mini-player__meta">
          <span className="mini-player__title">{track.title}</span>
          <span className="mini-player__sub">{artist?.name}</span>
        </span>
      </button>
      <div className="mini-player__controls">
        <button
          type="button"
          className="mini-player__play"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <Pause size={19} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
          ) : (
            <Play size={19} strokeWidth={2.2} fill="currentColor" aria-hidden="true" style={{ marginLeft: 2 }} />
          )}
        </button>
        <button
          type="button"
          className="mini-player__skip"
          onClick={(e) => {
            e.stopPropagation();
            next(false);
          }}
          aria-label="Next track"
        >
          <SkipForward size={19} strokeWidth={2} fill="currentColor" aria-hidden="true" />
        </button>
        <ARGlassIconButton label="Expand player" size="xs" layer={72} interactive={false} onClick={openPlayer} className="mini-player__expand">
          <ChevronUp size={17} strokeWidth={2.2} aria-hidden="true" />
        </ARGlassIconButton>
      </div>
      <span className="mini-player__progress" aria-hidden="true">
        <span className="mini-player__progress-fill" style={{ width: `${pct}%`, background: track.palette.accent }} />
      </span>
    </ARGlassPanel>
  );
}
