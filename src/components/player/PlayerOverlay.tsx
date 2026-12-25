import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  ListMusic,
  Maximize2,
  Mic2,
  MoreHorizontal,
  Radio,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { Artwork } from '../../data/Artwork';
import { byId, formatDuration } from '../../data/catalog';
import type { Track } from '../../data/types';
import { LYRIC_STYLES } from '../../lyrics/types';
import { useLyrics } from '../../lyrics/useLyrics';
import { LyricsView } from '../lyrics/LyricsView';
import { selectCurrentTrack, useAppStore } from '../../store/useAppStore';
import { ARGlassIconButton, ARGlassPanel } from '../glass/ARGlass';
import { ARGlassScrim } from '../glass/ARGlassScrim';
import { ARGlassVolumeControl } from '../glass/ARGlassVolumeControl';
import { EqualizerBars } from '../cards';
import { NowPlayingArtwork } from '../NowPlayingArtwork';
import { PlayerProgress, TransportControls } from './controls';
import { Visualizer } from './Visualizer';
import { QueueList } from './QueueList';
import { withPlayerTransition } from '../../utils/viewTransition';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

/** Touch gestures on the player overlay: swipe down to minimize, swipe up to expand. */
function usePlayerSwipe(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let sx = 0;
    let sy = 0;
    let touch: Touch | null = null;
    const onStart = (e: TouchEvent) => {
      touch = e.touches[0];
      sx = touch.clientX;
      sy = touch.clientY;
    };
    const onEnd = (e: TouchEvent) => {
      if (!touch) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      touch = null;
      if (Math.abs(dy) > 70 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        if (dy > 0) {
          useAppStore.getState().closePlayer();
        } else {
          useAppStore.getState().openPlayer();
        }
      } else if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx > 0) useAppStore.getState().previous();
        else useAppStore.getState().next(false);
      }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchend', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchend', onEnd);
    };
  }, [ref]);
}

