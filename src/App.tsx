import { useEffect, useRef, useState } from 'react';
import { useViewport } from './utils/viewport';
import { Home, Library, Search, SlidersHorizontal } from 'lucide-react';
import { GlassCanvas } from './components/GlassCanvas';
import { PlayerBridge } from './components/PlayerBridge';
import { Sidebar, BottomNav } from './components/nav/Navigation';
import { ARGlassButton, ARGlassIconButton, ARGlassPanel } from './components/glass';
import { NowPlayingDock } from './components/player/NowPlayingDock';
import { MiniPlayer } from './components/player/MiniPlayer';
import { PlayerOverlay } from './components/player/PlayerOverlay';
import { LaunchExperience } from './components/launch/LaunchExperience';
import { SettingsModal } from './components/SettingsModal';
import { PlaylistModal } from './components/PlaylistModal';
import { AboutCreatorOverlay, CreatorCreditFooter, HelpGuideOverlay } from './components/overlays/AboutGuide';
import { ProfileEditorOverlay } from './components/overlays/ProfileEditor';
import { ProfileAvatar } from './components/ProfileAvatar';
import { resolveActiveProfile } from './data/profiles';
import { ARGlassContextMenu } from './components/glass/ARGlassContextMenu';
import { Toast } from './components/Toast';
import { LyricsScreen } from './components/lyrics/LyricsScreen';
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import { LibraryPage } from './pages/LibraryPage';
import { ProfilePage } from './pages/ProfilePage';
import { DetailPage } from './pages/DetailPage';
import { CATALOG_META } from './data/catalog';
import { useAppStore } from './store/useAppStore';

const PAGE_LABEL: Record<string, string> = {
  home: 'Home',
  search: 'Search',
  library: 'Your Library',
  profile: 'Profile',
};

function TopBar() {
  const nav = useAppStore((s) => s.nav);
  const detail = useAppStore((s) => s.detail);
  const navigate = useAppStore((s) => s.navigate);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const activeProfile = useAppStore((s) => resolveActiveProfile(s.profiles, s.activeProfileId));
  const scrollRef = useRef<HTMLDivElement>(null);

  const jumpSearch = () => {
    navigate('search');
    window.setTimeout(() => {
      const input = document.querySelector<HTMLInputElement>('.ar-search__input');
      if (input && window.matchMedia?.('(pointer: fine)').matches) input.focus();
    }, 80);
  };

  return (
    <ARGlassPanel
      as="header"
      kind="pill"
      layer={18}
      radius={999}
      mode="card"
      dragStrength={0.05}
      className="topbar"
      look={{ frost: 1.04, reflection: 1.04, thickness: 1.06, shadow: 1.08, tint: 0.085, bloom: 0.42 }}
      aria-label="Top bar"
    >
      <div className="topbar__left">
        <button type="button" className="topbar__brand" onClick={() => navigate('home')} aria-label="AR MUSIC home">
          <span className="brand__mark brand__mark--sm" aria-hidden="true">AR</span>
          <span className="topbar__brand-name">AR MUSIC</span>
        </button>
        <span className="topbar__crumb" aria-hidden="true">
          <span>{detail ? 'Collection' : PAGE_LABEL[nav]}</span>
        </span>
      </div>

      {nav !== 'search' && (
        <button type="button" className="topbar__search" onClick={jumpSearch} aria-label="Search the catalog">
          <Search size={16} strokeWidth={1.9} aria-hidden="true" />
          <span className="topbar__search-text">Search songs, artists, albums…</span>
          <kbd className="topbar__kbd" aria-hidden="true">/</kbd>
        </button>
      )}

      <div className="topbar__right">
        <span className="topbar__demo" title="Live songs stream through AR Stream">
          <i aria-hidden="true" />
          AR STREAM
        </span>
        <ARGlassIconButton label="Open settings" size="sm" layer={34} onClick={() => setSettingsOpen(true)} className="topbar__icon topbar__icon--settings">
          <SlidersHorizontal size={16} strokeWidth={1.9} aria-hidden="true" />
        </ARGlassIconButton>
        <button
          type="button"
          className="topbar__avatar"
          onClick={() => navigate('profile')}
          aria-label={activeProfile ? `Open profile for ${activeProfile.displayName}` : 'Open profile'}
        >
          <ProfileAvatar profile={activeProfile} size="sm" respectPrivacy />
        </button>
      </div>
      <div ref={scrollRef} hidden />
    </ARGlassPanel>
  );
}

