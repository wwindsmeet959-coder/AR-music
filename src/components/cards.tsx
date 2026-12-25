import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { ArrowUpRight, Pause, Play } from 'lucide-react';
import { Artwork } from '../data/Artwork';
import { artists, byId, tracks } from '../data/catalog';
import type { ArtStyle, Palette, Playlist } from '../data/types';
import { useAppStore, type UserPlaylist } from '../store/useAppStore';
import { ARGlassCard, ARGlassIconButton } from './glass/ARGlass';

// ---------------------------------------------------------------------------
// PlayButton — the transport button reused across cards and headers
// ---------------------------------------------------------------------------

export interface PlayButtonProps {
  trackId: string;
  queue?: string[];
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'default' | 'primary' | 'ghost';
  label?: string;
  layer?: number;
  className?: string;
  /** Start a mood radio queue instead of playing the supplied collection queue. */
  radio?: boolean;
}

export function PlayButton({ trackId, queue, size = 'md', tone = 'primary', label, layer = 40, className = '', radio = false }: PlayButtonProps) {
  const isCurrent = useAppStore((s) => s.currentTrackId === trackId);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const toggleTrack = useAppStore((s) => s.toggleTrack);
  const toggleRadio = useAppStore((s) => s.toggleRadio);
  const active = isCurrent && isPlaying;
  const text = label ?? (active ? 'Pause' : 'Play');
  const iconSize = size === 'xs' ? 14 : size === 'sm' ? 16 : size === 'md' ? 19 : size === 'lg' ? 24 : 28;
  return (
    <ARGlassIconButton
      label={text}
      size={size}
      tone={tone}
      layer={layer}
      active={active}
      className={`play-btn ${className}`}
      onClick={(e) => {
        e.stopPropagation();
        if (radio) toggleRadio(trackId);
        else toggleTrack(trackId, queue);
      }}
    >
      {active ? (
        <Pause size={iconSize} strokeWidth={2.1} fill="currentColor" aria-hidden="true" />
      ) : (
        <Play size={iconSize} strokeWidth={2.1} fill="currentColor" aria-hidden="true" style={{ marginLeft: size === 'xs' ? 1 : 2 }} />
      )}
    </ARGlassIconButton>
  );
}

// ---------------------------------------------------------------------------
// SectionHeader
// ---------------------------------------------------------------------------

