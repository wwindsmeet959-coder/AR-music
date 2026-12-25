import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  ArrowUpRight,
  Disc3,
  Download,
  Heart,
  LayoutGrid,
  List,
  ListMusic,
  Mic2,
  Play,
  Plus,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import { Artwork } from '../data/Artwork';
import { artists, byId, playlists } from '../data/catalog';
import type { Track } from '../data/types';
import { listOfflineAudioRecords, type OfflineAudioRecord } from '../audio/offlineStore';
import { useAppStore, type LibraryTab } from '../store/useAppStore';
import { ARGlassButton, ARGlassPanel } from '../components/glass/ARGlass';
import { AlbumCard, ArtistCard, PlaylistCard, SectionHeader, TrackCard } from '../components/cards';
import { TrackRows } from '../components/TrackList';

type SortKey = 'recent' | 'title' | 'artist' | 'duration';

const TABS: { key: LibraryTab; label: string; icon: typeof Heart }[] = [
  { key: 'liked', label: 'Liked Songs', icon: Heart },
  { key: 'playlists', label: 'Playlists', icon: ListMusic },
  { key: 'albums', label: 'Albums', icon: Disc3 },
  { key: 'artists', label: 'Artists', icon: Mic2 },
  { key: 'downloads', label: 'Downloads', icon: Download },
];