/** Full-screen Now Playing player with artwork transitions, lyrics and queue. */
export function PlayerOverlay() {
  const open = useAppStore((s) => s.playerOpen);
  const closePlayer = useAppStore((s) => s.closePlayer);
  const track = useAppStore(selectCurrentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const progress = useAppStore((s) => s.progress);
  const duration = useAppStore((s) => s.duration);
  const queueOpen = useAppStore((s) => s.queueOpen);
  const setQueueOpen = useAppStore((s) => s.setQueueOpen);
  const liked = useAppStore((s) => s.likedTrackIds.includes(track.id));
  const downloaded = useAppStore((s) => s.downloadedTrackIds.includes(track.id));
  const downloading = useAppStore((s) => s.downloadingTrackIds.includes(track.id));
  const toggleLike = useAppStore((s) => s.toggleLike);
  const toggleDownload = useAppStore((s) => s.toggleDownload);
  const openDetail = useAppStore((s) => s.openDetail);
  const seekTo = useAppStore((s) => s.seekTo);
  const setSidebar = useAppStore((s) => s.setContextMenu);
  const showToast = useAppStore((s) => s.showToast);
  const visualizer = useAppStore((s) => s.settings.visualizer);
  const speed = useAppStore((s) => s.settings.playbackSpeed);
  const setPlaybackRate = useAppStore((s) => s.setPlaybackRate);
  const crossfade = useAppStore((s) => s.settings.crossfade);
  const gapless = useAppStore((s) => s.settings.gapless);
  const source = useAppStore((s) => s.source);
  const providerName = useAppStore((s) => s.providerName);
  const playbackError = useAppStore((s) => s.playbackError);
  const openLyrics = useAppStore((s) => s.openLyrics);

  const artist = byId.artist(track.artistId);
  const album = byId.album(track.albumId);

  // Escape closes the queue sheet first, then the player.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (useAppStore.getState().lyricsOpen) return; // lyric screen owns Escape while it is up
      if (e.key === 'Escape') {
        if (useAppStore.getState().queueOpen) setQueueOpen(false);
        else closePlayer();
      }
      if (e.key === ' ' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        useAppStore.getState().togglePlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closePlayer, setQueueOpen]);

  // Lock background scrolling while open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Swipe gestures (registered before the early return so hook order stays stable).
  const overlayRef = useRef<HTMLDivElement | null>(null);
  usePlayerSwipe(overlayRef);

  if (!open) return null;

  const minimize = () => withPlayerTransition(() => useAppStore.getState().closePlayer());

  return (
    <div ref={overlayRef} className="player-overlay" role="dialog" aria-modal="true" aria-label={`Now playing ${track.title}`}>
      <header className="player-overlay__top">
        <ARGlassIconButton label="Minimize player" size="md" layer={46} onClick={minimize}>
          <ChevronDown size={22} strokeWidth={2} aria-hidden="true" />
        </ARGlassIconButton>
        <div className="player-overlay__heading">
          <span className="eyebrow">Now playing</span>
          <span className="player-overlay__source">
            {isPlaying ? <EqualizerBars playing /> : <Radio size={13} aria-hidden="true" />}
            {providerName || 'AR Stream'}
          </span>
        </div>
        <div className="player-overlay__top-actions">
          <ARGlassIconButton label="Open full-screen lyrics" size="md" layer={46} onClick={openLyrics}>
            <Mic2 size={19} strokeWidth={1.9} aria-hidden="true" />
          </ARGlassIconButton>
          <ARGlassIconButton
            label={queueOpen ? 'Hide queue' : 'Show queue'}
            size="md"
            layer={46}
            active={queueOpen}
            onClick={() => setQueueOpen(!queueOpen)}
          >
            <ListMusic size={19} strokeWidth={1.9} aria-hidden="true" />
          </ARGlassIconButton>
        </div>
      </header>

      <div className="player-overlay__body">
        <section className="player-overlay__stage" aria-label="Artwork">
          <div className="player-overlay__art-glow" style={{ background: `radial-gradient(circle at 40% 35%, ${track.palette.glow}, ${track.palette.accent} 42%, transparent 72%)` }} aria-hidden="true" />
          <div
            className="player-overlay__art"
            role="button"
            tabIndex={0}
            aria-label={`More options for ${track.title}`}
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setSidebar({ x: r.right - 260, y: r.bottom + 8, trackId: track.id, source: 'track' });
            }}
          >
            <NowPlayingArtwork track={track} />
          </div>
          <div className="player-overlay__chips">
            <span className="chip chip--glass">
              {track.remote ? 'AR Stream' : track.quality === 'Hi-Res Lossless' ? 'Hi-Res Lossless' : track.quality === 'Spatial' ? 'Spatial Audio' : 'Lossless'}
            </span>
            {track.remote ? (
              <>
                <span className="chip">High quality</span>
                {track.mood?.[0] && <span className="chip">{track.mood[0]}</span>}
                {track.remote.artistNames.length > 0 && <span className="chip">{track.remote.artistNames.slice(0, 2).join(' & ')}</span>}
              </>
            ) : (
              <>
                <span className="chip">{track.mood[0]}</span>
                <span className="chip">AR Stream</span>
              </>
            )}
          </div>
          {visualizer && (
            <div className="player-overlay__viz">
              <Visualizer playing={isPlaying} palette={track.palette} variant="wave" />
            </div>
          )}
        </section>

        <section className="player-overlay__side" aria-label="Playback">
          <ARGlassPanel
            kind="panel"
            layer={30}
            radius={36}
            mode="card"
            dragStrength={0.05}
            className="player-card"
            look={{ frost: 0.94, reflection: 1.05, thickness: 1.12, shadow: 1.2, tint: 0.1, dim: 0.1, bloom: 0.52 }}
          >
            <div className="player-card__head">
              <div className="player-card__titles">
                <div className="eyebrow">{album?.kind} · {album?.year}</div>
                <h1 className="player-card__title">{track.title}</h1>
                <div className="player-card__sub">
                  <button type="button" className="inline-link inline-link--strong" onClick={() => artist && openDetail({ kind: 'artist', id: artist.id })}>
                    {artist?.name}
                  </button>
                  <span className="dot-sep" aria-hidden="true">·</span>
                  <button type="button" className="inline-link" onClick={() => album && openDetail({ kind: 'album', id: album.id })}>
                    {album?.title}
                  </button>
                </div>
              </div>
              <div className="player-card__head-actions">
                <ARGlassIconButton
                  label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                  size="md"
                  layer={44}
                  active={liked}
                  className={`like-btn ${liked ? 'is-liked' : ''}`}
                  onClick={() => toggleLike(track.id)}
                >
                  <Heart size={18} strokeWidth={1.9} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
                </ARGlassIconButton>
                <ARGlassIconButton
                  label={`More options for ${track.title}`}
                  size="md"
                  layer={44}
                  onClick={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setSidebar({ x: r.right - 260, y: r.bottom + 8, trackId: track.id, source: 'track' });
                  }}
                >
                  <MoreHorizontal size={19} strokeWidth={1.9} aria-hidden="true" />
                </ARGlassIconButton>
              </div>
            </div>

            {playbackError && (
              <div className="playback-error" role="alert">
                <span>{playbackError}</span>
                <button type="button" className="text-link text-link--sm" onClick={() => useAppStore.getState().restartCurrent()}>
                  Retry
                </button>
              </div>
            )}

            <PlayerProgress size="md" className="player-card__progress" layer={44} />

            <TransportControls size="lg" layer={44} className="player-card__transport" />

            <div className="player-card__util">
              <ARGlassVolumeControl size="sm" sliderSize="sm" className="player-card__volume" />
              <div className="player-card__tags">
                <span className="status-chip" title="Playback speed">{speed === 1 ? '1× speed' : `${speed}× speed`}</span>
                {crossfade > 0 && <span className="status-chip">Crossfade {Math.round(crossfade)}s</span>}
                {gapless && <span className="status-chip">Gapless</span>}
              </div>
            </div>

            <div className="player-card__rule" aria-hidden="true" />

            <LyricsPane track={track} onSeek={(t) => seekTo(t)} />

            <div className="player-card__foot">
              <div className="speed-pills" role="group" aria-label="Playback speed">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`speed-pill ${Math.abs(speed - s) < 0.01 ? 'is-active' : ''}`}
                    onClick={() => {
                      setPlaybackRate(s);
                      showToast(s === 1 ? 'Normal playback speed' : `Playback speed ${s}×`);
                    }}
                    aria-pressed={Math.abs(speed - s) < 0.01}
                  >
                    {s}×
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="text-link text-link--sm"
                disabled={downloading}
                title="High-quality audio saved on this device"
                onClick={() => {
                  void toggleDownload(track.id);
                }}
              >
                {downloaded ? 'Downloaded' : downloading ? 'Downloading…' : 'Download'}
              </button>
            </div>
          </ARGlassPanel>
        </section>

        <section className="player-overlay__queue-col" aria-label="Up next queue">
          <div className="player-overlay__queue-head">
            <span className="eyebrow">Up next</span>
            <h2 className="player-overlay__queue-title">Up next</h2>
          </div>
          <QueueList />
        </section>
      </div>

      {queueOpen && <QueueSheet onClose={() => setQueueOpen(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lyrics
// ---------------------------------------------------------------------------

function LyricsPane({ track, onSeek }: { track: Track; onSeek: (t: number) => void }) {
  const lyricStyle = useAppStore((s) => s.settings.lyricStyle);
  const openLyrics = useAppStore((s) => s.openLyrics);
  const { doc, loading, error, retry } = useLyrics(track);
  const styleInfo = LYRIC_STYLES.find((s) => s.id === lyricStyle) ?? LYRIC_STYLES[0];
  const syncLabel = doc?.status === 'synced' ? (doc.hasWordSync ? `word-synced · ${styleInfo.label}` : `synced · ${styleInfo.label}`) : doc?.status === 'plain' ? 'plain text' : styleInfo.label;

  return (
    <div className="lyrics-pane">
      <div className="lyrics-pane__head">
        <div className="lyrics-pane__title">
          <span className="eyebrow">Lyrics</span>
          <span className="lyrics-pane__style">{syncLabel}</span>
        </div>
        <button
          type="button"
          className="text-link text-link--sm lyrics-pane__expand"
          onClick={openLyrics}
          aria-label="Open full-screen lyrics with lyric styles"
        >
          <Maximize2 size={13} strokeWidth={2} aria-hidden="true" />
          <span>Lyric screen</span>
        </button>
      </div>
      <div className="lyrics-pane__body">
        <LyricsView track={track} doc={doc} loading={loading} error={error} onRetry={retry} onSeek={onSeek} style={lyricStyle} variant="compact" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Queue sheet
// ---------------------------------------------------------------------------

function QueueSheet({ onClose }: { onClose: () => void }) {
  const queue = useAppStore((s) => s.queue);
  const queueIndex = useAppStore((s) => s.queueIndex);
  const currentTrackId = useAppStore((s) => s.currentTrackId);
  const playFromQueue = useAppStore((s) => s.playFromQueue);
  const removeFromQueue = useAppStore((s) => s.removeFromQueue);
  const clearQueue = useAppStore((s) => s.clearQueue);
  const setContextMenu = useAppStore((s) => s.setContextMenu);
  const radioActive = useAppStore((s) => s.radioActive);
  const radioLoading = useAppStore((s) => s.radioLoading);
  const radioError = useAppStore((s) => s.radioError);
  const retryRadio = useAppStore((s) => s.retryRadio);
  const [tab, setTab] = useState<'queue' | 'info'>('queue');
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="queue-layer">
      <ARGlassScrim id="queue-scrim" layer={64} variant="sheet" className="queue-scrim" onClick={onClose} />
      <ARGlassPanel
        kind="panel"
        layer={70}
        radius={34}
        mode="card"
        dragStrength={0.05}
        className="queue-sheet"
        role="dialog"
        aria-label="Playback queue"
        look={{ frost: 0.96, reflection: 1.02, thickness: 1.12, shadow: 1.35, tint: 0.11, dim: 0.12, bloom: 0.45 }}
      >
        <header className="queue-sheet__head">
          <div>
            <div className="eyebrow">Playback</div>
            <h2 className="queue-sheet__title">In the queue</h2>
          </div>
          <ARGlassIconButton label="Close queue" size="sm" layer={88} onClick={onClose}>
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </ARGlassIconButton>
        </header>
        <div className="queue-sheet__count">
          {queue.length} tracks · {Math.max(0, queue.length - queueIndex - 1)} up next
          {radioActive ? ` · Mood radio${radioLoading ? ' · adding more…' : ''}` : ''}
        </div>
        <div className="queue-sheet__list">
          <QueueList />
        </div>
        <footer className="queue-sheet__foot">
          {confirmClear ? (
            <span className="queue-clear-confirm">
              Clear all?
              <button type="button" className="text-link text-link--sm" onClick={() => { clearQueue(); setConfirmClear(false); onClose(); }}>
                Yes
              </button>
              <button type="button" className="text-link text-link--sm" onClick={() => setConfirmClear(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button type="button" className="text-link text-link--sm" onClick={() => setConfirmClear(true)}>
              Clear queue
            </button>
          )}
          <div className="segmented segmented--sm" role="tablist" aria-label="Queue details">
            <button type="button" role="tab" aria-selected={tab === 'queue'} className={tab === 'queue' ? 'is-active' : ''} onClick={() => setTab('queue')}>Queue</button>
            <button type="button" role="tab" aria-selected={tab === 'info'} className={tab === 'info' ? 'is-active' : ''} onClick={() => setTab('info')}>Info</button>
          </div>
        </footer>
        {tab === 'info' && (
          <div className="queue-sheet__info">
            <p>Songs are found and streamed in high quality through AR Stream, with audio proxied by the local backend. Downloaded songs are stored on this device for offline listening.</p>
            <p>Lyrics are matched by title, artist, album and duration via LRCLIB. Queue and library state are stored in your browser.</p>
            {radioError && (
              <p role="alert">
                Radio: {radioError}{' '}
                <button type="button" className="text-link text-link--sm" onClick={retryRadio}>
                  Try again
                </button>
              </p>
            )}
          </div>
        )}
      </ARGlassPanel>
    </div>
  );
}