export function SectionHeader({
  eyebrow,
  title,
  subtitle,
  actionLabel,
  onAction,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="section-head">
      <div className="section-head__copy">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h2 className="section-head__title">{title}</h2>
        {subtitle && <p className="section-head__sub">{subtitle}</p>}
      </div>
      {actionLabel && onAction && (
        <button type="button" className="text-link" onClick={onAction}>
          <span>{actionLabel}</span>
          <ArrowUpRight size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Media Card primitives
// ---------------------------------------------------------------------------

function stop(e: MouseEvent) {
  e.stopPropagation();
}

function activateOnKey(e: KeyboardEvent, fn: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
}

export interface AlbumCardProps {
  albumId: string;
  size?: 'md' | 'sm' | 'lg';
  showArtist?: boolean;
  badge?: string;
}

export function AlbumCard({ albumId, size = 'md', showArtist = true, badge }: AlbumCardProps) {
  const album = byId.album(albumId);
  const openDetail = useAppStore((s) => s.openDetail);
  if (!album) return null;
  const artist = byId.artist(album.artistId);
  const queue = album.trackIds;
  const open = () => openDetail({ kind: 'album', id: album.id });
  return (
    <ARGlassCard
      className={`media-card media-card--album media-card--${size}`}
      radius={26}
      layer={12}
      role="button"
      tabIndex={0}
      aria-label={`Open album ${album.title} by ${artist?.name}`}
      onClick={open}
      onKeyDown={(e) => activateOnKey(e, open)}
    >
      <div className="media-card__art">
        <Artwork artStyle={album.artStyle} palette={album.palette} title={album.title} src={album.remote?.artworkUrl} />
        {badge && <span className="media-card__badge">{badge}</span>}
        <div className="media-card__play" onClick={stop}>
          <PlayButton trackId={queue[0]} queue={queue} size={size === 'sm' ? 'sm' : 'md'} layer={40} label={`Play ${album.title}`} />
        </div>
      </div>
      <div className="media-card__meta">
        <div className="media-card__title">{album.title}</div>
        {showArtist && <div className="media-card__sub">{artist?.name}</div>}
        <div className="media-card__foot">
          <span>{album.year}</span>
          <span className="dot-sep" aria-hidden="true">·</span>
          <span>{album.kind}</span>
          <span className="media-card__quality">{album.quality === 'Hi-Res Lossless' ? 'HI-RES' : album.quality === 'Spatial' ? 'SPATIAL' : 'LOSSLESS'}</span>
        </div>
      </div>
    </ARGlassCard>
  );
}

export interface PlaylistLike {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  curator?: string;
  palette: Palette;
  artStyle: ArtStyle;
  trackIds: string[];
}

export function PlaylistCard({ playlist, isUser = false, size = 'md', badge }: { playlist: Playlist | UserPlaylist | PlaylistLike; isUser?: boolean; size?: 'md' | 'sm' | 'lg'; badge?: string }) {
  const openDetail = useAppStore((s) => s.openDetail);
  const list = 'title' in playlist ? playlist : null;
  const title = list ? list.title : (playlist as UserPlaylist).name;
  const subtitle = list ? list.subtitle : (playlist as UserPlaylist).description;
  const open = () => openDetail({ kind: isUser ? 'userPlaylist' : 'playlist', id: playlist.id });
  const queue = playlist.trackIds.length ? playlist.trackIds : undefined;
  return (
    <ARGlassCard
      className={`media-card media-card--playlist media-card--${size}`}
      radius={26}
      layer={12}
      role="button"
      tabIndex={0}
      aria-label={`Open playlist ${title}`}
      onClick={open}
      onKeyDown={(e) => activateOnKey(e, open)}
    >
      <div className="media-card__art media-card__art--playlist">
        <Artwork artStyle={playlist.artStyle} palette={playlist.palette} title={title} />
        <span className="media-card__badge">{badge ?? (isUser ? 'YOURS' : 'PLAYLIST')}</span>
        {queue && (
          <div className="media-card__play" onClick={stop}>
            <PlayButton trackId={queue[0]} queue={queue} size={size === 'sm' ? 'sm' : 'md'} layer={40} label={`Play ${title}`} />
          </div>
        )}
      </div>
      <div className="media-card__meta">
        <div className="media-card__title">{title}</div>
        <div className="media-card__sub clamp-2">{subtitle}</div>
        <div className="media-card__foot">
          <span>{playlist.trackIds.length} {playlist.trackIds.length === 1 ? 'track' : 'tracks'}</span>
          {list?.curator && (<><span className="dot-sep" aria-hidden="true">·</span><span>{list.curator}</span></>)}
        </div>
      </div>
    </ARGlassCard>
  );
}

export function ArtistCard({ artistId, badge }: { artistId: string; badge?: string }) {
  const artist = byId.artist(artistId);
  const openDetail = useAppStore((s) => s.openDetail);
  const openPlayer = useAppStore((s) => s.openPlayer);
  if (!artist) return null;
  const artistTracks = tracks.filter((t) => t.artistId === artist.id).map((t) => t.id);
  const open = () => openDetail({ kind: 'artist', id: artist.id });
  return (
    <ARGlassCard
      className="artist-card"
      radius={30}
      layer={12}
      role="button"
      tabIndex={0}
      aria-label={`Open artist ${artist.name}`}
      onClick={open}
      onKeyDown={(e) => activateOnKey(e, open)}
    >
      <div className="artist-card__portrait">
        <Artwork artStyle={artistTracks[0] ? byId.track(artistTracks[0])!.artStyle : 'orbit'} palette={artist.palette} title={artist.name} rounded src={artist.remote?.artworkUrl} />
        {badge && <span className="media-card__badge">{badge}</span>}
        {artistTracks.length > 0 && (
          <div className="media-card__play artist-card__play" onClick={stop}>
            <PlayButton trackId={artistTracks[0]} queue={artistTracks} size="sm" layer={40} label={`Play ${artist.name}`} />
          </div>
        )}
      </div>
      <div className="artist-card__name">{artist.name}</div>
      <div className="artist-card__meta">{artist.genres[0]} · {artist.monthlyListeners >= 1_000_000 ? `${(artist.monthlyListeners / 1_000_000).toFixed(1)}M` : `${Math.round(artist.monthlyListeners / 1000)}K`} listeners</div>
      <button
        type="button"
        className="artist-card__more"
        onClick={(e) => {
          e.stopPropagation();
          open();
        }}
      >
        View artist
      </button>
      <span className="sr-only" onClick={openPlayer} />
    </ARGlassCard>
  );
}

export function TrackCard({ trackId, queue, rank, badge, radio = false }: { trackId: string; queue?: string[]; rank?: number; badge?: string; radio?: boolean }) {
  const track = byId.track(trackId);
  const openDetail = useAppStore((s) => s.openDetail);
  if (!track) return null;
  const artist = byId.artist(track.artistId);
  const q = queue ?? [trackId];
  const open = () => openDetail({ kind: 'album', id: track.albumId });
  return (
    <ARGlassCard
      className="media-card media-card--track"
      radius={26}
      layer={12}
      role="button"
      tabIndex={0}
      aria-label={`Open ${track.title} by ${artist?.name}`}
      onClick={open}
      onKeyDown={(e) => activateOnKey(e, open)}
    >
      <div className="media-card__art">
        <Artwork artStyle={track.artStyle} palette={track.palette} title={track.title} src={track.remote?.artworkUrl} />
        {typeof rank === 'number' && <span className="media-card__rank">{String(rank).padStart(2, '0')}</span>}
        {badge && <span className="media-card__badge">{badge}</span>}
        <div className="media-card__play" onClick={stop}>
          <PlayButton trackId={track.id} queue={q} size="md" layer={40} label={`Play ${track.title}`} radio={radio} />
        </div>
      </div>
      <div className="media-card__meta">
        <div className="media-card__title">{track.title}</div>
        <div className="media-card__sub">{artist?.name}</div>
        <div className="media-card__foot">
          <span>{byId.album(track.albumId)?.title}</span>
          <span className="media-card__quality">{track.quality === 'Hi-Res Lossless' ? 'HI-RES' : track.quality === 'Spatial' ? 'SPATIAL' : 'LOSSLESS'}</span>
        </div>
      </div>
    </ARGlassCard>
  );
}

// ---------------------------------------------------------------------------
// Small shared morsels
// ---------------------------------------------------------------------------

export function EqualizerBars({ playing }: { playing: boolean }) {
  return (
    <span className={`eq-bars ${playing ? 'is-playing' : ''}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

export function ArtworkFrame({ artStyle, palette, title, className = '', children }: { artStyle: ArtStyle; palette: Palette; title: string; className?: string; children?: ReactNode }) {
  return (
    <div className={`art-frame ${className}`}>
      <Artwork artStyle={artStyle} palette={palette} title={title} />
      {children}
    </div>
  );
}
