import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  ArrowUpRight,
  AudioLines,
  Check,
  CloudDownload,
  Disc3,
  FileUp,
  Heart,
  Info,
  BookOpen,
  ListMusic,
  Lock,
  Pencil,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
} from 'lucide-react';
import { Artwork } from '../data/Artwork';
import { byId, CATALOG_META, formatDuration } from '../data/catalog';
import {
  consentLine,
  profileTheme,
  resolveActiveProfile,
  type UserProfile,
} from '../data/profiles';
import { PERFORMANCE_MODES } from '../performance/policy';
import { usePerformance } from '../performance/usePerformance';
import { useAppStore } from '../store/useAppStore';
import { ARGlassButton, ARGlassPanel } from '../components/glass/ARGlass';
import { SectionHeader } from '../components/cards';
import { ProfileAvatar } from '../components/ProfileAvatar';

type ConfirmAction = 'delete' | 'reset' | null;

export function ProfilePage() {
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const likedIds = useAppStore((s) => s.likedTrackIds);
  const savedAlbumIds = useAppStore((s) => s.savedAlbumIds);
  const followedArtistIds = useAppStore((s) => s.followedArtistIds);
  const downloadedIds = useAppStore((s) => s.downloadedTrackIds);
  const userPlaylists = useAppStore((s) => s.userPlaylists);
  const recentlyPlayedIds = useAppStore((s) => s.recentlyPlayedIds);
  const recentSearches = useAppStore((s) => s.recentSearches);
  const settings = useAppStore((s) => s.settings);
  const source = useAppStore((s) => s.source);
  const providerName = useAppStore((s) => s.providerName);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setAboutOpen = useAppStore((s) => s.setAboutOpen);
  const setGuideOpen = useAppStore((s) => s.setGuideOpen);
  const setActiveProfile = useAppStore((s) => s.setActiveProfile);
  const openProfileEditor = useAppStore((s) => s.openProfileEditor);
  const deleteProfile = useAppStore((s) => s.deleteProfile);
  const resetProfile = useAppStore((s) => s.resetProfile);
  const importLibraryJson = useAppStore((s) => s.importLibraryJson);
  const openDetail = useAppStore((s) => s.openDetail);
  const navigate = useAppStore((s) => s.navigate);
  const showToast = useAppStore((s) => s.showToast);
  const clearRecentSearches = useAppStore((s) => s.clearRecentSearches);
  const perf = usePerformance(settings.performanceMode);

  const profile = resolveActiveProfile(profiles, activeProfileId);
  const theme = profileTheme(profile?.themeKey ?? 'ember');
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const importRef = useRef<HTMLInputElement>(null);

  // Never carry a destructive confirmation across profile switches.
  useEffect(() => {
    setConfirmAction(null);
  }, [profile?.id]);

  // Privacy switches apply to the local presentation shown on this screen.
  const showStats = !profile || !profile.isPrivate;
  const showHistory = showStats && (profile?.showListeningHistory ?? true);
  const showRecent = showStats && (profile?.showRecentlyPlayed ?? true);
  const joinedLabel = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : null;

  const stats = useMemo(() => {
    const recent = recentlyPlayedIds.map((id) => byId.track(id)).filter(Boolean);
    const liked = likedIds.map((id) => byId.track(id)).filter(Boolean);
    const unique = new Map<string, number>();
    [...liked, ...recent].forEach((t) => t && unique.set(t.id, t.duration));

    const artistTime = new Map<string, number>();
    unique.forEach((dur, id) => {
      const t = byId.track(id);
      if (!t) return;
      artistTime.set(t.artistId, (artistTime.get(t.artistId) ?? 0) + dur);
    });
    const topArtists = [...artistTime.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([artistId, seconds]) => ({ artistId, seconds }));

    const moodCount = new Map<string, number>();
    unique.forEach((_, id) => {
      const t = byId.track(id);
      t?.mood.forEach((m) => moodCount.set(m, (moodCount.get(m) ?? 0) + 1));
    });
    const topMoods = [...moodCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

    const totalSeconds = [...unique.values()].reduce((a, b) => a + b, 0);
    return {
      topArtists,
      topMoods,
      totalSeconds,
      maxArtist: topArtists[0]?.seconds ?? 1,
      maxMood: topMoods[0]?.[1] ?? 1,
      uniqueCount: unique.size,
    };
  }, [likedIds, recentlyPlayedIds]);

  const recentTracks = recentlyPlayedIds.map((id) => byId.track(id)).filter(Boolean).slice(0, 8);

  const exportData = () => {
    const s = useAppStore.getState();
    const payload = {
      app: 'AR MUSIC',
      version: 1,
      exportedAt: new Date().toISOString(),
      catalog: CATALOG_META,
      activeProfileId: s.activeProfileId,
      profiles: s.profiles,
      settings: s.settings,
      library: {
        likedTrackIds: s.likedTrackIds,
        savedAlbumIds: s.savedAlbumIds,
        followedArtistIds: s.followedArtistIds,
        downloadedTrackIds: s.downloadedTrackIds,
        userPlaylists: s.userPlaylists,
        recentlyPlayedIds: s.recentlyPlayedIds,
        recentSearches: s.recentSearches,
      },
      queue: { trackIds: s.queue, index: s.queueIndex, shuffle: s.shuffle, repeat: s.repeat },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ar-music-library.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('Library exported as JSON', 'success');
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      importLibraryJson(raw);
    } catch {
      showToast('Could not read that file.', 'warning');
    }
  };

  const modeLabel = PERFORMANCE_MODES.find((m) => m.value === settings.performanceMode)?.title ?? 'Automatic';

  return (
    <div className="page page--profile">
      <header className="page-head">
        <div>
          <div className="eyebrow">{profile ? `@${profile.username}` : 'Profile'}</div>
          <h1 className="page-title">Your listening <em>glass.</em></h1>
        </div>
        <div className="page-head__actions">
          <ARGlassButton size="md" layer={30} onClick={() => setSettingsOpen(true)}>
            <Settings size={16} strokeWidth={1.9} aria-hidden="true" />
            <span>Open settings</span>
          </ARGlassButton>
        </div>
      </header>

      {/* ------------------------------------------------- local profile switcher */}
      <div className="profile-switcher" aria-label="Local profiles">
        {profiles.map((p) => {
          const active = p.id === profile?.id;
          return (
            <button
              key={p.id}
              type="button"
              className={`profile-switcher__chip ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              onClick={() => setActiveProfile(p.id)}
              data-testid={`profile-chip-${p.username}`}
            >
              <ProfileAvatar profile={p} size="xs" respectPrivacy />
              <span>@{p.username}</span>
              {active && <Check size={13} strokeWidth={2.4} aria-hidden="true" />}
            </button>
          );
        })}
        <ARGlassButton size="sm" layer={30} onClick={() => openProfileEditor(null)}>
          <Plus size={15} strokeWidth={2.1} aria-hidden="true" />
          <span>New profile</span>
        </ARGlassButton>
      </div>

      {/* -------------------------------------------------------- identity / setup */}
      {!profile ? (
        <ARGlassPanel
          kind="panel"
          layer={14}
          radius={36}
          mode="card"
          dragStrength={0.055}
          className="profile-empty"
          look={{ frost: 0.9, reflection: 1.06, thickness: 1.14, shadow: 1.2, tint: 0.085, bloom: 0.5 }}
        >
          <div className="profile-empty__icon" aria-hidden="true">
            <UserRound size={34} strokeWidth={1.8} />
          </div>
          <div className="profile-empty__copy">
            <div className="eyebrow">Local profile</div>
            <h2 className="profile-empty__title">Create your profile</h2>
            <p className="profile-empty__desc">
              A name, a username unique in this browser, a bio and a theme. Everything stays in this browser — no account or sign-in is
              needed.
            </p>
            <ARGlassButton size="md" tone="primary" layer={30} onClick={() => openProfileEditor(null)}>
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>Create profile</span>
            </ARGlassButton>
          </div>
          <p className="profile-consent">{consentLine()}</p>
        </ARGlassPanel>
      ) : (
        <ARGlassPanel
          kind="panel"
          layer={14}
          radius={36}
          mode="card"
          dragStrength={0.055}
          className="profile-hero"
          look={{ frost: 0.88, reflection: 1.06, thickness: 1.14, shadow: 1.22, tint: 0.085, bloom: 0.55 }}
        >
          {/* Profile-theme accent rail */}
          <span
            className="profile-hero__theme-bar"
            style={{ background: `linear-gradient(90deg, ${theme.c1}, ${theme.c2}, ${theme.c3})` }}
            aria-hidden="true"
          />
          <div className="profile-hero__id">
            <ProfileAvatar profile={profile} size="xl" respectPrivacy className="profile-hero__avatar" />
            <div className="profile-hero__copy">
              <div className="eyebrow">Local profile · {theme.label} theme</div>
              <h2 className="profile-hero__name">{profile.displayName}</h2>
              <div className="profile-hero__username" style={{ color: theme.c1 }}>@{profile.username}</div>
              {profile.bio && <p className="profile-hero__tag">{profile.bio}</p>}
              <div className="profile-hero__pills">
                {profile.isPrivate && (
                  <span className="chip chip--glass"><Lock size={12} aria-hidden="true" /> Private · local only</span>
                )}
                {profile.location && !profile.isPrivate && <span className="chip">{profile.location}</span>}
                {joinedLabel && <span className="chip">Joined {joinedLabel}</span>}
                {!profile.showProfilePicture && <span className="chip">Picture hidden</span>}
                {!profile.showListeningHistory && <span className="chip">Stats hidden</span>}
                {!profile.showRecentlyPlayed && <span className="chip">Recent hidden</span>}
              </div>
            </div>
          </div>

          {(profile.genres.length > 0 || profile.favoriteArtists.length > 0) && (
            <div className="profile-taste">
              {profile.genres.length > 0 && (
                <div>
                  <div className="eyebrow">Favourite genres</div>
                  <div className="profile-taste__chips">
                    {profile.genres.map((g) => (
                      <span key={g} className="chip chip--accent">{g}</span>
                    ))}
                  </div>
                </div>
              )}
              {profile.favoriteArtists.length > 0 && (
                <div>
                  <div className="eyebrow">Favourite artists</div>
                  <div className="profile-taste__chips">
                    {profile.favoriteArtists.map((a) => (
                      <span key={a} className="chip chip--glass">{a}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="profile-hero__actions">
            <ARGlassButton size="sm" tone="primary" layer={30} onClick={() => openProfileEditor(profile.id)}>
              <Pencil size={14} strokeWidth={2} aria-hidden="true" />
              <span>Edit profile</span>
            </ARGlassButton>
            <ARGlassButton size="sm" layer={30} onClick={() => setAboutOpen(true)}>
              <Info size={14} strokeWidth={2} aria-hidden="true" />
              <span>About the Creator</span>
            </ARGlassButton>
            <ARGlassButton size="sm" layer={30} onClick={() => setGuideOpen(true)}>
              <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
              <span>Help &amp; Guide</span>
            </ARGlassButton>
            <ARGlassButton size="sm" layer={30} onClick={() => setConfirmAction('delete')}>
              <Trash2 size={14} strokeWidth={2} aria-hidden="true" />
              <span>Delete profile</span>
            </ARGlassButton>
            <ARGlassButton size="sm" layer={30} onClick={() => setConfirmAction('reset')}>
              <Sparkles size={14} strokeWidth={2} aria-hidden="true" />
              <span>Reset details</span>
            </ARGlassButton>
          </div>

          {confirmAction && (
            <div className="profile-confirm" role="alertdialog" aria-label={confirmAction === 'delete' ? 'Confirm delete profile' : 'Confirm reset details'}>
              <p className="profile-confirm__title">
                {confirmAction === 'delete' ? `Delete “${profile.displayName}”?` : `Reset “${profile.displayName}” details?`}
              </p>
              <p className="profile-confirm__copy">
                {confirmAction === 'delete'
                  ? 'Removes this local profile and its picture from this browser. Your library, downloads and listening history stay; this cannot be undone.'
                  : 'Clears bio, location, picture, theme, genres, favourite artists and privacy switches back to defaults. Your name and username stay.'}
              </p>
              <div className="profile-confirm__actions">
                <ARGlassButton size="sm" layer={30} onClick={() => setConfirmAction(null)}>
                  <span>Cancel</span>
                </ARGlassButton>
                <ARGlassButton
                  size="sm"
                  tone={confirmAction === 'delete' ? 'primary' : 'default'}
                  layer={30}
                  onClick={() => {
                    const action = confirmAction;
                    setConfirmAction(null);
                    if (action === 'delete') deleteProfile(profile.id);
                    else resetProfile(profile.id);
                  }}
                >
                  <span>{confirmAction === 'delete' ? 'Yes, delete' : 'Yes, reset'}</span>
                </ARGlassButton>
              </div>
            </div>
          )}

          {showStats ? (
            <div className="profile-hero__stats" role="list">
              <StatTile label="Liked songs" value={String(likedIds.length)} icon={<Heart size={16} fill="currentColor" />} onClick={() => useAppStore.getState().openLibraryTab('liked')} />
              <StatTile label="Total playlists" value={String(userPlaylists.length)} icon={<ListMusic size={16} />} onClick={() => useAppStore.getState().openLibraryTab('playlists')} />
              <StatTile label="Recently played" value={String(recentlyPlayedIds.length)} icon={<Sparkles size={16} />} onClick={() => useAppStore.getState().openLibraryTab('liked')} />
              <StatTile label="Collection time" value={`${Math.round(stats.totalSeconds / 60)} min`} icon={<Disc3 size={16} />} />
            </div>
          ) : (
            <p className="profile-private-note">
              Listening stats, top artists, moods and recently played are hidden on this profile because “Private local presentation” is on.
              Turn it off in Edit profile to show them.
            </p>
          )}
          <p className="profile-consent">{consentLine()}</p>
        </ARGlassPanel>
      )}

      <div className="profile-grid">
        {/* ------------------------------------------------------- Main column */}
        <section className="section section--tight profile-grid__wide" aria-label="Listening statistics">
          {showHistory ? (
            <>
              <SectionHeader eyebrow="From your library and recent plays" title="Your listening at a glance" />
              <div className="profile-stats-grid">
                <ARGlassPanel kind="card" layer={12} radius={30} mode="card" dragStrength={0.1} className="stat-card" look={{ frost: 0.98, reflection: 1, tint: 0.09, bloom: 0.4 }}>
                  <div className="stat-card__head">
                    <span className="eyebrow">Most played artists</span>
                    <span className="stat-card__note">by minutes in your library</span>
                  </div>
                  {stats.topArtists.length === 0 ? (
                    <p className="stat-card__foot">Play and like a few songs to see your top artists here.</p>
                  ) : (
                    <ul className="bar-list">
                      {stats.topArtists.map(({ artistId, seconds }, i) => {
                        const a = byId.artist(artistId);
                        if (!a) return null;
                        return (
                          <li key={artistId} className="bar-row">
                            <button type="button" className="bar-row__label" onClick={() => openDetail({ kind: 'artist', id: artistId })}>
                              <span className="bar-row__rank">0{i + 1}</span>
                              <span className="bar-row__name">{a.name}</span>
                            </button>
                            <span className="bar-row__track" aria-hidden="true">
                              <span
                                className="bar-row__fill"
                                style={{
                                  width: `${Math.max(8, (seconds / stats.maxArtist) * 100)}%`,
                                  background: `linear-gradient(90deg, ${a.palette.accent}, ${a.palette.glow})`,
                                }}
                              />
                            </span>
                            <span className="bar-row__value">{formatDuration(seconds)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </ARGlassPanel>

                <ARGlassPanel kind="card" layer={12} radius={30} mode="card" dragStrength={0.1} className="stat-card" look={{ frost: 0.98, reflection: 1, tint: 0.09, bloom: 0.4 }}>
                  <div className="stat-card__head">
                    <span className="eyebrow">Moods in rotation</span>
                    <span className="stat-card__note">across {stats.uniqueCount} tracks</span>
                  </div>
                  {stats.topMoods.length === 0 ? (
                    <p className="stat-card__foot">Your mood mix appears as you listen.</p>
                  ) : (
                    <>
                      <div className="mood-bars">
                        {stats.topMoods.map(([mood, count], i) => (
                          <button
                            key={mood}
                            type="button"
                            className="mood-bar"
                            onClick={() => {
                              useAppStore.setState({ nav: 'search', detail: null });
                            }}
                            aria-label={`${mood}: ${count} tracks`}
                          >
                            <span className="mood-bar__track" aria-hidden="true">
                              <span
                                className="mood-bar__fill"
                                style={{ height: `${Math.max(14, (count / stats.maxMood) * 100)}%`, opacity: 1 - i * 0.08 }}
                              />
                            </span>
                            <span className="mood-bar__name">{mood}</span>
                            <span className="mood-bar__count">{count}</span>
                          </button>
                        ))}
                      </div>
                      <p className="stat-card__foot">Liked songs and recently played tracks shape this snapshot. Nothing leaves your browser.</p>
                    </>
                  )}
                </ARGlassPanel>
              </div>
            </>
          ) : (
            <>
              <SectionHeader eyebrow="Listening" title="Private presentation" />
              <HiddenPrivacyPanel
                title={showStats ? 'Listening history is hidden' : 'Private local presentation is on'}
                body="Top artists, moods and listening history stay off this profile screen. You can change either switch in Edit profile — your data is still saved in this browser."
              />
            </>
          )}

          {showRecent ? (
            <div className="profile-recent">
              <SectionHeader eyebrow="On repeat" title="Recently played" actionLabel="Your library" onAction={() => navigate('library')} />
              {recentTracks.length === 0 ? (
                <ARGlassPanel kind="card" layer={12} radius={26} className="profile-recent__empty" look={{ frost: 0.96, reflection: 0.96, tint: 0.06, bloom: 0.34 }}>
                  <p>Nothing played yet. Start a song and it will appear here.</p>
                </ARGlassPanel>
              ) : (
                <div className="rail rail--continue">
                  {recentTracks.map((t) => {
                    if (!t) return null;
                    const a = byId.artist(t.artistId);
                    return (
                      <ARGlassPanel key={t.id} kind="card" layer={12} radius={26} mode="card" dragStrength={0.14} className="continue-card" look={{ frost: 0.98, reflection: 1.04, thickness: 1.06, shadow: 1.02, tint: 0.085, bloom: 0.46 }}>
                        <button type="button" className="continue-card__art" onClick={() => useAppStore.getState().toggleTrack(t.id, recentlyPlayedIds)} aria-label={`Play ${t.title}`}>
                          <Artwork artStyle={t.artStyle} palette={t.palette} title={t.title} src={t.remote?.artworkUrl} />
                          <span className="continue-card__play" aria-hidden="true"><Heart size={16} fill="currentColor" /></span>
                        </button>
                        <div className="continue-card__meta">
                          <div className="continue-card__title">{t.title}</div>
                          <div className="continue-card__sub">{a?.name}</div>
                        </div>
                      </ARGlassPanel>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="profile-recent">
              <SectionHeader eyebrow="On repeat" title="Recently played" />
              <HiddenPrivacyPanel
                title="Recently played is hidden"
                body="The recent list does not appear on this profile screen. Turn on “Show recently played” in Edit profile to display it again."
              />
            </div>
          )}
        </section>

        {/* ------------------------------------------------------- Side column */}
        <aside className="profile-grid__side">
          <section className="section section--tight" aria-label="Streaming connection">
            <SectionHeader eyebrow="Streaming" title="Playback source" />
            <ARGlassPanel kind="card" layer={12} radius={30} mode="card" dragStrength={0.08} className="source-card" look={{ frost: 0.98, reflection: 1, tint: 0.09, bloom: 0.4 }}>
              <div className="source-card__head">
                <span className={`source-card__icon ${source === 'demo' ? 'is-demo' : 'is-live'}`} aria-hidden="true"><AudioLines size={18} /></span>
                <div>
                  <div className="source-card__title">{source === 'demo' ? 'Connecting…' : 'AR Stream'}</div>
                  <div className="source-card__sub">{providerName || 'AR Stream backend'}</div>
                </div>
                <span className={`status-dot ${source === 'demo' ? 'is-demo' : 'is-live'}`}><i aria-hidden="true" />{source === 'demo' ? 'Offline' : 'Live'}</span>
              </div>
              <p className="source-card__copy">
                {source === 'demo'
                  ? 'AR Stream could not be reached yet. Your library is saved in this browser and will be ready when the connection returns.'
                  : 'Songs are searched, streamed and downloaded in high quality through the AR Stream backend. Your library and downloads live in this browser.'}
              </p>
              <div className="source-card__facts">
                <span><Check size={13} aria-hidden="true" /> High-quality streaming</span>
                <span><Check size={13} aria-hidden="true" /> Offline downloads</span>
                <span><ShieldCheck size={13} aria-hidden="true" /> Local-first library</span>
              </div>
              <ARGlassButton size="sm" layer={30} onClick={() => setSettingsOpen(true)}>
                <span>Open playback settings</span>
                <ArrowUpRight size={15} strokeWidth={2} aria-hidden="true" />
              </ARGlassButton>
            </ARGlassPanel>
          </section>

          <section className="section section--tight" aria-label="Account and data">
            <SectionHeader eyebrow="Local-first" title="Your data" />
            <ARGlassPanel kind="card" layer={12} radius={30} mode="card" dragStrength={0.08} className="data-card" look={{ frost: 0.98, reflection: 1, tint: 0.09, bloom: 0.4 }}>
              <dl className="data-list">
                <div><dt>Plan</dt><dd>AR MUSIC Listener</dd></div>
                <div><dt>Profiles in this browser</dt><dd>{profiles.length}</dd></div>
                <div><dt>Library storage</dt><dd>This browser only</dd></div>
                <div><dt>Saved albums</dt><dd>{savedAlbumIds.length}</dd></div>
                <div><dt>Following</dt><dd>{followedArtistIds.length}</dd></div>
                <div><dt>Downloaded songs</dt><dd>{downloadedIds.length}</dd></div>
                <div><dt>Recent searches</dt><dd>{recentSearches.length}</dd></div>
                <div><dt>Performance</dt><dd>{modeLabel} · {perf.profile.tierLabel}</dd></div>
              </dl>
              <div className="data-card__actions data-card__actions--split">
                <ARGlassButton size="sm" tone="primary" layer={30} onClick={exportData}>
                  <CloudDownload size={15} strokeWidth={2} aria-hidden="true" />
                  <span>Export library</span>
                </ARGlassButton>
                <ARGlassButton size="sm" layer={30} onClick={() => importRef.current?.click()}>
                  <FileUp size={15} strokeWidth={2} aria-hidden="true" />
                  <span>Import library</span>
                </ARGlassButton>
                <input
                  ref={importRef}
                  type="file"
                  accept="application/json,.json,text/plain"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={onImportFile}
                  data-testid="profile-import-input"
                />
              </div>
              <p className="data-card__hint">
                Export writes a JSON file with your library, queue, settings and local profiles. Import reads a JSON export created by AR MUSIC
                and merges it into this browser — nothing is uploaded.
              </p>
              <button
                type="button"
                className="text-link text-link--sm data-card__clear"
                disabled={recentSearches.length === 0}
                onClick={() => {
                  clearRecentSearches();
                  showToast('Recent searches cleared');
                }}
              >
                Clear recent searches
              </button>
            </ARGlassPanel>
          </section>
        </aside>
      </div>
    </div>
  );
}

function HiddenPrivacyPanel({ title, body }: { title: string; body: string }) {
  return (
    <ARGlassPanel kind="card" layer={12} radius={28} className="privacy-panel" look={{ frost: 0.96, reflection: 0.96, tint: 0.06, bloom: 0.34 }}>
      <span className="privacy-panel__icon" aria-hidden="true"><Lock size={18} /></span>
      <div>
        <p className="privacy-panel__title">{title}</p>
        <p className="privacy-panel__body">{body}</p>
      </div>
    </ARGlassPanel>
  );
}

function StatTile({ label, value, icon, onClick }: { label: string; value: string; icon: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`stat-tile ${onClick ? 'is-clickable' : ''}`}
      role="listitem"
    >
      <span className="stat-tile__icon" aria-hidden="true">{icon}</span>
      <span className="stat-tile__value">{value}</span>
      <span className="stat-tile__label">{label}</span>
    </Tag>
  );
}
