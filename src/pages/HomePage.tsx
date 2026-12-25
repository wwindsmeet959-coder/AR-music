import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Heart, Play, RefreshCw, Search, Sparkles } from 'lucide-react';
import { Artwork } from '../data/Artwork';
import { byId, formatDuration } from '../data/catalog';
import { MOOD_DEFS, resolveTrackMood, type MoodId } from '../data/moods';
import { fetchLatestTracks, fetchRecommendations, fetchTrendingTracks } from '../data/homeFeed';
import { useAppStore } from '../store/useAppStore';
import { ARGlassButton, ARGlassIconButton, ARGlassPanel } from '../components/glass/ARGlass';
import { SectionHeader, TrackCard } from '../components/cards';
import { TrackRows } from '../components/TrackList';
import type { Track } from '../data/types';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

interface FeedState {
  status: 'loading' | 'ready' | 'empty' | 'error';
  latestIds: string[];
  trendingIds: string[];
  trendingLabel: string;
  error: string | null;
}

interface RecState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  ids: string[];
  error: string | null;
}

const HERO_LOOK = { frost: 0.86, reflection: 1.08, thickness: 1.16, shadow: 1.25, tint: 0.085, bloom: 0.58, refraction: 0.92 };
const PANEL_LOOK = { frost: 0.98, reflection: 0.92, thickness: 1.04, shadow: 0.96, tint: 0.08, bloom: 0.36 };

