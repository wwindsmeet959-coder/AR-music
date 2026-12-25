import { useState } from 'react';
import { Heart, ListMusic, Maximize2, Mic2, Radio } from 'lucide-react';
import { Artwork } from '../../data/Artwork';
import { byId, formatDuration } from '../../data/catalog';
import { selectCurrentTrack, useAppStore } from '../../store/useAppStore';
import { ARGlassIconButton, ARGlassPanel } from '../glass/ARGlass';
import { ARGlassVolumeControl } from '../glass/ARGlassVolumeControl';
import { EqualizerBars } from '../cards';
import { PlayerProgress, TransportControls } from './controls';
import { Visualizer } from './Visualizer';

/** Desktop right-hand Now Playing dock. */
export function NowPlayingDock() {
  const track = useAppStore(selectCurrentTrack);
  const currentTrackId = useAppStore((s) => s.currentTrackId);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const queue = useAppStore((s) => s.queue);
  const queueIndex = useAppStore((s) => s.queueIndex);
  const source = useAppStore((s) => s.source);
  const liked = useAppStore((s) => s.likedTrackIds.includes(currentTrackId ?? ''));
  const openPlayer = useAppStore((s) => s.openPlayer);
  const setQueueOpen = useAppStore((s) => s.setQueueOpen);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const openDetail = useAppStore((s) => s.openDetail);
  const playFromQueue = useAppStore((s) => s.playFromQueue);
  const visualizer = useAppStore((s) => s.settings.visualizer);
  const openLyrics = useAppStore((s) => s.openLyrics);
  const providerName = useAppStore((s) => s.providerName);
  const playbackError = useAppStore((s) => s.playbackError);
  const showArtist = useAppStore((s) => s.settings.visualizer);
  const [volumeOpen, setVolumeOpen] = useState(false);
  void showArtist;

  if (!currentTrackId || !byId.track(currentTrackId)) {
    return (
      <ARGlassPanel as="aside" kind="panel" layer={10} radius={34} mode="card" className="now-dock now-dock--empty" look={{ frost: 1.4, reflection: 1.2, thickness: 1.3, shadow: 1.3, tint: 0.08 }} aria-label="Now playing">
        <div className="eyebrow">Now playing</div><div className="now-dock__empty-mark">♫</div><h2>Nothing playing yet</h2><p>Find a song and it will appear here.</p>
      </ARGlassPanel>
    );
  }
  const artist = byId.artist(track.artistId);
  const album = byId.album(track.albumId);
  const upNext = queue.slice(queueIndex + 1, queueIndex + 4).map((id, i) => ({ id, index: queueIndex + 1 + i })).filter((u) => Boolean(byId.track(u.id)));

  const openQueue = () => {
    openPlayer();
    setTimeout(() => setQueueOpen(true), 60);
  };

  return (
    <ARGlassPanel
      as="aside"
      kind="panel"
      layer={10}
      radius={34}
      mode="card"
      dragStrength={0.045}
      className="now-dock"
      look={{ frost: 1.35, reflection: 1.2, thickness: 1.3, shadow: 1.3, tint: 0.05, bloom: 0.55 }}
      aria-label="Now playing"
    >
      <header className="now-dock__head">
        <div>
          <div className="eyebrow">Now playing</div>
          <div className="now-dock__source">
            {isPlaying ? <EqualizerBars playing /> : <Radio size={13} aria-hidden="true" />}
            <span className={playbackError ? 'now-dock__error' : undefined} title={playbackError ?? providerName}>
              {playbackError ?? (providerName || 'AR Stream')}
            </span>
          </div>
        </div>
        <ARGlassIconButton label="Open full player" size="sm" layer={30} onClick={openPlayer}>
          <Maximize2 size={16} strokeWidth={1.9} aria-hidden="true" />
        </ARGlassIconButton>
      </header>

      <button type="button" className="now-dock__art-btn" onClick={openPlayer} aria-label={`Open full player for ${track.title}`}>
        <div className={`now-dock__art ${isPlaying ? 'is-playing' : ''}`}>
          <Artwork artStyle={track.artStyle} palette={track.palette} title={track.title} src={track.remote?.artworkUrl} />
          <span className="now-dock__quality">{track.quality === 'Hi-Res Lossless' ? 'HI-RES LOSSLESS' : track.quality === 'Spatial' ? 'SPATIAL AUDIO' : 'LOSSLESS'}</span>
        </div>
      </button>

      <div className="now-dock__meta">
        <div className="now-dock__title-row">
          <div className="now-dock__title">{track.title}</div>
          <ARGlassIconButton
            label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
            size="sm"
            layer={30}
            active={liked}
            onClick={() => toggleLike(track.id)}
            className={`like-btn ${liked ? 'is-liked' : ''}`}
          >
            <Heart size={17} strokeWidth={1.9} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
          </ARGlassIconButton>
        </div>
        <div className="now-dock__sub">
          <button type="button" className="inline-link" onClick={() => artist && openDetail({ kind: 'artist', id: artist.id })}>
            {artist?.name}
          </button>
          <span className="dot-sep" aria-hidden="true">·</span>
          <button type="button" className="inline-link" onClick={() => album && openDetail({ kind: 'album', id: album.id })}>
            {album?.title}
          </button>
        </div>
      </div>

      <PlayerProgress size="sm" />

      <TransportControls size="md" className="now-dock__transport" />

      <div className="now-dock__util">
        <div className="now-dock__volume">
          <ARGlassVolumeControl />
          <button
            type="button"
            className="icon-text-btn"
            onClick={() => setVolumeOpen((v) => !v)}
            aria-expanded={volumeOpen}
            aria-label="Toggle volume panel"
            style={{ display: 'none' }}
          >
            Volume
          </button>
        </div>
        <div className="now-dock__util-actions">
          <button type="button" className="queue-chip" onClick={openLyrics} aria-label={`Open lyrics for ${track.title}`}>
            <Mic2 size={15} strokeWidth={1.9} aria-hidden="true" />
            <span>Lyrics</span>
          </button>
          <button type="button" className="queue-chip" onClick={openQueue} aria-label={`Open queue, ${queue.length} tracks`}>
            <ListMusic size={15} strokeWidth={1.9} aria-hidden="true" />
            <span>Queue</span>
            <span className="queue-chip__count">{queue.length}</span>
          </button>
        </div>
      </div>

      <div className="now-dock__viz">
        {visualizer ? (
          <Visualizer playing={isPlaying} palette={track.palette} bars={40} />
        ) : (
          <div className="now-dock__viz-off">Visualizer off in Settings</div>
        )}
      </div>

      <div className="now-dock__upnext">
        <div className="now-dock__upnext-head">
          <span className="eyebrow">Up next</span>
          <button type="button" className="text-link text-link--sm" onClick={openQueue}>
            View queue
          </button>
        </div>
        {upNext.length === 0 ? (
          <div className="now-dock__upnext-empty">End of queue · {queue.length} track{queue.length === 1 ? '' : 's'} played from this list</div>
        ) : (
          <ul className="upnext-list">
            {upNext.map(({ id, index }) => {
              const t = byId.track(id)!;
              const a = byId.artist(t.artistId);
              return (
                <li key={`${id}-${index}`}>
                  <button type="button" className="upnext-row" onClick={() => playFromQueue(index)} aria-label={`Play ${t.title} by ${a?.name}`}>
                    <span className="upnext-row__art">
                      <Artwork artStyle={t.artStyle} palette={t.palette} title={t.title} src={t.remote?.artworkUrl} />
                    </span>
                    <span className="upnext-row__meta">
                      <span className="upnext-row__title">{t.title}</span>
                      <span className="upnext-row__sub">{a?.name}</span>
                    </span>
                    <span className="upnext-row__dur">{formatDuration(t.duration)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ARGlassPanel>
  );
}
