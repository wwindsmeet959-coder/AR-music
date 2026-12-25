import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Clock, Radio, Search, TrendingUp, X } from 'lucide-react';
import { albums, artists, byId, genres, playlists, tracks } from '../data/catalog';
import type { Album, Artist, Playlist, Track } from '../data/types';
import { useAppStore } from '../store/useAppStore';
import { ARGlassSearch } from '../components/glass/ARGlassSearch';
import { ARGlassPanel } from '../components/glass/ARGlass';
import { AlbumCard, ArtistCard, PlaylistCard, SectionHeader } from '../components/cards';
import { TrackRows } from '../components/TrackList';
import { Artwork } from '../data/Artwork';
import { aetherProvider } from '../audio/aetherProvider';
import { StreamingError } from '../audio/types';

type Filter = 'all' | 'songs' | 'albums' | 'artists' | 'playlists';

const TRENDING_QUERIES = ['Arijit Singh', 'Coldplay', 'Taylor Swift', 'Prateek Kuhad', 'Shreya Ghoshal', 'Ed Sheeran', 'Diljit Dosanjh', 'A. R. Rahman'];

function norm(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function includes(haystack: string, needle: string) {
  return norm(haystack).includes(needle);
}

interface Results {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
}

function searchCatalog(rawQuery: string): Results {
  const q = norm(rawQuery.trim());
  if (!q) return { tracks: [], albums: [], artists: [], playlists: [] };
  const terms = q.split(/\s+/).filter(Boolean);
  const every = (text: string) => terms.every((t) => includes(text, t));

  const artistById = new Map(artists.map((a) => [a.id, a]));
  const albumById = new Map(albums.map((a) => [a.id, a]));

  const matchedTracks = tracks.filter((t) => {
    const a = artistById.get(t.artistId);
    const al = albumById.get(t.albumId);
    return every([t.title, a?.name ?? '', al?.title ?? '', ...t.mood, ...(a?.genres ?? [])].join(' '));
  });

  const matchedArtists = artists.filter((a) => every([a.name, a.tagline, ...a.genres].join(' ')));

  const matchedAlbums = albums.filter((al) => {
    const a = artistById.get(al.artistId);
    return every([al.title, a?.name ?? '', al.kind, String(al.year), ...(a?.genres ?? [])].join(' '));
  });

  const matchedPlaylists = playlists.filter((p) => every([p.title, p.subtitle, p.description, p.curator].join(' ')));

  return { tracks: matchedTracks, albums: matchedAlbums, artists: matchedArtists, playlists: matchedPlaylists };
}

interface LiveState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  query: string;
  trackIds: string[];
  albumIds: string[];
  artistIds: string[];
  error?: string;
}

const EMPTY_LIVE: LiveState = { status: 'idle', query: '', trackIds: [], albumIds: [], artistIds: [] };