export function HomePage() {
  const navigate = useAppStore((s) => s.navigate);
  const openDetail = useAppStore((s) => s.openDetail);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const recentlyPlayedIds = useAppStore((s) => s.recentlyPlayedIds);
  const likedIds = useAppStore((s) => s.likedTrackIds);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const currentTrackId = useAppStore((s) => s.currentTrackId);
  const playerOpen = useAppStore((s) => s.playerOpen);
  const progress = useAppStore((s) => s.progress);
  const duration = useAppStore((s) => s.duration);
  const radioActive = useAppStore((s) => s.radioActive);
  const radioLoading = useAppStore((s) => s.radioLoading);
  const radioMood = useAppStore((s) => s.radioMood);
  const toggleRadio = useAppStore((s) => s.toggleRadio);
  const playRadio = useAppStore((s) => s.playRadio);
  const toggleLike = useAppStore((s) => s.toggleLike);

  // ------------------------------------------------------------ live feed
  const [feed, setFeed] = useState<FeedState>({ status: 'loading', latestIds: [], trendingIds: [], trendingLabel: '', error: null });
  const [feedNonce, setFeedNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setFeed((prev) => ({ ...prev, status: 'loading', error: null }));
    void Promise.allSettled([fetchLatestTracks(12, controller.signal), fetchTrendingTracks(12, controller.signal)]).then((results) => {
      if (!alive || controller.signal.aborted) return;
      const latest = results[0].status === 'fulfilled' ? results[0].value : [];
      const trending = results[1].status === 'fulfilled' ? results[1].value : { tracks: [], label: '' };
      const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      const reason = rejected?.reason;
      const message = reason instanceof Error ? reason.message : reason ? 'Could not load fresh music right now.' : null;
      const hasAny = latest.length > 0 || trending.tracks.length > 0;
      setFeed({
        status: hasAny ? 'ready' : message ? 'error' : 'empty',
        latestIds: latest.map((t) => t.id),
        trendingIds: trending.tracks.map((t) => t.id),
        trendingLabel: trending.label,
        error: hasAny ? null : message,
      });
    });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [feedNonce]);

  // --------------------------------------------------- listening history
  const recentIds = useMemo(() => recentlyPlayedIds.filter((id) => byId.track(id)).slice(0, 12), [recentlyPlayedIds]);
  const recentKey = recentIds.join(',');
  const recentTracks = useMemo(
    () =>
      recentKey
        .split(',')
        .filter(Boolean)
        .map((id) => byId.track(id))
        .filter((t): t is Track => Boolean(t)),
    [recentKey],
  );

  const { topMoods, topArtists, historyCount } = useMemo(() => {
    const moodCounts = new Map<MoodId, number>();
    const artistCounts = new Map<string, number>();
    for (const t of recentTracks) {
      const mood = resolveTrackMood(t);
      moodCounts.set(mood, (moodCounts.get(mood) ?? 0) + 1);
      const name = byId.artist(t.artistId)?.name;
      if (name && name !== 'Unknown artist') artistCounts.set(name, (artistCounts.get(name) ?? 0) + 1);
    }
    const moods = [...moodCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 2)
      .map(([mood]) => mood);
    const artists = [...artistCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 2)
      .map(([name]) => name);
    return { topMoods: moods, topArtists: artists, historyCount: recentTracks.length };
  }, [recentTracks]);

  const moodKey = topMoods.join(',');
  const artistKey = topArtists.join('|');
  const historyKey = recentTracks.map((t) => t.id).join(',');

  // ------------------------------------------- "Similar to your listening"
  const [rec, setRec] = useState<RecState>({ status: 'idle', ids: [], error: null });
  const [recNonce, setRecNonce] = useState(0);

  useEffect(() => {
    if (historyCount < 2) {
      setRec({ status: 'idle', ids: [], error: null });
      return;
    }
    const controller = new AbortController();
    let alive = true;
    setRec((prev) => ({ status: 'loading', ids: prev.ids, error: null }));
    const timer = window.setTimeout(() => {
      void fetchRecommendations({
        moods: topMoods,
        artists: topArtists,
        excludeIds: historyKey ? historyKey.split(',') : [],
        limit: 14,
        signal: controller.signal,
      })
        .then((tracks) => {
          if (!alive) return;
          setRec({ status: 'ready', ids: tracks.map((t) => t.id), error: null });
        })
        .catch((err: unknown) => {
          if (!alive || controller.signal.aborted) return;
          setRec({ status: 'error', ids: [], error: err instanceof Error ? err.message : 'Could not load recommendations right now.' });
        });
    }, 240);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [historyCount, moodKey, artistKey, historyKey, recNonce]);

  // ------------------------------------------------------------- hero
  const heroId = recentIds[0] ?? feed.latestIds[0] ?? feed.trendingIds[0] ?? '';
  const hero = heroId ? byId.track(heroId) : undefined;
  const heroFromHistory = Boolean(hero && recentIds[0] === hero.id);
  const heroEyebrow = heroFromHistory ? 'Continue listening' : feed.latestIds.includes(heroId) ? 'Fresh release' : 'Popular right now';
  const heroMood = hero ? resolveTrackMood(hero) : 'normal';
  const heroMoodLabel = MOOD_DEFS[heroMood].label;
  const heroArtistLine = hero ? hero.remote?.artistLine || byId.artist(hero.artistId)?.name || 'Unknown artist' : '';
  const heroAlbumTitle = hero ? hero.remote?.albumTitle || byId.album(hero.albumId)?.title || 'Single' : '';
  const heroLiked = Boolean(hero && likedIds.includes(hero.id));
  const heroActive = Boolean(hero && currentTrackId === hero.id && isPlaying && !playerOpen);
  const heroArt = hero ? (hero.remote?.artworkUrl || undefined) : undefined;
  const heroDescription = heroFromHistory
    ? `Pick up where you left off — this starts a fresh ${heroMoodLabel.toLowerCase()} radio with songs from different artists.`
    : `Fresh in the catalogue — play it to start a random, artist-diverse ${heroMoodLabel.toLowerCase()} radio built around this mood.`;

  const recMoodLabel = topMoods.map((m) => MOOD_DEFS[m].label).join(' & ') || 'Your';
  const recEyebrow =
    historyCount > 0
      ? `${recMoodLabel} picks · from your last ${historyCount} ${historyCount === 1 ? 'play' : 'plays'}`
      : 'Tuned to your listening';

  const feedRefreshing = feed.status === 'loading';

  return (
    <div className="page page--home">
      <header className="page-head page-head--home">
        <div>
          <div className="eyebrow">{greeting()}</div>
          <h1 className="page-title">
            Sound, held <em>in glass.</em>
          </h1>
        </div>
        <div className="page-head__aside">
          <span className="day-chip">
            {radioActive
              ? `Radio · ${MOOD_DEFS[radioMood].label}${radioLoading ? ' · adding more…' : ''}`
              : new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
          </span>
        </div>
      </header>

      {/* ------------------------------------------------------------ Hero */}
      {hero ? (
        <section className="hero" aria-label="Featured song">
          <ARGlassPanel kind="panel" layer={12} radius={38} mode="card" dragStrength={0.06} className="hero__panel" look={HERO_LOOK}>
            <div className="hero__copy">
              <div className="hero__flag">
                <Sparkles size={14} aria-hidden="true" />
                <span>{heroEyebrow}</span>
              </div>
              <h2 className="hero__title">{hero.title}</h2>
              <p className="hero__byline">
                {heroArtistLine} · {heroAlbumTitle} · {heroMoodLabel}
              </p>
              <p className="hero__desc">{heroDescription}</p>
              <div className="hero__actions">
                <ARGlassButton tone="primary" size="lg" layer={32} active={heroActive} onClick={() => toggleRadio(hero.id)} className="hero__play">
                  {heroActive ? (
                    <RefreshCw size={18} strokeWidth={2.2} aria-hidden="true" style={{ display: 'none' }} />
                  ) : null}
                  <Play size={18} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
                  <span>{heroActive ? 'Pause' : 'Play radio'}</span>
                </ARGlassButton>
                <ARGlassButton size="lg" layer={32} onClick={() => openDetail({ kind: 'album', id: hero.albumId })}>
                  <span>View album</span>
                  <ArrowUpRight size={17} strokeWidth={2} aria-hidden="true" />
                </ARGlassButton>
                <ARGlassIconButton
                  label={heroLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                  size="md"
                  layer={32}
                  active={heroLiked}
                  className={`like-btn ${heroLiked ? 'is-liked' : ''}`}
                  onClick={() => toggleLike(hero.id)}
                >
                  <Heart size={18} strokeWidth={1.9} fill={heroLiked ? 'currentColor' : 'none'} aria-hidden="true" />
                </ARGlassIconButton>
              </div>
              <div className="hero__meta">
                <span>{formatDuration(hero.duration)}</span>
                <span className="dot-sep" aria-hidden="true">·</span>
                <span>{heroMoodLabel} mood</span>
                <span className="dot-sep" aria-hidden="true">·</span>
                <span>Mood radio</span>
                <span className="dot-sep" aria-hidden="true">·</span>
                <span>{hero.remote ? 'AR Stream' : hero.quality}</span>
              </div>
            </div>

            <div className="hero__visual">
              <div className="hero__art-shadow" aria-hidden="true" />
              <button
                type="button"
                className="hero__art"
                onClick={() => (heroActive ? openPlayer() : toggleRadio(hero.id))}
                aria-label={`Play ${hero.title} by ${heroArtistLine}`}
              >
                <Artwork artStyle={hero.artStyle} palette={hero.palette} title={hero.title} src={heroArt} />
                <span className="hero__art-sheen" aria-hidden="true" />
                <span className="hero__art-caption" aria-hidden="true">
                  <span className="hero__art-caption-top">AR / {heroMoodLabel.toUpperCase()}</span>
                  <span className="hero__art-caption-title">{heroMoodLabel}</span>
                </span>
              </button>
              <div className="hero__vinyl" aria-hidden="true">
                <div
                  className="hero__vinyl-disc"
                  style={{
                    background: `radial-gradient(circle at 50% 50%, ${hero.palette.paper} 0 14%, ${hero.palette.ink} 14.5% 19%, #1c1c1e 19.5% 100%)`,
                  }}
                >
                  <span className="hero__vinyl-label" style={{ background: hero.palette.accent }} />
                </div>
              </div>
            </div>
          </ARGlassPanel>
        </section>
      ) : (
        <section className="hero" aria-label="Welcome">
          <ARGlassPanel kind="panel" layer={12} radius={38} mode="card" dragStrength={0.06} className="hero__panel hero__panel--solo" look={HERO_LOOK}>
            <div className="hero__copy">
              <div className="hero__flag">
                <Sparkles size={14} aria-hidden="true" />
                <span>Your music starts here</span>
              </div>
              <h2 className="hero__title">
                Search a song. <em>Start a radio.</em>
              </h2>
              <p className="hero__desc">
                Play any song from Home or Search and AR MUSIC builds a random, artist-diverse radio queue in the same mood — then keeps adding
                more songs as the queue runs down. No demo tracks, only music you choose.
              </p>
              <div className="hero__actions">
                <ARGlassButton tone="primary" size="lg" layer={32} onClick={() => navigate('search')}>
                  <Search size={18} strokeWidth={2.2} aria-hidden="true" />
                  <span>Find music</span>
                </ARGlassButton>
              </div>
              {feedRefreshing && <p className="hero__meta">Loading fresh songs…</p>}
            </div>
          </ARGlassPanel>
        </section>
      )}

      {/* ----------------------------------------------- Recently played */}
      {recentTracks.length > 0 && (
        <section className="section" aria-label="Recently played">
          <SectionHeader
            eyebrow="Pick up where you left off"
            title="Recently played"
            actionLabel="Your library"
            onAction={() => navigate('library')}
          />
          <div className="rail rail--continue">
            {recentTracks.map((t) => {
              const artist = byId.artist(t.artistId);
              const isCur = currentTrackId === t.id;
              const pct = isCur ? Math.min(100, (progress / Math.max(1, duration)) * 100) : 0;
              return (
                <ARGlassPanel
                  key={t.id}
                  kind="card"
                  layer={12}
                  radius={28}
                  mode="card"
                  dragStrength={0.14}
                  className={`continue-card ${isCur ? 'is-current' : ''}`}
                  look={{ frost: 0.98, reflection: 1.04, thickness: 1.06, shadow: 1.02, tint: 0.085, bloom: 0.46 }}
                >
                  <button
                    type="button"
                    className="continue-card__art"
                    onClick={() => toggleRadio(t.id)}
                    aria-label={`${isCur && isPlaying ? 'Pause' : 'Play'} ${t.title}`}
                  >
                    <Artwork artStyle={t.artStyle} palette={t.palette} title={t.title} src={t.remote?.artworkUrl} />
                    <span className="continue-card__play" aria-hidden="true">
                      <Play size={18} strokeWidth={2.2} fill="currentColor" />
                    </span>
                  </button>
                  <div className="continue-card__meta">
                    <div className="continue-card__title">{t.title}</div>
                    <div className="continue-card__sub">{t.remote?.artistLine || artist?.name}</div>
                    {isCur && (
                      <div className="continue-card__bar" aria-hidden="true">
                        <span style={{ width: `${pct}%`, background: t.palette.accent }} />
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="continue-card__more"
                    aria-label={`Open ${t.title}`}
                    onClick={() => openDetail({ kind: 'album', id: t.albumId })}
                  >
                    <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                </ARGlassPanel>
              );
            })}
          </div>
        </section>
      )}

      {/* ------------------------------------- Similar to your listening */}
      {historyCount >= 2 && (
        <section className="section" aria-label="Similar to your listening">
          <SectionHeader
            eyebrow={recEyebrow}
            title="Similar to your listening"
            actionLabel={rec.status === 'loading' ? 'Finding songs…' : 'Refresh'}
            onAction={() => setRecNonce((n) => n + 1)}
          />
          {rec.status === 'error' ? (
            <ARGlassPanel kind="panel" layer={12} radius={32} className="empty-state" look={{ frost: 0.94, reflection: 0.9, shadow: 0.9, tint: 0.07 }}>
              <p className="empty-state__copy">{rec.error || 'Could not load recommendations right now.'}</p>
              <button type="button" className="text-link" onClick={() => setRecNonce((n) => n + 1)}>
                Try again
              </button>
            </ARGlassPanel>
          ) : rec.ids.length === 0 ? (
            <ARGlassPanel
              kind="panel"
              layer={12}
              radius={32}
              mode="card"
              dragStrength={0.04}
              className="list-panel"
              look={PANEL_LOOK}
            >
              <div className="track-empty">
                {rec.status === 'loading' ? 'Finding songs in your recent moods and from artists you have been playing…' : 'Play a few more songs to tune this shelf.'}
              </div>
            </ARGlassPanel>
          ) : (
            <ARGlassPanel
              kind="panel"
              layer={12}
              radius={32}
              mode="card"
              dragStrength={0.04}
              className="list-panel"
              look={PANEL_LOOK}
            >
              <TrackRows trackIds={rec.ids} radio showAlbum />
            </ARGlassPanel>
          )}
        </section>
      )}

      {/* --------------------------------------------------- Latest songs */}
      <section className="section" aria-label="Latest songs">
        <SectionHeader
          eyebrow="Fresh this week"
          title="Latest songs"
          actionLabel={feed.latestIds.length > 0 ? 'Play radio' : undefined}
          onAction={feed.latestIds.length > 0 ? () => playRadio(feed.latestIds[0]) : undefined}
        />
        {feed.latestIds.length > 0 ? (
          <ARGlassPanel
            kind="panel"
            layer={12}
            radius={32}
            mode="card"
            dragStrength={0.04}
            className="list-panel"
            look={PANEL_LOOK}
          >
            <TrackRows trackIds={feed.latestIds} queue={feed.latestIds} radio showAlbum />
          </ARGlassPanel>
        ) : feed.status === 'loading' ? (
          <ARGlassPanel kind="panel" layer={12} radius={32} className="list-panel" look={PANEL_LOOK}>
            <div className="track-empty">Loading fresh songs…</div>
          </ARGlassPanel>
        ) : feed.status === 'error' ? (
          <ARGlassPanel kind="panel" layer={12} radius={32} className="empty-state" look={{ frost: 0.94, reflection: 0.9, shadow: 0.9, tint: 0.07 }}>
            <p className="empty-state__copy">{feed.error || 'Could not load fresh music right now.'}</p>
            <button type="button" className="text-link" onClick={() => setFeedNonce((n) => n + 1)}>
              Try again
            </button>
          </ARGlassPanel>
        ) : null}
      </section>

      {/* -------------------------------------------------- Most searched */}
      {feed.trendingIds.length > 0 && (
        <section className="section" aria-label="Most searched">
          <SectionHeader
            eyebrow={`Most searched · ${feed.trendingLabel || 'Charts'}`}
            title="Most searched songs"
            actionLabel="Play radio"
            onAction={() => playRadio(feed.trendingIds[0])}
          />
          <div className="rail rail--cards">
            {feed.trendingIds.map((id, i) => (
              <TrackCard
                key={id}
                trackId={id}
                queue={feed.trendingIds}
                rank={i + 1}
                badge={i === 0 ? 'TOP' : undefined}
                radio
              />
            ))}
          </div>
        </section>
      )}

      {feedRefreshing && (feed.latestIds.length > 0 || feed.trendingIds.length > 0) && (
        <p className="muted-copy" role="status">
          Updating fresh picks…
        </p>
      )}
    </div>
  );
}
