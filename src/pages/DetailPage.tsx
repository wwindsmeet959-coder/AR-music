import {
  ArrowLeft,
  Check,
  Disc3,
  Heart,
  ListMusic,
  Mic2,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash2,
  Users,
} from 'lucide-react';
import { Artwork } from '../data/Artwork';
import { albums, artistTracks, artists, byId, formatDuration, formatListeners, playlists, tracks } from '../data/catalog';
import type { ArtStyle, Palette, Track } from '../data/types';
import { useAppStore } from '../store/useAppStore';
import { ARGlassButton, ARGlassIconButton, ARGlassPanel } from '../components/glass/ARGlass';
import { AlbumCard, PlaylistCard, SectionHeader, TrackCard } from '../components/cards';
import { TrackRows } from '../components/TrackList';

interface DetailModel {
  kindLabel: string;
  title: string;
  byline: string;
  description: string;
  palette: Palette;
  artStyle: ArtStyle;
  trackIds: string[];
  round?: boolean;
  meta: string[];
  editorial?: string;
  coverUrl?: string;
  isRemote?: boolean;
}

export function DetailPage() {
  const detail = useAppStore((s) => s.detail);
  const closeDetail = useAppStore((s) => s.closeDetail);
  const likedIds = useAppStore((s) => s.likedTrackIds);
  const savedAlbumIds = useAppStore((s) => s.savedAlbumIds);
  const followedArtistIds = useAppStore((s) => s.followedArtistIds);
  const userPlaylists = useAppStore((s) => s.userPlaylists);
  const openDetail = useAppStore((s) => s.openDetail);
  const playTrack = useAppStore((s) => s.playTrack);
  const playShuffled = useAppStore((s) => s.playShuffled);
  const toggleSaveAlbum = useAppStore((s) => s.toggleSaveAlbum);
  const toggleFollowArtist = useAppStore((s) => s.toggleFollowArtist);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const deletePlaylist = useAppStore((s) => s.deletePlaylist);
  const showToast = useAppStore((s) => s.showToast);

  if (!detail) return null;

  let model: DetailModel | null = null;
  let albumId: string | null = null;
  let artistId: string | null = null;
  let userPlaylistId: string | null = null;
  let catalogPlaylistId: string | null = null;

  if (detail.kind === 'album') {
    const al = byId.album(detail.id);
    if (al) {
      const ar = byId.artist(al.artistId);
      albumId = al.id;
      artistId = al.artistId;
      const total = al.trackIds.reduce((sum, id) => sum + (byId.track(id)?.duration ?? 0), 0);
      model = {
        kindLabel: al.kind,
        title: al.title,
        byline: ar?.name ?? 'Unknown artist',
        description: al.editorial ?? `${al.kind} by ${ar?.name}. ${al.year}.`,
        palette: al.palette,
        artStyle: al.artStyle,
        trackIds: al.trackIds,
        meta: [`${al.year}`, `${al.trackIds.length} ${al.trackIds.length === 1 ? 'track' : 'tracks'}`, formatDuration(total), al.quality],
        editorial: al.editorial,
        coverUrl: al.remote?.artworkUrl,
        isRemote: Boolean(al.remote),
      };
    }
  } else if (detail.kind === 'playlist') {
    const p = byId.playlist(detail.id);
    if (p) {
      catalogPlaylistId = p.id;
      model = {
        kindLabel: 'Playlist',
        title: p.title,
        byline: p.curator,
        description: p.description,
        palette: p.palette,
        artStyle: p.artStyle,
        trackIds: p.trackIds,
        meta: [`${p.trackIds.length} tracks`, p.subtitle],
      };
    }
  } else if (detail.kind === 'userPlaylist') {
    const p = userPlaylists.find((x) => x.id === detail.id);
    if (p) {
      userPlaylistId = p.id;
      const total = p.trackIds.reduce((sum, id) => sum + (byId.track(id)?.duration ?? 0), 0);
      model = {
        kindLabel: 'Your playlist',
        title: p.name,
        byline: 'Alex Mercer',
        description: p.description || 'Personal playlist',
        palette: p.palette,
        artStyle: p.artStyle,
        trackIds: p.trackIds,
        meta: [`${p.trackIds.length} ${p.trackIds.length === 1 ? 'track' : 'tracks'}`, formatDuration(total)],
      };
    }
  } else if (detail.kind === 'artist') {
    const ar = byId.artist(detail.id);
    if (ar) {
      const list = artistTracks(ar.id);
      const disc = albums.filter((a) => a.artistId === ar.id);
      artistId = ar.id;
      model = {
        kindLabel: 'Artist',
        title: ar.name,
        byline: ar.remote ? `${list.length} ${list.length === 1 ? 'song' : 'songs'} streaming on AR Stream` : `${formatListeners(ar.monthlyListeners)} monthly listeners`,
        description: ar.tagline,
        palette: ar.palette,
        artStyle: disc[0]?.artStyle ?? list[0]?.artStyle ?? 'orbit',
        trackIds: list.map((t) => t.id),
        round: true,
        meta: [...ar.genres, ...(ar.remote ? ['Streamed on AR Stream'] : [`${disc.length} ${disc.length === 1 ? 'release' : 'releases'}`])],
        coverUrl: ar.remote?.artworkUrl ?? list[0]?.remote?.artworkUrl,
        isRemote: Boolean(ar.remote),
      };
    }
  }

  if (!model) {
    return (
      <div className="page">
        <ARGlassPanel kind="panel" layer={12} radius={30} className="empty-state">
          <h2 className="empty-state__title">This page has moved</h2>
          <p className="empty-state__copy">The release or playlist you were looking for is no longer in the catalog.</p>
          <ARGlassButton size="md" layer={30} onClick={closeDetail}>Go back</ARGlassButton>
        </ARGlassPanel>
      </div>
    );
  }

  const list = model.trackIds.map((id) => byId.track(id)).filter((t): t is Track => Boolean(t));
  const isAlbumSaved = albumId ? savedAlbumIds.includes(albumId) : false;
  const isFollowing = artistId ? followedArtistIds.includes(artistId) : false;
  const allLiked = list.length > 0 && list.every((t) => likedIds.includes(t.id));
  const queue = model.trackIds;

  const relatedAlbums = albumId
    ? albums.filter((a) => {
        if (a.id === albumId) return false;
        const current = byId.album(albumId);
        return a.artistId === current?.artistId || (a.year >= 2025 && a.quality === current?.quality);
      }).slice(0, 4)
    : [];
  const morePlaylists = playlists.filter((p) => p.id !== catalogPlaylistId).slice(0, 4);
  const artistAlbums = artistId ? albums.filter((a) => a.artistId === artistId) : [];
  const suggestions = model.trackIds.length
    ? [...tracks].sort((a, b) => Number(model!.trackIds.includes(a.id)) - Number(model!.trackIds.includes(b.id))).slice(0, 4)
    : tracks.slice(0, 4);

  return (
    <div className={`page page--detail page--detail-${detail.kind}`}>
      <div className="detail-nav">
        <ARGlassButton size="sm" layer={30} onClick={closeDetail} aria-label="Go back">
          <ArrowLeft size={16} strokeWidth={2.1} aria-hidden="true" />
          <span>Back</span>
        </ARGlassButton>
        <span className="detail-nav__crumb">{model.kindLabel}</span>
      </div>

      <ARGlassPanel
        kind="panel"
        layer={14}
        radius={38}
        mode="card"
        dragStrength={0.055}
        className={`detail-hero ${model.round ? 'detail-hero--round' : ''}`}
        look={{ frost: 0.86, reflection: 1.08, thickness: 1.16, shadow: 1.28, tint: 0.085, bloom: 0.58, refraction: 0.95 }}
      >
        <div className="detail-hero__art-wrap">
          <div className="detail-hero__glow" style={{ background: `radial-gradient(circle at 50% 45%, ${model.palette.accent}, transparent 68%)` }} aria-hidden="true" />
          <div className="detail-hero__art">
            <Artwork artStyle={model.artStyle} palette={model.palette} title={model.title} rounded={model.round} src={model.coverUrl} />
          </div>
        </div>
        <div className="detail-hero__copy">
          <div className="eyebrow">{model.kindLabel} · {model.isRemote ? 'AR Stream · live catalogue' : 'Your library'}</div>
          <h1 className="detail-hero__title">{model.title}</h1>
          <div className="detail-hero__byline">
            {artistId ? (
              <button type="button" className="inline-link inline-link--strong" onClick={() => openDetail({ kind: 'artist', id: artistId! })}>
                {model.byline}
              </button>
            ) : (
              <span>{model.byline}</span>
            )}
            <span className="dot-sep" aria-hidden="true">·</span>
            {model.meta.map((m, i) => (
              <span key={`${m}-${i}`} className="detail-hero__meta-item">
                {m}
                {i < model.meta.length - 1 && <span className="dot-sep" aria-hidden="true">·</span>}
              </span>
            ))}
          </div>
          {model.editorial && <p className="detail-hero__editorial">“{model.editorial}”</p>}
          <p className="detail-hero__desc">{model.description}</p>
          <div className="detail-hero__actions">
            <ARGlassButton tone="primary" size="lg" layer={34} disabled={!queue.length} onClick={() => queue.length && playTrack(queue[0], queue)}>
              <Play size={18} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
              <span>Play</span>
            </ARGlassButton>
            <ARGlassButton size="lg" layer={34} disabled={!queue.length} onClick={() => playShuffled(queue)}>
              <Shuffle size={17} strokeWidth={2.1} aria-hidden="true" />
              <span>Shuffle</span>
            </ARGlassButton>
            {albumId && (
              <ARGlassButton size="lg" layer={34} active={isAlbumSaved} onClick={() => toggleSaveAlbum(albumId!)}>
                {isAlbumSaved ? <Check size={17} strokeWidth={2.2} aria-hidden="true" /> : <Plus size={17} strokeWidth={2.2} aria-hidden="true" />}
                <span>{isAlbumSaved ? 'Saved' : 'Save album'}</span>
              </ARGlassButton>
            )}
            {artistId && (
              <ARGlassButton size="lg" layer={34} active={isFollowing} onClick={() => toggleFollowArtist(artistId!)}>
                {isFollowing ? <Check size={17} strokeWidth={2.2} aria-hidden="true" /> : <Plus size={17} strokeWidth={2.2} aria-hidden="true" />}
                <span>{isFollowing ? 'Following' : 'Follow'}</span>
              </ARGlassButton>
            )}
            {list.length > 0 && (
              <ARGlassIconButton
                label={allLiked ? 'Remove all from Liked Songs' : 'Like all songs'}
                size="lg"
                layer={34}
                active={allLiked}
                className={`like-btn ${allLiked ? 'is-liked' : ''}`}
                onClick={() => {
                  const s = useAppStore.getState();
                  const allThere = list.every((t) => s.likedTrackIds.includes(t.id));
                  list.forEach((t) => {
                    const has = s.likedTrackIds.includes(t.id);
                    if (allThere ? has : !has) s.toggleLike(t.id);
                  });
                  showToast(allThere ? 'Removed from Liked Songs' : `Liked ${list.length} songs`, 'success');
                }}
              >
                <Heart size={19} strokeWidth={1.9} fill={allLiked ? 'currentColor' : 'none'} aria-hidden="true" />
              </ARGlassIconButton>
            )}
            {userPlaylistId && (
              <ARGlassIconButton
                label="Delete playlist"
                size="lg"
                layer={34}
                onClick={() => {
                  deletePlaylist(userPlaylistId!);
                  closeDetail();
                }}
              >
                <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
              </ARGlassIconButton>
            )}
          </div>
        </div>
      </ARGlassPanel>

      {/* ------------------------------------------------------- Track list */}
      <section className="section section--tight" aria-label="Tracks">
        <SectionHeader
          eyebrow={list.length ? `${list.length} ${list.length === 1 ? 'track' : 'tracks'}` : 'Empty'}
          title={userPlaylistId ? 'In this playlist' : detail.kind === 'artist' ? 'Popular tracks' : 'Track list'}
        />
        {list.length === 0 ? (
          <ARGlassPanel kind="panel" layer={12} radius={32} className="empty-state empty-state--compact" look={{ frost: 0.94, reflection: 0.86, shadow: 0.9, tint: 0.085 }}>
            <div className="empty-state__icon" aria-hidden="true"><ListMusic size={24} strokeWidth={1.7} /></div>
            <h3 className="empty-state__title">This playlist is waiting for its first song</h3>
            <p className="empty-state__copy">Open any track’s ••• menu and choose “Add to playlist” — or use the suggestions below.</p>
            <ARGlassButton size="md" tone="primary" layer={30} onClick={() => useAppStore.getState().navigate('search')}>
              Find songs to add
            </ARGlassButton>
          </ARGlassPanel>
        ) : (
          <ARGlassPanel kind="panel" layer={12} radius={32} mode="card" dragStrength={0.04} className="list-panel" look={{ frost: 0.98, reflection: 0.92, thickness: 1.04, shadow: 0.96, tint: 0.08 }}>
            <TrackRows
              trackIds={model.trackIds}
              queue={queue}
              showAlbum={detail.kind !== 'album'}
              source={catalogPlaylistId || userPlaylistId ? 'playlist' : 'track'}
              playlistId={catalogPlaylistId ?? userPlaylistId ?? undefined}
            />
          </ARGlassPanel>
        )}
      </section>

      {/* -------------------------------------------------- Related content */}
      {detail.kind === 'album' && relatedAlbums.length > 0 && (
        <section className="section" aria-label="More like this">
          <SectionHeader eyebrow="Keep listening" title="More like this" />
          <div className="card-grid card-grid--4">
            {relatedAlbums.map((a) => (
              <AlbumCard key={a.id} albumId={a.id} />
            ))}
          </div>
        </section>
      )}

      {detail.kind === 'artist' && artistAlbums.length > 0 && (
        <section className="section" aria-label="Discography">
          <SectionHeader eyebrow="Discography" title={`Releases by ${model.title}`} />
          <div className="card-grid card-grid--4">
            {artistAlbums.map((a) => (
              <AlbumCard key={a.id} albumId={a.id} />
            ))}
          </div>
        </section>
      )}

      {detail.kind === 'playlist' && (
        <section className="section" aria-label="More playlists">
          <SectionHeader eyebrow="From the AR editors" title="More playlists" />
          <div className="card-grid card-grid--4">
            {morePlaylists.map((p) => (
              <PlaylistCard key={p.id} playlist={p} />
            ))}
          </div>
        </section>
      )}

      {detail.kind === 'userPlaylist' && (
        <section className="section" aria-label="Suggested songs">
          <SectionHeader eyebrow="Tap ••• on a song to add it" title="Songs to add" />
          <div className="card-grid card-grid--4">
            {suggestions.map((t) => (
              <TrackCard key={t.id} trackId={t.id} queue={suggestions.map((x) => x.id)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