export function SearchPage() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [live, setLive] = useState<LiveState>(EMPTY_LIVE);
  const [retryNonce, setRetryNonce] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const liveSeq = useRef(0);
  const recentSearches = useAppStore((s) => s.recentSearches);
  const addRecentSearch = useAppStore((s) => s.addRecentSearch);
  const clearRecentSearches = useAppStore((s) => s.clearRecentSearches);
  const openDetail = useAppStore((s) => s.openDetail);
  const showToast = useAppStore((s) => s.showToast);

  useEffect(() => {
    // Focus the search field when arriving on the Search page (skip on touch to avoid popping the keyboard).
    if (window.matchMedia?.('(pointer: fine)').matches) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 120);
      return () => window.clearTimeout(t);
    }
  }, []);

  useEffect(() => {
    setFilter('all');
  }, [query]);

  const trimmed = query.trim();

  // Live catalogue search through the AR Stream backend, debounced.
  useEffect(() => {
    if (trimmed.length < 2) {
      liveSeq.current += 1;
      setLive(EMPTY_LIVE);
      return;
    }
    const seq = ++liveSeq.current;
    setLive((prev) => ({
      status: 'loading',
      query: trimmed,
      trackIds: prev.query === trimmed ? prev.trackIds : [],
      albumIds: prev.query === trimmed ? prev.albumIds : [],
      artistIds: prev.query === trimmed ? prev.artistIds : [],
    }));

    const timer = window.setTimeout(() => {
      aetherProvider
        .search(trimmed, { limit: 24 })
        .then((res) => {
          if (seq !== liveSeq.current) return;
          const trackIds: string[] = [];
          const albumIds: string[] = [];
          const artistIds: string[] = [];
          for (const st of res.tracks) {
            const t = byId.track(st.id);
            if (!t || trackIds.includes(t.id)) continue;
            trackIds.push(t.id);
            if (t.albumId && !albumIds.includes(t.albumId)) albumIds.push(t.albumId);
            if (t.artistId && !artistIds.includes(t.artistId)) artistIds.push(t.artistId);
          }
          setLive({ status: 'ready', query: trimmed, trackIds, albumIds, artistIds });
        })
        .catch((err: unknown) => {
          if (seq !== liveSeq.current) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          const message =
            err instanceof StreamingError
              ? err.message
              : 'AR Stream could not be reached right now. Check your connection and try again.';
          setLive({ status: 'error', query: trimmed, trackIds: [], albumIds: [], artistIds: [], error: message });
        });
    }, 340);

    return () => window.clearTimeout(timer);
  }, [trimmed, retryNonce]);

  const results = useMemo(() => searchCatalog(query), [query]);
  const searching = trimmed.length > 0;
  const liveCurrent = live.query === trimmed ? live : null;
  const liveLoading = liveCurrent?.status === 'loading';
  const liveFailed = liveCurrent?.status === 'error';
  const liveTrackIds = liveCurrent?.status === 'ready' ? liveCurrent.trackIds : [];
  const liveAlbums = (liveCurrent?.status === 'ready' ? liveCurrent.albumIds : [])
    .map((id) => byId.album(id))
    .filter((a): a is Album => Boolean(a));
  const liveArtists = (liveCurrent?.status === 'ready' ? liveCurrent.artistIds : [])
    .map((id) => byId.artist(id))
    .filter((a): a is Artist => Boolean(a));

  const filterCounts: Record<Filter, number> = {
    all:
      results.tracks.length +
      results.albums.length +
      results.artists.length +
      results.playlists.length +
      liveTrackIds.length +
      liveAlbums.length +
      liveArtists.length,
    songs: results.tracks.length + liveTrackIds.length,
    albums: results.albums.length + liveAlbums.length,
    artists: results.artists.length + liveArtists.length,
    playlists: results.playlists.length,
  };
  const total = filterCounts.all;
  const show = (f: Exclude<Filter, 'all'>) => filter === 'all' || filter === f;
  const showResults = searching && (total > 0 || liveLoading || liveFailed);

  const commit = (value: string) => {
    const q = value.trim();
    if (q) {
      addRecentSearch(q);
      showToast(`Searching AR Stream for “${q}”`);
    }
  };

  const applySuggestion = (value: string) => {
    setQuery(value);
    addRecentSearch(value);
    inputRef.current?.focus();
  };

  return (
    <div className="page page--search">
      <header className="page-head">
        <div>
          <div className="eyebrow">Search · AR Stream live</div>
          <h1 className="page-title">Find your next <em>listen.</em></h1>
        </div>
      </header>

      <div className="search-hero">
        <ARGlassSearch
          value={query}
          onChange={setQuery}
          onSubmit={commit}
          onEscape={() => {
            if (query) setQuery('');
            else inputRef.current?.blur();
          }}
          inputRef={inputRef}
          placeholder="Search songs, artists, albums…"
          size="lg"
          shortcutHint="⏎"
          glassId="search-main"
          className="search-hero__field"
        />
        {searching && (
          <div className="search-summary" role="status" aria-live="polite">
            <strong>{total}</strong> {total === 1 ? 'result' : 'results'} for “{trimmed}”
            {liveLoading && (
              <span className="search-summary__live">
                <i className="search-live__spinner" aria-hidden="true" /> Searching AR Stream…
              </span>
            )}
            {!liveLoading && liveTrackIds.length > 0 && (
              <span className="search-summary__live search-summary__live--ok">
                <Radio size={12} strokeWidth={2} aria-hidden="true" /> {liveTrackIds.length} songs on AR Stream
              </span>
            )}
          </div>
        )}
      </div>

      {!searching && (
        <>
          <section className="section" aria-label="Recent searches">
            <div className="section-head section-head--tight">
              <div className="section-head__copy">
                <div className="eyebrow">Pick up where you left off</div>
                <h2 className="section-head__title">Recent searches</h2>
              </div>
              {recentSearches.length > 0 && (
                <button type="button" className="text-link" onClick={clearRecentSearches}>
                  Clear all
                </button>
              )}
            </div>
            {recentSearches.length === 0 ? (
              <p className="muted-copy">Nothing yet — try a song, an artist, or a mood.</p>
            ) : (
              <div className="chip-row">
                {recentSearches.map((item) => (
                  <button key={item} type="button" className="query-chip glass-chip" onClick={() => applySuggestion(item)}>
                    <Clock size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span>{item}</span>
                    <ArrowUpRight size={14} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="section" aria-label="Trending searches">
            <SectionHeader eyebrow="What people are looking for" title="Trending searches" />
            <div className="chip-row">
              {TRENDING_QUERIES.map((item, i) => (
                <button key={item} type="button" className="query-chip glass-chip" onClick={() => applySuggestion(item)}>
                  <TrendingUp size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span>{item}</span>
                  <span className="query-chip__rank">0{i + 1}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="section" aria-label="Browse categories">
            <SectionHeader eyebrow="Browse by mood and genre" title="Categories" />
            <div className="genre-grid">
              {genres.map((g) => (
                <ARGlassPanel
                  key={g.id}
                  kind="card"
                  layer={12}
                  radius={26}
                  mode="card"
                  dragStrength={0.16}
                  className="genre-card"
                  look={{ frost: 0.8, reflection: 1.06, thickness: 1.06, shadow: 0.96, tint: 0.06, bloom: 0.45 }}
                >
                  <button type="button" className="genre-card__btn" onClick={() => applySuggestion(g.label)} aria-label={`Browse ${g.label}`}>
                    <span className="genre-card__art" aria-hidden="true">
                      <Artwork artStyle={g.artStyle} palette={g.palette} title={g.label} />
                    </span>
                    <span className="genre-card__meta">
                      <span className="genre-card__label">{g.label}</span>
                      <span className="genre-card__sub">{tracks.filter((t) => t.mood.some((m) => includes(m, g.label)) || artists.some((a) => a.genres.some((x) => includes(x, g.label)) && a.id === t.artistId)).length || 4} tracks</span>
                    </span>
                    <span className="genre-card__arrow" aria-hidden="true"><ArrowUpRight size={16} strokeWidth={2} /></span>
                  </button>
                </ARGlassPanel>
              ))}
            </div>
          </section>

          <section className="section" aria-label="Browse all playlists">
            <SectionHeader eyebrow="Editorial collections" title="Playlists to explore" />
            <div className="rail rail--cards">
              {playlists.map((p) => (
                <PlaylistCard key={p.id} playlist={p} size="sm" />
              ))}
            </div>
          </section>
        </>
      )}

      {searching && !showResults && trimmed.length >= 2 && (
        <ARGlassPanel kind="panel" layer={12} radius={32} className="empty-state" look={{ frost: 0.92, reflection: 0.86, shadow: 0.9, tint: 0.08 }}>
          <div className="empty-state__icon" aria-hidden="true"><Search size={26} strokeWidth={1.7} /></div>
          <h2 className="empty-state__title">No matches for “{trimmed}”</h2>
          <p className="empty-state__copy">Try a broader term, or explore one of these instead.</p>
          <div className="chip-row chip-row--center">
            {['Arijit Singh', 'Coldplay', 'A. R. Rahman', 'Shreya Ghoshal'].map((s) => (
              <button key={s} type="button" className="query-chip glass-chip" onClick={() => applySuggestion(s)}>
                <span>{s}</span>
              </button>
            ))}
          </div>
          <button type="button" className="text-link" onClick={() => setQuery('')}>
            <X size={15} strokeWidth={2} aria-hidden="true" />
            Clear search
          </button>
        </ARGlassPanel>
      )}

      {showResults && (
        <>
          {total > 0 && (
            <div className="filter-row" role="tablist" aria-label="Filter results">
              {(['all', 'songs', 'albums', 'artists', 'playlists'] as Filter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={filter === f}
                  className={`filter-pill ${filter === f ? 'is-active' : ''}`}
                  onClick={() => setFilter(f)}
                >
                  <span>{f === 'all' ? 'All' : f === 'songs' ? 'Songs' : f === 'albums' ? 'Albums' : f === 'artists' ? 'Artists' : 'Playlists'}</span>
                  <span className="filter-pill__count">{filterCounts[f]}</span>
                </button>
              ))}
            </div>
          )}

          {/* -------------------------------------------------- Live catalogue */}
          {show('songs') && (liveTrackIds.length > 0 || liveLoading || liveFailed) && (
            <section className="section section--tight search-live" aria-label="Live song results">
              <SectionHeader
                eyebrow="AR Stream · live catalogue"
                title={liveTrackIds.length > 0 ? 'Songs' : liveLoading ? 'Searching AR Stream…' : 'Live search unavailable'}
                actionLabel={filter === 'all' && liveTrackIds.length > 8 ? `See all ${liveTrackIds.length}` : undefined}
                onAction={() => setFilter('songs')}
              />
              {liveLoading && liveTrackIds.length === 0 && (
                <ARGlassPanel kind="panel" layer={12} radius={30} className="search-live__loading" look={{ frost: 0.94, reflection: 0.9, shadow: 0.9, tint: 0.07 }}>
                  <i className="search-live__spinner" aria-hidden="true" />
                  <div>
                    <strong>Asking AR Stream…</strong>
                    <p>Finding songs for “{trimmed}” in the live catalogue.</p>
                  </div>
                </ARGlassPanel>
              )}
              {liveFailed && liveTrackIds.length === 0 && (
                <ARGlassPanel kind="panel" layer={12} radius={30} className="search-live__error" look={{ frost: 0.94, reflection: 0.9, shadow: 0.9, tint: 0.07 }}>
                  <div className="search-live__error-copy">
                    <strong>Couldn’t reach AR Stream</strong>
                    <p>{liveCurrent?.error}</p>
                    <p className="search-live__hint">Make sure the AR MUSIC backend is running, then try again.</p>
                  </div>
                  <button type="button" className="text-link" onClick={() => setRetryNonce((n) => n + 1)}>
                    Try again
                  </button>
                </ARGlassPanel>
              )}
              {liveTrackIds.length > 0 && (
                <ARGlassPanel
                  kind="panel"
                  layer={12}
                  radius={32}
                  mode="card"
                  dragStrength={0.04}
                  className="list-panel search-live__panel"
                  look={{ frost: 0.98, reflection: 0.94, thickness: 1.04, shadow: 1.0, tint: 0.08 }}
                >
                  <TrackRows
                    trackIds={filter === 'all' ? liveTrackIds.slice(0, 8) : liveTrackIds}
                    queue={liveTrackIds}
                    radio
                    emptyMessage="No live songs matched."
                  />
                </ARGlassPanel>
              )}
            </section>
          )}

          {show('artists') && liveArtists.length > 0 && (
            <section className="section section--tight" aria-label="Live artist results">
              <SectionHeader eyebrow="AR Stream · Live" title="Artists" />
              <div className="artist-grid">
                {liveArtists.map((a) => (
                  <ArtistCard key={a.id} artistId={a.id} badge="AR STREAM" />
                ))}
              </div>
            </section>
          )}

          {show('albums') && liveAlbums.length > 0 && (
            <section className="section section--tight" aria-label="Live album results">
              <SectionHeader eyebrow="AR Stream · Live" title="Albums" />
              <div className="card-grid card-grid--4">
                {liveAlbums.map((a) => (
                  <AlbumCard key={a.id} albumId={a.id} />
                ))}
              </div>
            </section>
          )}

          {/* ---------------------------------------------------- Provider song results */}
          {show('songs') && results.tracks.length > 0 && (
            <section className="section section--tight" aria-label="Song results">
              <SectionHeader
                eyebrow={`${liveTrackIds.length > 0 ? results.tracks.length + ' songs' : 'No songs'} ${filter === 'songs' ? '' : ''}`}
                title={liveTrackIds.length > 0 ? 'Live tracks' : 'Songs'}
                actionLabel={filter === 'all' && results.tracks.length > 5 ? 'See all' : undefined}
                onAction={() => setFilter('songs')}
              />
              <ARGlassPanel kind="panel" layer={12} radius={32} mode="card" dragStrength={0.04} className="list-panel" look={{ frost: 0.98, reflection: 0.92, thickness: 1.04, shadow: 0.96, tint: 0.08 }}>
                <TrackRows
                  trackIds={(filter === 'all' ? results.tracks.slice(0, 5) : results.tracks).map((t) => t.id)}
                  queue={results.tracks.map((t) => t.id)}
                  radio
                />
              </ARGlassPanel>
            </section>
          )}

          {show('artists') && results.artists.length > 0 && (
            <section className="section section--tight" aria-label="Artist results">
              <SectionHeader eyebrow={liveArtists.length > 0 ? `${results.artists.length} artists` : 'No artists'} title="Artists" />
              <div className="artist-grid">
                {results.artists.map((a) => (
                  <ArtistCard key={a.id} artistId={a.id} badge={`${Math.max(1, Math.round(a.monthlyListeners / 1_000_000))}M`} />
                ))}
              </div>
            </section>
          )}

          {show('albums') && results.albums.length > 0 && (
            <section className="section section--tight" aria-label="Album results">
              <SectionHeader eyebrow={liveAlbums.length > 0 ? `${results.albums.length} releases` : 'No releases'} title="Albums & EPs" />
              <div className="card-grid card-grid--4">
                {results.albums.map((a) => (
                  <AlbumCard key={a.id} albumId={a.id} />
                ))}
              </div>
            </section>
          )}

          {show('playlists') && results.playlists.length > 0 && (
            <section className="section section--tight" aria-label="Playlist results">
              <SectionHeader eyebrow={`${results.playlists.length} ${results.playlists.length === 1 ? 'playlist' : 'playlists'}`} title="Playlists" />
              <div className="card-grid card-grid--4">
                {results.playlists.map((p) => (
                  <PlaylistCard key={p.id} playlist={p} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

// Re-export lookup helpers used by quick-open palettes elsewhere.
export { byId };

export function trackSearchPreview(trackId: string) {
  const t = byId.track(trackId);
  return t ? `${t.title} · ${byId.artist(t.artistId)?.name ?? ''}` : '';
}
