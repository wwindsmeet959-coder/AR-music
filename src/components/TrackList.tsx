import type { MouseEvent } from 'react';
import { Clock, Heart, MoreHorizontal } from 'lucide-react';
import { Artwork } from '../data/Artwork';
import { byId, formatDuration } from '../data/catalog';
import type { Track } from '../data/types';
import { useAppStore } from '../store/useAppStore';
import { EqualizerBars } from './cards';

export interface TrackRowsProps {
  trackIds: string[];
  queue?: string[];
  showAlbum?: boolean;
  showHeader?: boolean;
  source?: 'track' | 'queue' | 'playlist';
  playlistId?: string;
  emptyMessage?: string;
  rankOffset?: number;
  /** Rows start a mood radio queue (Home / Search) instead of a fixed queue. */
  radio?: boolean;
}

/** Rows are rendered inside an ARGlassPanel by the caller. */
export function TrackRows({
  trackIds,
  queue,
  showAlbum = true,
  showHeader = true,
  source = 'track',
  playlistId,
  emptyMessage = 'Nothing here yet.',
  rankOffset = 0,
  radio = false,
}: TrackRowsProps) {
  const tracks = trackIds.map((id) => byId.track(id)).filter((t): t is Track => Boolean(t));
  const likedTrackIds = useAppStore((s) => s.likedTrackIds);
  const currentTrackId = useAppStore((s) => s.currentTrackId);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const toggleTrack = useAppStore((s) => s.toggleTrack);
  const toggleRadio = useAppStore((s) => s.toggleRadio);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const setContextMenu = useAppStore((s) => s.setContextMenu);
  const q = queue ?? trackIds;
  const activate = (trackId: string) => (radio ? toggleRadio(trackId) : toggleTrack(trackId, q));

  if (tracks.length === 0) {
    return <div className="track-empty">{emptyMessage}</div>;
  }

  const openMenu = (e: MouseEvent, trackId: string) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setContextMenu({ x: rect.right - 260, y: rect.bottom + 8, trackId, source, playlistId });
  };

  return (
    <div className={`track-table ${showAlbum ? '' : 'track-table--no-album'}`} role="table" aria-label="Tracks">
      {showHeader && (
        <div className="track-row track-row--head" role="row">
          <div className="track-cell track-cell--index" role="columnheader">#</div>
          <div className="track-cell track-cell--art" aria-hidden="true" />
          <div className="track-cell track-cell--title" role="columnheader">Title</div>
          {showAlbum && <div className="track-cell track-cell--album" role="columnheader">Album</div>}
          <div className="track-cell track-cell--mood" role="columnheader">Mood</div>
          <div className="track-cell track-cell--duration" role="columnheader" aria-label="Duration">
            <Clock size={14} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <div className="track-cell track-cell--actions" role="columnheader">
            <span className="sr-only">Actions</span>
          </div>
        </div>
      )}
      <div role="rowgroup">
        {tracks.map((track, i) => {
          const artist = byId.artist(track.artistId);
          const album = byId.album(track.albumId);
          const liked = likedTrackIds.includes(track.id);
          const isCurrent = currentTrackId === track.id;
          return (
            <div
              key={`${track.id}-${i}`}
              className={`track-row ${isCurrent ? 'is-current' : ''}`}
              role="row"
              tabIndex={0}
              aria-label={`${track.title} by ${artist?.name}. ${isCurrent && isPlaying ? 'Now playing' : 'Play'}`}
              onClick={() => activate(track.id)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  activate(track.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ x: e.clientX, y: e.clientY, trackId: track.id, source, playlistId });
              }}
            >
              <div className="track-cell track-cell--index" role="cell">
                {isCurrent ? <EqualizerBars playing={isPlaying} /> : <span>{rankOffset + i + 1}</span>}
              </div>
              <div className="track-cell track-cell--art" role="cell" aria-hidden="true">
                <div className="track-art">
                  <Artwork artStyle={track.artStyle} palette={track.palette} title={track.title} src={track.remote?.artworkUrl} />
                </div>
              </div>
              <div className="track-cell track-cell--title" role="cell">
                <div className="track-title">
                  <span className="track-title__name">{track.title}</span>
                  {track.quality !== 'Lossless' && (
                    <span className={`quality-tag ${track.quality === 'Spatial' ? 'is-spatial' : ''}`}>
                      {track.quality === 'Hi-Res Lossless' ? 'HI-RES' : 'SPATIAL'}
                    </span>
                  )}
                </div>
                <div className="track-artist">{artist?.name}</div>
              </div>
              {showAlbum && (
                <div className="track-cell track-cell--album" role="cell">
                  <button
                    type="button"
                    className="track-album-link"
                    onClick={(e) => {
                      e.stopPropagation();
                      useAppStore.getState().openDetail({ kind: 'album', id: track.albumId });
                    }}
                  >
                    {album?.title}
                  </button>
                </div>
              )}
              <div className="track-cell track-cell--mood" role="cell">
                <span className="mood-tag">{track.mood[0]}</span>
              </div>
              <div className="track-cell track-cell--duration" role="cell">{formatDuration(track.duration)}</div>
              <div className="track-cell track-cell--actions" role="cell">
                <button
                  type="button"
                  className={`row-action ${liked ? 'is-liked' : ''}`}
                  aria-label={liked ? `Remove ${track.title} from Liked Songs` : `Like ${track.title}`}
                  aria-pressed={liked}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLike(track.id);
                  }}
                >
                  <Heart size={17} strokeWidth={1.9} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="row-action"
                  aria-label={`More options for ${track.title}`}
                  onClick={(e) => openMenu(e, track.id)}
                >
                  <MoreHorizontal size={18} strokeWidth={1.9} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