export default function App() {
  const launchEnabled = useAppStore((s) => s.settings.launchAnimation);
  const launchDuration = useAppStore((s) => s.settings.launchDuration);
  const launchSound = useAppStore((s) => s.settings.launchSound);
  const reducedMotion = useAppStore((s) => s.settings.reducedMotion);
  // A fresh take runs at most once per page load. If launch was disabled at
  // load time, turning it back on in Settings must never replay it
  // unexpectedly — only the explicit Preview button replays the take.
  const [launchDone, setLaunchDone] = useState(() => !launchEnabled);
  const launching = launchEnabled && !launchDone;
  useEffect(() => {
    const root = document.documentElement;
    if (launching) root.setAttribute('data-launching', 'true');
    else root.removeAttribute('data-launching');
  }, [launching]);
  const viewport = useViewport();
  useEffect(() => {
    document.documentElement.dataset.arViewport = viewport.isMobile ? 'mobile' : 'desktop';
    document.documentElement.dataset.arOrientation = viewport.orientation;
  }, [viewport.isMobile, viewport.orientation]);
  const nav = useAppStore((s) => s.nav);
  const detail = useAppStore((s) => s.detail);
  const playerOpen = useAppStore((s) => s.playerOpen);
  const lyricsOpen = useAppStore((s) => s.lyricsOpen);
  const overlayOpen = useAppStore(
    (s) => s.settingsOpen || s.playlistModalOpen || s.queueOpen || s.lyricsOpen || s.aboutOpen || s.guideOpen || s.profileEditorOpen,
  );
  const contentRef = useRef<HTMLElement>(null);
  const lastScroll = useRef(0);
  const prevPlayerOpen = useRef(playerOpen);
  const routeKey = `${nav}|${detail?.kind ?? ''}|${detail?.id ?? ''}`;
  const prevRoute = useRef(routeKey);

  // Reset scroll position when the page/collection changes.
  useEffect(() => {
    if (prevRoute.current !== routeKey) {
      prevRoute.current = routeKey;
      contentRef.current?.scrollTo({ top: 0 });
    }
  }, [routeKey]);

  // Pause the shell while the full-screen player is open; restore scroll after.
  useEffect(() => {
    const wasOpen = prevPlayerOpen.current;
    prevPlayerOpen.current = playerOpen;
    if (wasOpen && !playerOpen) {
      const id = requestAnimationFrame(() => {
        if (contentRef.current) contentRef.current.scrollTop = lastScroll.current;
      });
      return () => cancelAnimationFrame(id);
    }
  }, [playerOpen]);

  // Global shortcuts: "/" or Cmd/Ctrl+K jumps to Search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        useAppStore.getState().navigate('search');
        window.setTimeout(() => {
          const input = document.querySelector<HTMLInputElement>('.ar-search__input');
          if (input) input.focus();
        }, 80);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Fresh launch owns the whole viewport on AMOLED black: the shell and Home
  // are not mounted until the take finishes (or Skip/Escape ends it), so there
  // is never a flash of the app behind or before the launch layer.
  if (launching) {
    return (
      <div className="app app--launching">
        <LaunchExperience
          durationSec={launchDuration}
          launchSound={launchSound}
          reducedMotion={reducedMotion}
          onDone={() => setLaunchDone(true)}
        />
      </div>
    );
  }

  return (
    <div className={`app ${playerOpen ? 'is-player-open' : ''} ${overlayOpen ? 'has-overlay' : ''} ${lyricsOpen ? 'is-lyrics-open' : ''}`}>
      <GlassCanvas />
      <PlayerBridge />

      <div className="app-shell" aria-hidden={playerOpen || overlayOpen || undefined}>
        <Sidebar />

        <div className="app-main">
          <TopBar />
          <main
            className="app-content"
            id="main-content"
            ref={contentRef}
            onScroll={() => {
              if (!prevPlayerOpen.current && contentRef.current) lastScroll.current = contentRef.current.scrollTop;
            }}
          >
            {detail ? (
              <DetailPage />
            ) : nav === 'home' ? (
              <HomePage />
            ) : nav === 'search' ? (
              <SearchPage />
            ) : nav === 'library' ? (
              <LibraryPage />
            ) : (
              <ProfilePage />
            )}
            <CreatorCreditFooter />
            <footer className="app-footer">
              <div className="app-footer__brand"><span className="brand__mark brand__mark--xs" aria-hidden="true">AR</span><span>AR MUSIC</span></div>
              <p>
                Real songs search and stream in high quality through AR Stream, with lyrics via LRCLIB. Liquid Glass rendered in real time with WebGL2.
              </p>
              <div className="app-footer__links">
                <button type="button" className="text-link text-link--sm" onClick={() => useAppStore.getState().openLibraryTab('liked')}>
                  <Library size={14} aria-hidden="true" /> Library
                </button>
                <button type="button" className="text-link text-link--sm" onClick={() => useAppStore.getState().navigate('home')}>
                  <Home size={14} aria-hidden="true" /> Home
                </button>
                <button type="button" className="text-link text-link--sm" onClick={() => useAppStore.getState().setSettingsOpen(true)}>
                  <SlidersHorizontal size={14} aria-hidden="true" /> Settings
                </button>
              </div>
            </footer>
          </main>
        </div>

        <NowPlayingDock />
      </div>

      {!playerOpen && (
        <>
          <MiniPlayer />
          <div className="mobile-nav-wrap">
            <BottomNav />
          </div>
        </>
      )}

      <PlayerOverlay />
      <LyricsScreen />
      <SettingsModal />
      <PlaylistModal />
      <AboutCreatorOverlay />
      <HelpGuideOverlay />
      <ProfileEditorOverlay />
      <ARGlassContextMenu />
      <Toast />
    </div>
  );
}
