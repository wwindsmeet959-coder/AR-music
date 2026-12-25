import { useRef } from 'react';
import {
  AudioLines,
  Download,
  Heart,
  Home,
  Library,
  Plus,
  Search,
  Settings,
  User,
} from 'lucide-react';
import type { NavKey } from '../../data/types';
import { resolveActiveProfile } from '../../data/profiles';
import { useAppStore } from '../../store/useAppStore';
import { ARGlassPanel, ARGlassIconButton } from '../glass/ARGlass';
import { ProfileAvatar } from '../ProfileAvatar';
import { useNavIndicator } from './useNavIndicator';

interface NavItem {
  key: NavKey;
  label: string;
  icon: typeof Home;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'home', label: 'Home', icon: Home },
  { key: 'search', label: 'Search', icon: Search },
  { key: 'library', label: 'Library', icon: Library },
  { key: 'profile', label: 'Profile', icon: User },
];

const NAV_COPY: Record<NavKey, string> = {
  home: 'Home',
  search: 'Search',
  library: 'Your Library',
  profile: 'Profile',
};

// ---------------------------------------------------------------------------
// Sidebar — desktop floating glass rail + tablet icon rail
// ---------------------------------------------------------------------------

export function Sidebar() {
  const nav = useAppStore((s) => s.nav);
  const detail = useAppStore((s) => s.detail);
  const navigate = useAppStore((s) => s.navigate);
  const openLibraryTab = useAppStore((s) => s.openLibraryTab);
  const openDetail = useAppStore((s) => s.openDetail);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setPlaylistModalOpen = useAppStore((s) => s.setPlaylistModalOpen);
  const likedCount = useAppStore((s) => s.likedTrackIds.length);
  const userPlaylists = useAppStore((s) => s.userPlaylists);
  const providerName = useAppStore((s) => s.providerName);
  const source = useAppStore((s) => s.source);
  const activeProfile = useAppStore((s) => resolveActiveProfile(s.profiles, s.activeProfileId));
  const navRef = useRef<HTMLElement | null>(null);
  const indicator = useNavIndicator({ active: nav, containerRef: navRef, radius: 18, layer: 22 });
  const activeNav = detail ? null : nav;

  return (
    <ARGlassPanel
      as="aside"
      kind="panel"
      layer={10}
      radius={34}
      mode="card"
      dragStrength={0.045}
      look={{ frost: 0.92, reflection: 0.95, thickness: 1.08, shadow: 1.06, tint: 0.07, bloom: 0.42 }}
      className="sidebar"
      aria-label="AR MUSIC navigation"
    >
      <div className="brand">
        <div className="brand__mark" aria-hidden="true">
          <span>AR</span>
        </div>
        <div className="brand__text">
          <div className="brand__name">AR MUSIC</div>
          <div className="brand__sub">LIQUID SOUND SYSTEM</div>
        </div>
      </div>

      <div className="eyebrow sidebar__section-label">Listen</div>
      <nav className="side-nav" ref={navRef} aria-label="Primary">
        <div ref={indicator.ref} className="nav-indicator-proxy" aria-hidden="true" />
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const active = activeNav === key;
          return (
            <button
              key={key}
              type="button"
              data-nav={key}
              className={`side-nav__item ${active ? 'is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              aria-label={label}
              onClick={() => navigate(key)}
            >
              <span className="side-nav__icon" aria-hidden="true"><Icon size={20} strokeWidth={active ? 2.2 : 1.8} /></span>
              <span className="side-nav__label">{label}</span>
              {key === 'library' && likedCount > 0 && <span className="side-nav__count">{likedCount}</span>}
            </button>
          );
        })}
      </nav>

      <div className="sidebar__rule" aria-hidden="true" />

      <div className="sidebar__collection">
        <div className="eyebrow sidebar__section-label">Your collection</div>
        <button type="button" className={`side-link ${nav === 'library' && detail === null ? '' : ''}`} onClick={() => openLibraryTab('liked')}>
          <span className="side-link__icon side-link__icon--liked" aria-hidden="true"><Heart size={16} fill="currentColor" /></span>
          <span className="side-link__label">Liked Songs</span>
          <span className="side-link__meta">{likedCount}</span>
        </button>
        <button type="button" className="side-link" onClick={() => openLibraryTab('downloads')}>
          <span className="side-link__icon" aria-hidden="true"><Download size={16} /></span>
          <span className="side-link__label">Offline</span>
        </button>
        {userPlaylists.slice(0, 3).map((p) => (
          <button
            key={p.id}
            type="button"
            className={`side-link ${detail?.kind === 'userPlaylist' && detail.id === p.id ? 'is-active' : ''}`}
            onClick={() => openDetail({ kind: 'userPlaylist', id: p.id })}
          >
            <span className="side-link__dot" style={{ background: p.palette.accent }} aria-hidden="true" />
            <span className="side-link__label">{p.name}</span>
            <span className="side-link__meta">{p.trackIds.length}</span>
          </button>
        ))}
        <button type="button" className="side-link side-link--new" onClick={() => setPlaylistModalOpen(true)}>
          <span className="side-link__icon" aria-hidden="true"><Plus size={16} /></span>
          <span className="side-link__label">New playlist</span>
        </button>
      </div>

      <div className="sidebar__spacer" />

      <div className="sidebar__footer">
        <div className="provider-chip" title={providerName || 'Streaming status'}>
          <span className={`provider-chip__dot ${source === 'demo' ? 'is-demo' : 'is-live'}`} aria-hidden="true" />
          <span className="provider-chip__text">
            <span className="provider-chip__title">{source === 'demo' ? 'Connecting…' : 'Connected'}</span>
            <span className="provider-chip__sub">{providerName}</span>
          </span>
          <AudioLines size={15} aria-hidden="true" />
        </div>
        <div className="sidebar__actions">
          <ARGlassIconButton label="Settings" size="sm" layer={34} onClick={() => setSettingsOpen(true)}>
            <Settings size={17} strokeWidth={1.9} aria-hidden="true" />
          </ARGlassIconButton>
          <button
            type="button"
            className="sidebar__profile"
            onClick={() => navigate('profile')}
            aria-label={activeProfile ? `Open profile for ${activeProfile.displayName}` : 'Open profile'}
          >
            <ProfileAvatar profile={activeProfile} size="sm" respectPrivacy />
            <span className="sidebar__profile-text">
              <span className="sidebar__profile-name">{activeProfile ? activeProfile.displayName : 'Your profile'}</span>
              <span className="sidebar__profile-plan">{activeProfile ? `@${activeProfile.username}` : 'Local profile'}</span>
            </span>
          </button>
        </div>
      </div>
    </ARGlassPanel>
  );
}

// ---------------------------------------------------------------------------
// BottomNav — mobile floating liquid glass tab bar
// ---------------------------------------------------------------------------

export function BottomNav() {
  const nav = useAppStore((s) => s.nav);
  const detail = useAppStore((s) => s.detail);
  const navigate = useAppStore((s) => s.navigate);
  const navRef = useRef<HTMLDivElement | null>(null);
  const indicator = useNavIndicator({ active: nav, containerRef: navRef, radius: 24, layer: 64 });
  const activeNav = detail ? null : nav;

  return (
    <ARGlassPanel
      as="nav"
      kind="panel"
      layer={62}
      radius={999}
      mode="card"
      dragStrength={0.03}
      look={{ frost: 1.45, reflection: 1.2, thickness: 1.35, shadow: 1.35, tint: 0.06, dim: 0.2, bloom: 0.55 }}
      className="bottom-nav"
      aria-label="Primary mobile navigation"
    >
      <div className="bottom-nav__inner" ref={navRef}>
        <div ref={indicator.ref} className="nav-indicator-proxy" aria-hidden="true" />
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const active = activeNav === key;
          return (
            <button
              key={key}
              type="button"
              data-nav={key}
              className={`bottom-nav__item ${active ? 'is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              aria-label={NAV_COPY[key]}
              onClick={() => navigate(key)}
            >
              <Icon size={21} strokeWidth={active ? 2.3 : 1.8} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </ARGlassPanel>
  );
}