function norm(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function LibraryPage() {
  const tab = useAppStore((s) => s.libraryTab);
  const setTab = useAppStore((s) => s.setLibraryTab);
  const likedIds = useAppStore((s) => s.likedTrackIds);
  const savedAlbumIds = useAppStore((s) => s.savedAlbumIds);
  const followedArtistIds = useAppStore((s) => s.followedArtistIds);
  const downloadedIds = useAppStore((s) => s.downloadedTrackIds);
  const userPlaylists = useAppStore((s) => s.userPlaylists);
  const recentlyPlayedIds = useAppStore((s) => s.recentlyPlayedIds);
  const setPlaylistModalOpen = useAppStore((s) => s.setPlaylistModalOpen);
  const openDetail = useAppStore((s) => s.openDetail);
  const openPlayer = useAppStore((s) => s.openPlayer);

  const counts: Record<LibraryTab, number> = {
    liked: likedIds.length,
    playlists: userPlaylists.length,
    albums: savedAlbumIds.length,
    artists: followedArtistIds.length,
    downloads: downloadedIds.length,
  };

  const recentIds = recentlyPlayedIds.filter((id) => byId.track(id)).slice(0, 8);

  return (
    <div className="page page--library">
      <header className="page-head">
        <div>
          <div className="eyebrow">Your collection</div>
          <h1 className="page-title">Your <em>Library.</em></h1>
        </div>
        <div className="page-head__actions">
          <ARGlassButton tone="primary" size="md" layer={30} onClick={() => setPlaylistModalOpen(true)}>
            <Plus size={17} strokeWidth={2.2} aria-hidden="true" />
            <span>New playlist</span>
          </ARGlassButton>
        </div>
      </header>

      <div className="library-tabs" role="tablist" aria-label="Library sections">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`filter-pill library-tabs__pill ${tab === key ? 'is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            <Icon size={15} strokeWidth={2} fill={key === 'liked' && tab === key ? 'currentColor' : 'none'} aria-hidden="true" />
            <span>{label}</span>
            <span className="filter-pill__count">{counts[key]}</span>
          </button>
        ))}
      </div>

      {tab === 'liked' && (
        <LikedTab
          likedIds={likedIds}
          recentIds={recentIds}
          onOpen={(id) => openDetail({ kind: 'album', id })}
          onNewPlaylist={() => setPlaylistModalOpen(true)}
          onOpenQueue={() => openDetail({ kind: 'playlist', id: 'pl-liquid-mornings' })}
        />
      )}

      {tab === 'playlists' && <PlaylistsTab />}

      {tab === 'albums' && (
        <section className="section section--tight" aria-label="Saved albums">
          <SectionHeader eyebrow={`${savedAlbumIds.length} saved`} title="Saved albums" />
          {savedAlbumIds.length === 0 ? (
            <EmptyLibrary
              title="No saved albums yet"
              copy="Tap the save button on any album page and it will wait for you here."
              actionLabel="Browse new releases"
              onAction={() => useAppStore.getState().navigate('home')}
            />
          ) : (
            <div className="card-grid card-grid--4">
              {savedAlbumIds.map((id) => (
                <AlbumCard key={id} albumId={id} />
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'artists' && (
        <section className="section section--tight" aria-label="Followed artists">
          <SectionHeader eyebrow={`${followedArtistIds.length} following`} title="Artists you follow" />
          {followedArtistIds.length === 0 ? (
            <EmptyLibrary
              title="You're not following anyone yet"
              copy="Follow an artist from their page to keep up with new releases."
              actionLabel="Explore artists"
              onAction={() => useAppStore.getState().navigate('search')}
            />
          ) : (
            <div className="artist-grid">
              {followedArtistIds.map((id) => (
                <ArtistCard key={id} artistId={id} />
              ))}
            </div>
          )}
          <div className="section-gap" />
          <SectionHeader eyebrow="More to discover" title="Artists in the catalog" />
          <div className="artist-grid artist-grid--dense">
            {artists
              .filter((a) => !followedArtistIds.includes(a.id))
              .slice(0, 6)
              .map((a) => (
                <ArtistCard key={a.id} artistId={a.id} />
              ))}
          </div>
        </section>
      )}

      {tab === 'downloads' && <DownloadsTab downloadedIds={downloadedIds} />}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// ---------------------------------------------------------------------------
// Downloads tab — real high-quality audio kept on this device
// ---------------------------------------------------------------------------

function DownloadsTab({ downloadedIds }: { downloadedIds: string[] }) {
  const [records, setRecords] = useState<Record<string, OfflineAudioRecord>>({});
  const idKey = downloadedIds.join('|');

  useEffect(() => {
    let alive = true;
    void listOfflineAudioRecords().then((list) => {
      if (!alive) return;
      const map: Record<string, OfflineAudioRecord> = {};
      for (const rec of list) if (rec?.videoId) map[rec.videoId] = rec;
      setRecords(map);
    });
    return () => {
      alive = false;
    };
  }, [idKey]);

  const ids = downloadedIds.filter((id) => Boolean(byId.track(id)));
  const files = ids
    .map((id) => {
      const videoId = byId.track(id)?.remote?.videoId;
      return videoId ? records[videoId] : undefined;
    })
    .filter((rec): rec is OfflineAudioRecord => Boolean(rec));
  const totalBytes = files.reduce((sum, rec) => sum + (rec.size || 0), 0);
  const qualities = [...new Set(files.map((rec) => rec.quality).filter(Boolean))];

  return (
    <section className="section section--tight" aria-label="Downloads">
      <ARGlassPanel kind="panel" layer={12} radius={32} className="downloads-note" look={{ frost: 0.92, reflection: 0.88, shadow: 0.95, tint: 0.09 }}>
        <div className="downloads-note__badge">
          <Download size={16} strokeWidth={2} aria-hidden="true" />
          <span>High-quality offline audio</span>
        </div>
        <p>
          Downloading saves the best audio stream as a real file on this device and keeps a copy inside AR MUSIC so it plays even without a
          connection.
          {files.length > 0 && (
            <>
              {' '}
              <strong>
                {files.length} {files.length === 1 ? 'song' : 'songs'}
              </strong>
              {totalBytes > 0 && <> · {formatBytes(totalBytes)}</>}
              {qualities.length > 0 && <> · {qualities.slice(0, 2).join(' / ')}</>}
            </>
          )}
        </p>
      </ARGlassPanel>
      <SectionHeader eyebrow={`${ids.length} ${ids.length === 1 ? 'song' : 'songs'} on this device`} title="Available offline" />
      {ids.length === 0 ? (
        <EmptyLibrary
          title="No downloads yet"
          copy="Open the full player or a song’s menu and choose “Download” to save high-quality audio for offline listening."
          actionLabel="Find songs"
          onAction={() => useAppStore.getState().navigate('search')}
        />
      ) : (
        <ARGlassPanel kind="panel" layer={12} radius={32} mode="card" dragStrength={0.04} className="list-panel" look={{ frost: 0.98, reflection: 0.92, thickness: 1.04, shadow: 0.96, tint: 0.08 }}>
          <TrackRows trackIds={ids} queue={ids} />
        </ARGlassPanel>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Liked Songs tab with sort / filter / grid-list controls
// ---------------------------------------------------------------------------

function LikedTab({
  likedIds,
  recentIds,
  onOpen,
  onNewPlaylist,
}: {
  likedIds: string[];
  recentIds: string[];
  onOpen: (albumId: string) => void;
  onNewPlaylist: () => void;
  onOpenQueue: () => void;
}) {
  const [sort, setSort] = useState<SortKey>('recent');
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [filter, setFilter] = useState('');
  const playShuffled = useAppStore((s) => s.playShuffled);
  const playTrack = useAppStore((s) => s.playTrack);

  const sorted = useMemo(() => {
    const q = norm(filter.trim());
    const list = likedIds
      .map((id) => byId.track(id))
      .filter((t): t is Track => Boolean(t))
      .filter((t) => {
        if (!q) return true;
        const a = byId.artist(t.artistId);
        const al = byId.album(t.albumId);
        return norm(`${t.title} ${a?.name ?? ''} ${al?.title ?? ''} ${t.mood.join(' ')}`).includes(q);
      });
    const copy = [...list];
    switch (sort) {
      case 'title':
        copy.sort((a, b) => a.title.localeCompare(b.title));
        break;
      case 'artist':
        copy.sort((a, b) => (byId.artist(a.artistId)?.name ?? '').localeCompare(byId.artist(b.artistId)?.name ?? ''));
        break;
      case 'duration':
        copy.sort((a, b) => b.duration - a.duration);
        break;
      default:
        break; // 'recent' keeps liked order (newest like first)
    }
    return copy;
  }, [likedIds, sort, filter]);

  const ids = sorted.map((t) => t.id);
  const totalSeconds = sorted.reduce((sum, t) => sum + t.duration, 0);
  const totalLabel = `${Math.floor(totalSeconds / 60)} min`;

  return (
    <section className="section section--tight" aria-label="Liked songs">
      <ARGlassPanel
        kind="panel"
        layer={14}
        radius={36}
        mode="card"
        dragStrength={0.05}
        className="liked-hero"
        look={{ frost: 0.88, reflection: 1.08, thickness: 1.14, shadow: 1.22, tint: 0.08, bloom: 0.56 }}
      >
        <div className="liked-hero__tile" aria-hidden="true" style={{ background: 'linear-gradient(140deg, #F6D9D6 0%, #D99391 46%, #7B3F62 100%)' }}>
          <Heart size={46} strokeWidth={1.6} fill="rgba(255,255,255,0.92)" color="rgba(255,255,255,0.92)" />
          <span className="liked-hero__tile-sheen" />
        </div>
        <div className="liked-hero__copy">
          <div className="eyebrow">Playlist · Auto-updating</div>
          <h2 className="liked-hero__title">Liked Songs</h2>
          <p className="liked-hero__sub">
            {likedIds.length} {likedIds.length === 1 ? 'song' : 'songs'} · {totalLabel} · Everything you’ve hearted, in one calm place.
          </p>
          <div className="liked-hero__actions">
            <ARGlassButton tone="primary" size="md" layer={34} onClick={() => ids[0] && playTrack(ids[0], ids)} disabled={!ids.length}>
              <Play size={17} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
              <span>Play</span>
            </ARGlassButton>
            <ARGlassButton tone="default" size="md" layer={34} onClick={() => playShuffled(ids)} disabled={!ids.length}>
              <Shuffle size={16} strokeWidth={2.1} aria-hidden="true" />
              <span>Shuffle</span>
            </ARGlassButton>
            <ARGlassButton tone="ghost" size="md" layer={34} onClick={onNewPlaylist}>
              <Plus size={16} strokeWidth={2.1} aria-hidden="true" />
              <span>New playlist</span>
            </ARGlassButton>
          </div>
        </div>
      </ARGlassPanel>

      <div className="library-toolbar">
        <div className="library-toolbar__search">
          <Search size={16} strokeWidth={1.9} aria-hidden="true" />
          <input
            type="search"
            value={filter}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setFilter(e.target.value)}
            placeholder="Filter liked songs by title, artist, album or mood"
            aria-label="Filter liked songs"
            className="toolbar-input"
          />
          {filter && (
            <button type="button" className="toolbar-clear" aria-label="Clear filter" onClick={() => setFilter('')}>
              <X size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="library-toolbar__controls">
          <label className="select-wrap">
            <span className="sr-only">Sort liked songs</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="select-glass" aria-label="Sort liked songs">
              <option value="recent">Recently liked</option>
              <option value="title">Title A–Z</option>
              <option value="artist">Artist A–Z</option>
              <option value="duration">Longest first</option>
            </select>
          </label>
          <div className="view-toggle" role="group" aria-label="Layout">
            <button type="button" className={`view-toggle__btn ${view === 'list' ? 'is-active' : ''}`} aria-pressed={view === 'list'} aria-label="List view" onClick={() => setView('list')}>
              <List size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <button type="button" className={`view-toggle__btn ${view === 'grid' ? 'is-active' : ''}`} aria-pressed={view === 'grid'} aria-label="Grid view" onClick={() => setView('grid')}>
              <LayoutGrid size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {ids.length === 0 ? (
        <EmptyLibrary
          title={likedIds.length === 0 ? 'Songs you like live here' : 'No liked songs match that filter'}
          copy={likedIds.length === 0 ? 'Tap the heart on any track and it will appear in this list.' : 'Try a different word, or clear the filter to see everything.'}
          actionLabel={likedIds.length === 0 ? 'Find something to love' : 'Clear filter'}
          onAction={() => (likedIds.length === 0 ? useAppStore.getState().navigate('search') : setFilter(''))}
        />
      ) : view === 'list' ? (
        <ARGlassPanel kind="panel" layer={12} radius={32} mode="card" dragStrength={0.04} className="list-panel" look={{ frost: 0.98, reflection: 0.92, thickness: 1.04, shadow: 0.96, tint: 0.08 }}>
          <TrackRows trackIds={ids} queue={ids} showHeader rankOffset={0} />
        </ARGlassPanel>
      ) : (
        <div className="card-grid card-grid--4 card-grid--tracks">
          {ids.map((id) => (
            <TrackCard key={id} trackId={id} queue={ids} />
          ))}
        </div>
      )}

      {recentIds.length > 0 && (
        <div className="library-recent">
          <SectionHeader eyebrow="Recently played" title="Back in rotation" />
          <div className="rail rail--continue">
            {recentIds.map((id) => {
              const t = byId.track(id)!;
              const a = byId.artist(t.artistId);
              return (
                <ARGlassPanel key={id} kind="card" layer={12} radius={26} mode="card" dragStrength={0.14} className="continue-card" look={{ frost: 0.98, reflection: 1.04, thickness: 1.06, shadow: 1.02, tint: 0.085, bloom: 0.46 }}>
                  <button type="button" className="continue-card__art" onClick={() => onOpen(t.albumId)} aria-label={`Open ${t.title}`}>
                    <Artwork artStyle={t.artStyle} palette={t.palette} title={t.title} src={t.remote?.artworkUrl} />
                    <span className="continue-card__play" aria-hidden="true"><ArrowUpRight size={18} strokeWidth={2.2} /></span>
                  </button>
                  <div className="continue-card__meta">
                    <div className="continue-card__title">{t.title}</div>
                    <div className="continue-card__sub">{a?.name}</div>
                  </div>
                </ARGlassPanel>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Playlists tab
// ---------------------------------------------------------------------------

function PlaylistsTab() {
  const userPlaylists = useAppStore((s) => s.userPlaylists);
  const setPlaylistModalOpen = useAppStore((s) => s.setPlaylistModalOpen);
  const openDetail = useAppStore((s) => s.openDetail);
  const deletePlaylist = useAppStore((s) => s.deletePlaylist);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const playTrack = useAppStore((s) => s.playTrack);
  void openPlayer;

  return (
    <>
      <section className="section section--tight" aria-label="Your playlists">
        <SectionHeader eyebrow={`${userPlaylists.length} personal ${userPlaylists.length === 1 ? 'playlist' : 'playlists'}`} title="Made by you" />
        <div className="card-grid card-grid--4">
          <button type="button" className="new-playlist-tile" onClick={() => setPlaylistModalOpen(true)} aria-label="Create a new playlist">
            <span className="new-playlist-tile__plus" aria-hidden="true"><Plus size={26} strokeWidth={1.8} /></span>
            <span className="new-playlist-tile__title">New playlist</span>
            <span className="new-playlist-tile__sub">Start a fresh collection</span>
          </button>
          {userPlaylists.map((p) => (
            <div key={p.id} className="user-playlist-slot">
              <PlaylistCard playlist={p} isUser size="md" />
              <div className="user-playlist-slot__actions">
                <button type="button" className="mini-action" onClick={() => openDetail({ kind: 'userPlaylist', id: p.id })}>
                  <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" /> Open
                </button>
                <button
                  type="button"
                  className="mini-action"
                  disabled={!p.trackIds.length}
                  onClick={() => p.trackIds.length && playTrack(p.trackIds[0], p.trackIds)}
                >
                  <Play size={13} strokeWidth={2.2} fill="currentColor" aria-hidden="true" /> Play
                </button>
                <button type="button" className="mini-action mini-action--danger" onClick={() => deletePlaylist(p.id)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="section" aria-label="Editorial playlists">
        <SectionHeader eyebrow="From the AR editors" title="Editorial playlists" />
        <div className="card-grid card-grid--4">
          {playlists.map((p) => (
            <PlaylistCard key={p.id} playlist={p} size="md" />
          ))}
        </div>
      </section>
    </>
  );
}

function EmptyLibrary({ title, copy, actionLabel, onAction }: { title: string; copy: string; actionLabel: string; onAction: () => void }) {
  return (
    <ARGlassPanel kind="panel" layer={12} radius={30} className="empty-state empty-state--compact" look={{ frost: 0.94, reflection: 0.86, shadow: 0.9, tint: 0.085 }}>
      <h3 className="empty-state__title">{title}</h3>
      <p className="empty-state__copy">{copy}</p>
      <ARGlassButton size="md" layer={30} onClick={onAction}>{actionLabel}</ARGlassButton>
    </ARGlassPanel>
  );
}

// kept for library detail pages that need shared primitives
