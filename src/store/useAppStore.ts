import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PALETTES, tracks, byId, playlists as catalogPlaylists, EMPTY_TRACK, registerRemoteTrack } from '../data/catalog';
import type { ArtStyle, NavKey, Palette, Track } from '../data/types';
import type { LyricStyle } from '../lyrics/types';
import { isMoodId, resolveTrackMood, type MoodId } from '../data/moods';
import { canDownloadTrack, downloadTrackAudio, saveBlobToDevice } from '../audio/downloads';
import { deleteOfflineAudio } from '../audio/offlineStore';
import {
  deleteProfileFromList,
  resetProfileInList,
  sanitizeImportedProfiles,
  resolveActiveProfile,
  saveProfileInList,
  type ProfileDraft,
  type ProfileSaveResult,
  type UserProfile,
} from '../data/profiles';
import { normalizePerformanceMode, type PerformanceMode } from '../performance/policy';

export type { PerformanceMode } from '../performance/policy';

let radioSeq = 0;
let radioController: AbortController | null = null;

interface RawRadioTrack {
  videoId?: string;
  title?: string;
  artists?: string[];
  artistLine?: string;
  albumTitle?: string;
  durationSec?: number;
  artworkUrl?: string;
  plays?: string;
  explicit?: boolean;
}

interface RawRadioResponse {
  tracks?: RawRadioTrack[];
  error?: { message?: string };
}

export type ThemePreference = 'light' | 'dark' | 'system';
export type ArtworkTransition = 'scatter' | 'paper-crush' | 'disappear' | 'liquid-morph';
export type RepeatMode = 'off' | 'all' | 'one';

export interface UserPlaylist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  palette: Palette;
  artStyle: ArtStyle;
  createdAt: number;
}

export interface SettingsState {
  theme: ThemePreference;
  /** Rendering performance mode (replaces the old glass quality selector). */
  performanceMode: PerformanceMode;
  glassIntensity: number;
  frostIntensity: number;
  refractionIntensity: number;
  reflectionIntensity: number;
  thicknessIntensity: number;
  animationSpeed: number;
  physicsSensitivity: number;
  reducedMotion: boolean;
  artworkTransition: ArtworkTransition;
  lyricStyle: LyricStyle;
  visualizer: boolean;
  crossfade: number;
  gapless: boolean;
  playbackSpeed: number;
  equalizerEnabled: boolean;
  equalizer: number[];
  volume: number;
  muted: boolean;
  /** Launch experience: play the cinematic launch animation on start. */
  launchAnimation: boolean;
  /** Launch experience: play the original glass-pop signature sound. */
  launchSound: boolean;
  /** Launch experience: full take duration in seconds (1.5–4.0, default 2.8). */
  launchDuration: number;
}

export interface ToastMessage {
  id: number;
  message: string;
  tone?: 'default' | 'success' | 'warning';
}

export interface ContextMenuState {
  x: number;
  y: number;
  trackId: string;
  source?: 'track' | 'queue' | 'playlist';
  queueIndex?: number;
  playlistId?: string;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

export const DEFAULT_SETTINGS: SettingsState = {
  theme: 'light',
  performanceMode: 'auto',
  glassIntensity: 0.62,
  frostIntensity: 0.38,
  refractionIntensity: 0.6,
  reflectionIntensity: 0.62,
  thicknessIntensity: 0.58,
  animationSpeed: 1,
  physicsSensitivity: 0.7,
  reducedMotion: false,
  artworkTransition: 'liquid-morph',
  lyricStyle: 'karaoke',
  visualizer: true,
  crossfade: 0,
  gapless: true,
  playbackSpeed: 1,
  equalizerEnabled: false,
  equalizer: [0, 0, 0, 0, 0],
  volume: 0.78,
  muted: false,
  launchAnimation: true,
  launchSound: true,
  launchDuration: 2.8,
};

function clampLaunchDuration(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.launchDuration;
  return Math.round(Math.max(1.5, Math.min(4, n)) * 10) / 10;
}

const SEED_USER_PLAYLISTS: UserPlaylist[] = [];

interface PlaybackState {
  queue: string[];
  queueIndex: number;
  currentTrackId: string;
  isPlaying: boolean;
  progress: number;
  duration: number;
  shuffle: boolean;
  repeat: RepeatMode;
  history: string[];
  source: 'demo' | 'provider';
  providerName: string;
  playbackError: string | null;
  seekNonce: number;
  transportNonce: number;
  /** True while Home/Search playback is filling the queue as a mood radio. */
  radioActive: boolean;
  radioMood: MoodId;
  radioLoading: boolean;
  radioError: string | null;
  /** The current song ended at the queue boundary; advance once the next batch lands. */
  pendingAutoAdvance: boolean;
}

interface LibraryState {
  likedTrackIds: string[];
  savedAlbumIds: string[];
  followedArtistIds: string[];
  downloadedTrackIds: string[];
  downloadingTrackIds: string[];
  userPlaylists: UserPlaylist[];
  recentlyPlayedIds: string[];
  recentSearches: string[];
}

export interface DetailRoute {
  kind: 'album' | 'playlist' | 'artist' | 'userPlaylist';
  id: string;
}

export type LibraryTab = 'liked' | 'playlists' | 'albums' | 'artists' | 'downloads';

interface UiState {
  nav: NavKey;
  libraryTab: LibraryTab;
  detail: DetailRoute | null;
  playerOpen: boolean;
  queueOpen: boolean;
  lyricsOpen: boolean;
  settingsOpen: boolean;
  aboutOpen: boolean;
  guideOpen: boolean;
  profileEditorOpen: boolean;
  profileEditorId: string | null;
  playlistModalOpen: boolean;
  contextMenu: ContextMenuState | null;
  toast: ToastMessage | null;
  hasOnboarded: boolean;
}

interface ProfileState {
  /** Local-only listener profiles stored in this browser. */
  profiles: UserProfile[];
  activeProfileId: string | null;
}

interface Actions {
  navigate: (nav: NavKey) => void;
  setLibraryTab: (tab: LibraryTab) => void;
  openLibraryTab: (tab: LibraryTab) => void;
  openDetail: (detail: DetailRoute) => void;
  closeDetail: () => void;
  openPlayer: () => void;
  closePlayer: () => void;
  openLyrics: () => void;
  closeLyrics: () => void;
  setQueueOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setAboutOpen: (open: boolean) => void;
  setGuideOpen: (open: boolean) => void;
  openProfileEditor: (profileId?: string | null) => void;
  closeProfileEditor: () => void;
  setActiveProfile: (profileId: string) => void;
  saveProfile: (draft: ProfileDraft) => ProfileSaveResult;
  deleteProfile: (profileId: string) => void;
  resetProfile: (profileId: string) => void;
  importLibraryJson: (raw: string) => void;
  setPlaylistModalOpen: (open: boolean) => void;
  setContextMenu: (menu: ContextMenuState | null) => void;
  showToast: (message: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id?: number) => void;

  toggleTrack: (trackId: string, queue?: string[]) => void;
  playTrack: (trackId: string, queue?: string[]) => void;
  /** Play a song and build a random, artist-diverse radio queue in its mood. */
  playRadio: (trackId: string, opts?: { mood?: MoodId }) => void;
  toggleRadio: (trackId: string, opts?: { mood?: MoodId }) => void;
  retryRadio: () => void;
  playShuffled: (trackIds: string[]) => void;
  togglePlay: () => void;
  pause: () => void;
  next: (auto?: boolean) => void;
  previous: () => void;
  seekTo: (seconds: number) => void;
  setProgressFromEngine: (seconds: number, duration?: number) => void;
  handleEnded: () => void;
  restartCurrent: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  setEqualizerBand: (index: number, value: number) => void;
  setPlaybackError: (message: string | null) => void;
  markEndedAtQueueEnd: () => void;

  playNext: (trackId: string) => void;
  addToQueue: (trackId: string) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  clearQueue: () => void;
  playFromQueue: (index: number) => void;

  toggleLike: (trackId: string) => void;
  toggleSaveAlbum: (albumId: string) => void;
  toggleFollowArtist: (artistId: string) => void;
  toggleDownload: (trackId: string) => Promise<void>;
  createPlaylist: (name: string) => string | null;
  deletePlaylist: (playlistId: string) => void;
  addToPlaylist: (playlistId: string, trackId: string) => void;
  removeFromPlaylist: (playlistId: string, trackId: string) => void;
  addRecentSearch: (query: string) => void;
  clearRecentSearches: () => void;

  updateSetting: <K extends keyof SettingsState>(key: K, value: SettingsState[K]) => void;
  resetGlassSettings: () => void;
  resetAllSettings: () => void;
}

export type AppState = PlaybackState & LibraryState & UiState & ProfileState & { settings: SettingsState } & Actions;

/** Resolve the next track according to shuffle / repeat, without mutating state. */
export function resolveNext(state: Pick<PlaybackState, 'queue' | 'queueIndex' | 'currentTrackId' | 'shuffle' | 'repeat'>, auto = false): { trackId: string | null; index: number; restart?: boolean } {
  const { queue, queueIndex, shuffle, repeat } = state;
  if (queue.length === 0) return { trackId: null, index: -1 };
  if (auto && repeat === 'one') return { trackId: state.currentTrackId, index: queueIndex, restart: true };
  if (shuffle && queue.length > 1) {
    const candidates = queue.map((_, i) => i).filter((i) => i !== queueIndex);
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    return { trackId: queue[pick], index: pick };
  }
  const nextIndex = queueIndex + 1;
  if (nextIndex < queue.length) return { trackId: queue[nextIndex], index: nextIndex };
  if (repeat === 'all' || !auto) return { trackId: queue[0], index: 0 };
  return { trackId: null, index: queueIndex };
}

let toastCounter = 1;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

const initialPlayback: PlaybackState = {
  queue: [],
  queueIndex: 0,
  currentTrackId: '',
  isPlaying: false,
  progress: 0,
  duration: 0,
  shuffle: false,
  repeat: 'off',
  history: [],
  source: 'provider',
  providerName: 'Ready when you are',
  playbackError: null,
  seekNonce: 0,
  transportNonce: 0,
  radioActive: false,
  radioMood: 'normal',
  radioLoading: false,
  radioError: null,
  pendingAutoAdvance: false,
};

const initialLibrary: LibraryState = {
  likedTrackIds: [],
  savedAlbumIds: [],
  followedArtistIds: [],
  downloadedTrackIds: [],
  downloadingTrackIds: [],
  userPlaylists: SEED_USER_PLAYLISTS,
  recentlyPlayedIds: [],
  recentSearches: [],
};

const initialUi: UiState = {
  nav: 'home',
  libraryTab: 'liked',
  detail: null,
  playerOpen: false,
  queueOpen: false,
  lyricsOpen: false,
  settingsOpen: false,
  aboutOpen: false,
  guideOpen: false,
  profileEditorOpen: false,
  profileEditorId: null,
  playlistModalOpen: false,
  contextMenu: null,
  toast: null,
  hasOnboarded: true,
};

const initialProfiles: ProfileState = {
  profiles: [],
  activeProfileId: null,
};

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      ...initialPlayback,
      ...initialLibrary,
      ...initialUi,
      ...initialProfiles,
      settings: { ...DEFAULT_SETTINGS, reducedMotion: prefersReducedMotion() },

      // ---------------------------------------------------------------- UI
      navigate: (nav) => set({ nav, detail: null, libraryTab: nav === 'library' ? get().libraryTab : get().libraryTab, contextMenu: null }),
      setLibraryTab: (tab) => set({ libraryTab: tab }),
      openLibraryTab: (tab) => set({ nav: 'library', libraryTab: tab, detail: null, contextMenu: null }),
      openDetail: (detail) => set({ detail, contextMenu: null }),
      closeDetail: () => set({ detail: null }),
      openPlayer: () => set({ playerOpen: true, queueOpen: false, contextMenu: null }),
      closePlayer: () => set({ playerOpen: false, queueOpen: false, lyricsOpen: false }),
      openLyrics: () => set({ lyricsOpen: true, queueOpen: false, contextMenu: null }),
      closeLyrics: () => set({ lyricsOpen: false }),
      setQueueOpen: (open) => set({ queueOpen: open }),
      setSettingsOpen: (open) => set({ settingsOpen: open, ...(open ? { aboutOpen: false, guideOpen: false, profileEditorOpen: false, profileEditorId: null } : {}), contextMenu: null }),
      setAboutOpen: (open) => set({ aboutOpen: open, ...(open ? { settingsOpen: false, guideOpen: false, profileEditorOpen: false, profileEditorId: null, contextMenu: null } : {}) }),
      setGuideOpen: (open) => set({ guideOpen: open, ...(open ? { settingsOpen: false, aboutOpen: false, profileEditorOpen: false, profileEditorId: null, contextMenu: null } : {}) }),
      openProfileEditor: (profileId = null) =>
        set({ profileEditorOpen: true, profileEditorId: profileId ?? null, aboutOpen: false, guideOpen: false, settingsOpen: false, contextMenu: null }),
      closeProfileEditor: () => set({ profileEditorOpen: false, profileEditorId: null }),
      setActiveProfile: (profileId) => {
        const s = get();
        if (!s.profiles.some((p) => p.id === profileId)) return;
        set({ activeProfileId: profileId });
      },
      saveProfile: (draft) => {
        const s = get();
        const result = saveProfileInList(s.profiles, draft);
        if (!result.ok || !result.profile || !result.profiles) return result;
        const wasEdit = Boolean(draft.id);
        set({ profiles: result.profiles, activeProfileId: result.profile.id, profileEditorOpen: false, profileEditorId: null });
        s.showToast(wasEdit ? 'Profile updated' : 'Profile created', 'success');
        return result;
      },
      deleteProfile: (profileId) => {
        const s = get();
        const { profiles, nextActiveId } = deleteProfileFromList(s.profiles, profileId);
        const activeProfileId =
          s.activeProfileId === profileId || !profiles.some((p) => p.id === s.activeProfileId) ? nextActiveId : s.activeProfileId;
        set({
          profiles,
          activeProfileId,
          profileEditorOpen: s.profileEditorId === profileId ? false : s.profileEditorOpen,
          profileEditorId: s.profileEditorId === profileId ? null : s.profileEditorId,
        });
        s.showToast('Profile deleted');
      },
      resetProfile: (profileId) => {
        const s = get();
        set({ profiles: resetProfileInList(s.profiles, profileId) });
        s.showToast('Profile reset to defaults', 'success');
      },
      importLibraryJson: (raw) => {
        const s = get();
        let payload: Record<string, unknown> | null = null;
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
        } catch {
          payload = null;
        }
        if (!payload || (!payload.library && !payload.settings && !payload.queue)) {
          s.showToast('That file is not an AR MUSIC library export.', 'warning');
          return;
        }
        const patch: Partial<AppState> = {};
        // Settings: merge exported values over defaults, sanitising the two fields
        // whose types changed between versions.
        if (payload.settings && typeof payload.settings === 'object') {
          const imported = payload.settings as Partial<SettingsState> & { quality?: unknown };
          const mode = normalizePerformanceMode(imported.performanceMode ?? imported.quality);
          patch.settings = {
            ...DEFAULT_SETTINGS,
            ...s.settings,
            ...imported,
            performanceMode: mode,
            launchDuration: clampLaunchDuration(imported.launchDuration ?? s.settings.launchDuration),
            reducedMotion: Boolean(imported.reducedMotion ?? s.settings.reducedMotion),
          };
        }
        const lib = payload.library && typeof payload.library === 'object' ? (payload.library as Record<string, unknown>) : null;
        const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
        if (lib) {
          const knownTracks = (list: string[]) => [...new Set(list.filter((id) => Boolean(byId.track(id))))];
          if (Array.isArray(lib.likedTrackIds)) patch.likedTrackIds = knownTracks(strings(lib.likedTrackIds));
          if (Array.isArray(lib.savedAlbumIds)) patch.savedAlbumIds = [...new Set(strings(lib.savedAlbumIds))];
          if (Array.isArray(lib.followedArtistIds)) patch.followedArtistIds = [...new Set(strings(lib.followedArtistIds))];
          if (Array.isArray(lib.downloadedTrackIds)) patch.downloadedTrackIds = knownTracks(strings(lib.downloadedTrackIds));
          if (Array.isArray(lib.recentlyPlayedIds)) patch.recentlyPlayedIds = knownTracks(strings(lib.recentlyPlayedIds)).slice(0, 24);
          if (Array.isArray(lib.recentSearches)) patch.recentSearches = strings(lib.recentSearches).map((q) => q.trim()).filter(Boolean).slice(0, 8);
          if (Array.isArray(lib.userPlaylists)) {
            const paletteKeys = Object.keys(PALETTES) as (keyof typeof PALETTES)[];
            const artStyles: ArtStyle[] = ['ripple', 'orbit', 'veil', 'bloom', 'fold', 'tide', 'totem', 'solar', 'horizon', 'paper', 'monolith', 'echo'];
            const existingIds = new Set(s.userPlaylists.map((p) => p.id));
            const importedPlaylists: UserPlaylist[] = [];
            lib.userPlaylists.forEach((rawP, i) => {
              if (!rawP || typeof rawP !== 'object') return;
              const p = rawP as Record<string, unknown>;
              const name = typeof p.name === 'string' ? p.name.trim().slice(0, 42) : '';
              if (!name) return;
              const rawPalette = (p.palette && typeof p.palette === 'object' ? p.palette : null) as Partial<Palette> | null;
              const fallbackPalette = PALETTES[paletteKeys[(s.userPlaylists.length + i) % paletteKeys.length]];
              const palette: Palette =
                rawPalette && typeof rawPalette.ink === 'string' && typeof rawPalette.base === 'string' && typeof rawPalette.deep === 'string' && typeof rawPalette.accent === 'string' && typeof rawPalette.glow === 'string' && typeof rawPalette.paper === 'string'
                  ? (rawPalette as Palette)
                  : fallbackPalette;
              const idBase = `up-import-${Date.now().toString(36)}-${i}`;
              let id = idBase;
              let n = 0;
              while (existingIds.has(id)) id = `${idBase}-${++n}`;
              existingIds.add(id);
              importedPlaylists.push({
                id,
                name,
                description: typeof p.description === 'string' && p.description.trim() ? p.description.trim().slice(0, 160) : 'Personal playlist',
                trackIds: knownTracks(strings(p.trackIds)),
                palette,
                artStyle: artStyles.includes(p.artStyle as ArtStyle) ? (p.artStyle as ArtStyle) : 'ripple',
                createdAt: typeof p.createdAt === 'number' && p.createdAt > 0 ? p.createdAt : Date.now(),
              });
            });
            if (importedPlaylists.length) patch.userPlaylists = [...importedPlaylists, ...s.userPlaylists];
          }
        }
        if (payload.queue && typeof payload.queue === 'object') {
          const q = payload.queue as Record<string, unknown>;
          const ids = strings(q.trackIds).filter((id) => Boolean(byId.track(id)));
          if (ids.length) {
            const index = Math.max(0, Math.min(ids.length - 1, Number(q.index) || 0));
            const track = byId.track(ids[index]);
            patch.queue = ids;
            patch.queueIndex = index;
            patch.currentTrackId = ids[index];
            patch.duration = track?.duration ?? 0;
            patch.progress = 0;
            patch.isPlaying = false;
            patch.shuffle = Boolean(q.shuffle);
            patch.repeat = q.repeat === 'all' || q.repeat === 'one' ? q.repeat : 'off';
            patch.radioActive = false;
            patch.playbackError = null;
            patch.transportNonce = s.transportNonce + 1;
            patch.seekNonce = s.seekNonce + 1;
          }
        }
        if (Array.isArray(payload.profiles)) {
          const merged = sanitizeImportedProfiles(s.profiles, payload.profiles);
          patch.profiles = merged;
          const wanted =
            typeof payload.activeProfileId === 'string' && merged.some((p) => p.id === payload.activeProfileId)
              ? payload.activeProfileId
              : null;
          const active = wanted ?? s.activeProfileId;
          patch.activeProfileId = merged.some((p) => p.id === active) ? active : merged[0]?.id ?? null;
        }
        set(patch);
        s.showToast('Library imported', 'success');
      },
      setPlaylistModalOpen: (open) => set({ playlistModalOpen: open, contextMenu: null }),
      setContextMenu: (menu) => set({ contextMenu: menu }),
      showToast: (message, tone = 'default') => {
        const id = toastCounter++;
        set({ toast: { id, message, tone } });
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          if (get().toast?.id === id) set({ toast: null });
        }, 2600);
      },
      dismissToast: (id) => {
        if (id === undefined || get().toast?.id === id) set({ toast: null });
      },

      // ---------------------------------------------------------- transport
      playTrack: (trackId, queue) => {
        const track = byId.track(trackId);
        if (!track) return;
        // An explicit collection queue (album, playlist, library) is not a radio.
        radioSeq += 1;
        radioController?.abort();
        radioController = null;
        const prev = get();
        let nextQueue = queue && queue.length ? [...queue] : prev.queue.includes(trackId) ? [...prev.queue] : [trackId, ...prev.queue];
        let index = nextQueue.indexOf(trackId);
        if (index < 0) {
          nextQueue = [trackId, ...nextQueue];
          index = 0;
        }
        const history = prev.currentTrackId && prev.currentTrackId !== trackId
          ? [prev.currentTrackId, ...prev.history.filter((h) => h !== prev.currentTrackId)].slice(0, 30)
          : prev.history;
        const recent = [trackId, ...prev.recentlyPlayedIds.filter((id) => id !== trackId)].slice(0, 24);
        const isNewTrack = prev.currentTrackId !== trackId;
        set({
          queue: nextQueue,
          queueIndex: index,
          currentTrackId: trackId,
          isPlaying: true,
          progress: 0,
          duration: track.duration,
          playbackError: null,
          history,
          recentlyPlayedIds: recent,
          radioActive: false,
          radioLoading: false,
          radioError: null,
          pendingAutoAdvance: false,
          transportNonce: isNewTrack ? prev.transportNonce : prev.transportNonce + 1,
          seekNonce: prev.seekNonce + 1,
        });
      },
      toggleTrack: (trackId, queue) => {
        const state = get();
        if (state.currentTrackId === trackId) {
          state.togglePlay();
        } else {
          state.playTrack(trackId, queue);
        }
      },
      playRadio: (trackId, opts) => {
        const track = byId.track(trackId);
        if (!track) return;
        const prev = get();
        const mood: MoodId = opts?.mood && isMoodId(opts.mood) ? opts.mood : resolveTrackMood(track);
        const seq = ++radioSeq;
        radioController?.abort();
        radioController = null;
        const history = prev.currentTrackId && prev.currentTrackId !== trackId
          ? [prev.currentTrackId, ...prev.history.filter((h) => h !== prev.currentTrackId)].slice(0, 30)
          : prev.history;
        const recent = [trackId, ...prev.recentlyPlayedIds.filter((id) => id !== trackId)].slice(0, 24);
        const isNewTrack = prev.currentTrackId !== trackId;
        set({
          queue: [trackId],
          queueIndex: 0,
          currentTrackId: trackId,
          isPlaying: true,
          progress: 0,
          duration: track.duration,
          playbackError: null,
          history,
          recentlyPlayedIds: recent,
          radioActive: true,
          radioMood: mood,
          radioLoading: true,
          radioError: null,
          pendingAutoAdvance: false,
          transportNonce: isNewTrack ? prev.transportNonce : prev.transportNonce + 1,
          seekNonce: prev.seekNonce + 1,
        });
        void fetchAndAppendRadio(mood, 16, seq);
      },
      toggleRadio: (trackId, opts) => {
        const state = get();
        if (state.currentTrackId === trackId) {
          state.togglePlay();
        } else {
          state.playRadio(trackId, opts);
        }
      },
      retryRadio: () => {
        const s = get();
        if (!s.radioActive || s.radioLoading) return;
        const mood = resolveTrackMood(byId.track(s.currentTrackId)) ?? s.radioMood;
        void fetchAndAppendRadio(mood, 16, radioSeq);
      },
      playShuffled: (trackIds) => {
        if (!trackIds.length) return;
        const shuffled = [...trackIds].sort(() => Math.random() - 0.5);
        const s = get();
        s.playTrack(shuffled[0], shuffled);
        if (!s.shuffle) set({ shuffle: true });
        s.showToast('Shuffling this collection', 'success');
      },
      togglePlay: () => {
        const s = get();
        if (!s.currentTrackId) return;
        const track = byId.track(s.currentTrackId);
        set({ isPlaying: !s.isPlaying, playbackError: null, duration: track?.duration ?? s.duration });
      },
      pause: () => set({ isPlaying: false }),
      next: (auto = false) => {
        const s = get();
        const res = resolveNext(s, auto);
        if (!res.trackId) {
          if (s.radioActive) {
            // End of this radio batch: keep going in the same mood as soon as
            // the next batch of songs arrives.
            if (!s.pendingAutoAdvance) set({ pendingAutoAdvance: true });
            if (!s.radioLoading) maybeRefillRadio(s.queueIndex, true);
            return;
          }
          set({ isPlaying: false });
          return;
        }
        if (res.restart) {
          set({ progress: 0, transportNonce: s.transportNonce + 1, seekNonce: s.seekNonce + 1 });
          return;
        }
        const track = byId.track(res.trackId);
        if (!track) return;
        const nextIndex = res.index < 0 ? s.queueIndex : res.index;
        set({
          queueIndex: nextIndex,
          currentTrackId: res.trackId,
          progress: 0,
          duration: track.duration,
          isPlaying: true,
          playbackError: null,
          history: s.currentTrackId ? [s.currentTrackId, ...s.history.filter((h) => h !== s.currentTrackId)].slice(0, 30) : s.history,
          recentlyPlayedIds: [res.trackId, ...s.recentlyPlayedIds.filter((id) => id !== res.trackId)].slice(0, 24),
          transportNonce: s.transportNonce + 1,
          seekNonce: s.seekNonce + 1,
        });
        if (s.radioActive) maybeRefillRadio(nextIndex, false);
      },
      previous: () => {
        const s = get();
        if (s.progress > 4) {
          get().seekTo(0);
          return;
        }
        const prevId = s.history[0];
        if (prevId) {
          const track = byId.track(prevId);
          if (track) {
            const idx = s.queue.indexOf(prevId);
            set({
              currentTrackId: prevId,
              queueIndex: idx >= 0 ? idx : s.queueIndex,
              progress: 0,
              duration: track.duration,
              isPlaying: true,
              playbackError: null,
              history: s.history.slice(1),
              transportNonce: s.transportNonce + 1,
              seekNonce: s.seekNonce + 1,
            });
            return;
          }
        }
        if (s.queue.length > 1) {
          const prevIndex = (s.queueIndex - 1 + s.queue.length) % s.queue.length;
          const track = byId.track(s.queue[prevIndex]);
          if (track) {
            set({
              currentTrackId: track.id,
              queueIndex: prevIndex,
              progress: 0,
              duration: track.duration,
              isPlaying: true,
              playbackError: null,
              transportNonce: s.transportNonce + 1,
              seekNonce: s.seekNonce + 1,
            });
          }
        } else {
          get().seekTo(0);
        }
      },
      seekTo: (seconds) => {
        const s = get();
        const clamped = Math.max(0, Math.min(seconds, s.duration || 0));
        set({ progress: clamped, seekNonce: s.seekNonce + 1 });
      },
      restartCurrent: () => {
        const s = get();
        set({ progress: 0, isPlaying: true, transportNonce: s.transportNonce + 1, seekNonce: s.seekNonce + 1 });
      },
      setProgressFromEngine: (seconds, duration) => {
        const s = get();
        // Ignore stale ticks from a track that was just replaced.
        const clamped = Math.max(0, Math.min(seconds, duration ?? s.duration));
        set({ progress: clamped, duration: duration ?? s.duration });
      },
      handleEnded: () => {
        get().next(true);
      },
      markEndedAtQueueEnd: () => set({ isPlaying: false, progress: get().duration }),
      toggleShuffle: () => {
        const s = get();
        const shuffle = !s.shuffle;
        set({ shuffle });
        s.showToast(shuffle ? 'Shuffle on' : 'Shuffle off');
      },
      cycleRepeat: () => {
        const s = get();
        const order: RepeatMode[] = ['off', 'all', 'one'];
        const repeat = order[(order.indexOf(s.repeat) + 1) % order.length];
        set({ repeat });
        s.showToast(repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat queue' : 'Repeat one');
      },
      setVolume: (v) => {
        const volume = Math.max(0, Math.min(1, v));
        set((s) => ({ settings: { ...s.settings, volume, muted: volume === 0 ? s.settings.muted : false } }));
      },
      toggleMute: () => set((s) => ({ settings: { ...s.settings, muted: !s.settings.muted } })),
      setPlaybackRate: (rate) => set((s) => ({ settings: { ...s.settings, playbackSpeed: rate } })),
      setEqualizerBand: (index, value) =>
        set((s) => {
          const eq = [...s.settings.equalizer];
          eq[index] = Math.max(-1, Math.min(1, value));
          return { settings: { ...s.settings, equalizer: eq } };
        }),
      setPlaybackError: (message) => set({ playbackError: message, ...(message ? { isPlaying: false } : {}) }),

      // -------------------------------------------------------------- queue
      playNext: (trackId) => {
        const s = get();
        const q = s.queue.filter((id, i) => !(id === trackId) || i === s.queueIndex);
        let insertAt = Math.max(0, q.indexOf(s.currentTrackId));
        if (insertAt < 0) insertAt = s.queueIndex;
        q.splice(insertAt + 1, 0, trackId);
        // Ensure uniqueness while preserving current and first occurrence
        const seen = new Set<string>();
        const cleaned = q.filter((id) => {
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        set({ queue: cleaned, queueIndex: Math.max(0, cleaned.indexOf(s.currentTrackId)) });
        s.showToast('Playing next', 'success');
      },
      addToQueue: (trackId) => {
        const s = get();
        set({ queue: [...s.queue, trackId] });
        s.showToast('Added to queue', 'success');
      },
      removeFromQueue: (index) => {
        const s = get();
        if (index === s.queueIndex) return;
        const queue = s.queue.filter((_, i) => i !== index);
        set({ queue, queueIndex: Math.max(0, queue.indexOf(s.currentTrackId)) });
      },
      reorderQueue: (fromIndex, toIndex) => {
        const s = get();
        const n = s.queue.length;
        if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= n || toIndex >= n) return;
        const queue = [...s.queue];
        const [moved] = queue.splice(fromIndex, 1);
        // `toIndex` is the index the moved track should occupy in the final
        // list (after removal the list is one shorter, so insert at toIndex).
        queue.splice(toIndex, 0, moved);
        const nextIndex = queue.indexOf(s.currentTrackId);
        set({ queue, queueIndex: nextIndex });
      },
      clearQueue: () => {
        const s = get();
        set({ queue: [s.currentTrackId], queueIndex: 0 });
        s.showToast('Queue cleared');
      },
      playFromQueue: (index) => {
        const s = get();
        const id = s.queue[index];
        if (!id) return;
        if (id === s.currentTrackId) {
          if (!s.isPlaying) s.togglePlay();
          return;
        }
        const track = byId.track(id);
        if (!track) return;
        set({
          queueIndex: index,
          currentTrackId: id,
          progress: 0,
          duration: track.duration,
          isPlaying: true,
          playbackError: null,
          history: s.currentTrackId ? [s.currentTrackId, ...s.history.filter((h) => h !== s.currentTrackId)].slice(0, 30) : s.history,
          recentlyPlayedIds: [id, ...s.recentlyPlayedIds.filter((r) => r !== id)].slice(0, 24),
          transportNonce: s.transportNonce + 1,
          seekNonce: s.seekNonce + 1,
        });
        if (s.radioActive) maybeRefillRadio(index, false);
      },

      // ------------------------------------------------------------ library
      toggleLike: (trackId) => {
        const s = get();
        const liked = s.likedTrackIds.includes(trackId);
        set({ likedTrackIds: liked ? s.likedTrackIds.filter((id) => id !== trackId) : [trackId, ...s.likedTrackIds] });
        s.showToast(liked ? 'Removed from Liked Songs' : 'Added to Liked Songs', 'success');
      },
      toggleSaveAlbum: (albumId) => {
        const s = get();
        const saved = s.savedAlbumIds.includes(albumId);
        set({ savedAlbumIds: saved ? s.savedAlbumIds.filter((id) => id !== albumId) : [albumId, ...s.savedAlbumIds] });
        s.showToast(saved ? 'Removed from Your Library' : 'Saved to Your Library', 'success');
      },
      toggleFollowArtist: (artistId) => {
        const s = get();
        const following = s.followedArtistIds.includes(artistId);
        set({ followedArtistIds: following ? s.followedArtistIds.filter((id) => id !== artistId) : [artistId, ...s.followedArtistIds] });
        s.showToast(following ? 'Unfollowed artist' : 'Following artist', 'success');
      },
      toggleDownload: async (trackId) => {
        const track = byId.track(trackId);
        if (!track) return;
        if (get().downloadedTrackIds.includes(trackId)) {
          await deleteOfflineAudio(track.remote?.videoId || trackId.replace(/^ytm-/, ''));
          set({ downloadedTrackIds: get().downloadedTrackIds.filter((id) => id !== trackId) });
          get().showToast('Removed download', 'success');
          return;
        }
        if (get().downloadingTrackIds.includes(trackId)) return;
        if (!canDownloadTrack(track)) {
          get().showToast('This track cannot be downloaded.', 'warning');
          return;
        }
        set({ downloadingTrackIds: [...get().downloadingTrackIds, trackId] });
        try {
          const file = await downloadTrackAudio(track);
          saveBlobToDevice(file.blob, file.filename);
          set({
            downloadedTrackIds: [trackId, ...get().downloadedTrackIds.filter((id) => id !== trackId)],
            downloadingTrackIds: get().downloadingTrackIds.filter((id) => id !== trackId),
          });
          get().showToast(`Downloaded · ${file.quality}`, 'success');
        } catch (err) {
          const message = err instanceof Error && err.message ? err.message : 'Download failed. Please try again.';
          set({ downloadingTrackIds: get().downloadingTrackIds.filter((id) => id !== trackId) });
          get().showToast(message, 'warning');
        }
      },
      createPlaylist: (name) => {
        const trimmed = name.trim();
        if (!trimmed) return null;
        const s = get();
        const paletteKeys = Object.keys(PALETTES) as (keyof typeof PALETTES)[];
        const styles: ArtStyle[] = ['ripple', 'orbit', 'veil', 'bloom', 'fold', 'tide', 'totem', 'solar'];
        const idx = s.userPlaylists.length;
        const id = `up-${Date.now().toString(36)}`;
        const playlist: UserPlaylist = {
          id,
          name: trimmed.slice(0, 42),
          description: 'Personal playlist',
          trackIds: [],
          palette: PALETTES[paletteKeys[idx % paletteKeys.length]],
          artStyle: styles[idx % styles.length],
          createdAt: Date.now(),
        };
        set({ userPlaylists: [playlist, ...s.userPlaylists] });
        s.showToast(`Created “${playlist.name}”`, 'success');
        return id;
      },
      deletePlaylist: (playlistId) => {
        const s = get();
        set({ userPlaylists: s.userPlaylists.filter((p) => p.id !== playlistId) });
        s.showToast('Playlist deleted');
      },
      addToPlaylist: (playlistId, trackId) => {
        const s = get();
        let added = false;
        let already = false;
        const userPlaylists = s.userPlaylists.map((p) => {
          if (p.id !== playlistId) return p;
          if (p.trackIds.includes(trackId)) {
            already = true;
            return p;
          }
          added = true;
          return { ...p, trackIds: [...p.trackIds, trackId] };
        });
        set({ userPlaylists });
        if (added) s.showToast(`Added to ${userPlaylists.find((p) => p.id === playlistId)?.name}`, 'success');
        else if (already) s.showToast('Already in this playlist');
      },
      removeFromPlaylist: (playlistId, trackId) => {
        set((s) => ({
          userPlaylists: s.userPlaylists.map((p) => (p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) } : p)),
        }));
      },
      addRecentSearch: (query) => {
        const q = query.trim();
        if (!q) return;
        const s = get();
        set({ recentSearches: [q, ...s.recentSearches.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 8) });
      },
      clearRecentSearches: () => set({ recentSearches: [] }),

      // ----------------------------------------------------------- settings
      updateSetting: (key, value) =>
        set((s) => ({ settings: { ...s.settings, [key]: value } })),
      resetGlassSettings: () =>
        set((s) => ({
          settings: {
            ...s.settings,
            glassIntensity: DEFAULT_SETTINGS.glassIntensity,
            frostIntensity: DEFAULT_SETTINGS.frostIntensity,
            refractionIntensity: DEFAULT_SETTINGS.refractionIntensity,
            reflectionIntensity: DEFAULT_SETTINGS.reflectionIntensity,
            thicknessIntensity: DEFAULT_SETTINGS.thicknessIntensity,
            animationSpeed: DEFAULT_SETTINGS.animationSpeed,
            physicsSensitivity: DEFAULT_SETTINGS.physicsSensitivity,
          },
        })),
      resetAllSettings: () =>
        set((s) => ({ settings: { ...DEFAULT_SETTINGS, reducedMotion: s.settings.reducedMotion, volume: s.settings.volume, muted: s.settings.muted } })),
    }),
    {
      name: 'ar-music-v2',
      version: 3,
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Record<string, unknown>;
        if (version < 3) {
          // v2 → v3: the old glass `quality` selector became the four-mode
          // performance policy. Map legacy choices honestly.
          const settings = (p.settings && typeof p.settings === 'object' ? p.settings : {}) as Record<string, unknown>;
          const { quality, ...rest } = settings;
          const legacyMode =
            quality === 'low' || quality === 'battery'
              ? 'battery'
              : quality === 'high'
                ? 'high'
                : quality === 'balanced'
                  ? 'balanced'
                  : 'auto';
          return {
            ...p,
            settings: {
              ...rest,
              performanceMode: normalizePerformanceMode(rest.performanceMode ?? legacyMode),
              launchDuration: clampLaunchDuration(rest.launchDuration),
            },
            profiles: Array.isArray(p.profiles) ? p.profiles : [],
            activeProfileId: typeof p.activeProfileId === 'string' ? p.activeProfileId : null,
          };
        }
        return p;
      },
      partialize: (state) => ({
        settings: state.settings,
        likedTrackIds: state.likedTrackIds,
        savedAlbumIds: state.savedAlbumIds,
        followedArtistIds: state.followedArtistIds,
        downloadedTrackIds: state.downloadedTrackIds,
        userPlaylists: state.userPlaylists,
        recentlyPlayedIds: state.recentlyPlayedIds,
        recentSearches: state.recentSearches,
        profiles: state.profiles,
        activeProfileId: state.activeProfileId,
        queue: state.queue,
        queueIndex: state.queueIndex,
        currentTrackId: state.currentTrackId,
        shuffle: state.shuffle,
        repeat: state.repeat,
        radioActive: state.radioActive,
        radioMood: state.radioMood,
        volume: state.settings.volume,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        const rawSettings = (p.settings ?? {}) as Partial<SettingsState> & { quality?: unknown };
        const settings: SettingsState = {
          ...current.settings,
          ...rawSettings,
          performanceMode: normalizePerformanceMode(rawSettings.performanceMode ?? rawSettings.quality),
          launchDuration: clampLaunchDuration(rawSettings.launchDuration ?? current.settings.launchDuration),
        };
        const currentTrack = byId.track(p.currentTrackId ?? '') ?? undefined;
        const rawQueue = Array.isArray(p.queue) ? p.queue.filter((id) => !!byId.track(id)) : [];
        const queue = currentTrack ? (rawQueue.length ? rawQueue : [currentTrack.id]) : rawQueue;
        const queueIndex = currentTrack ? Math.max(0, queue.indexOf(currentTrack.id)) : 0;
        const profiles = Array.isArray(p.profiles) ? p.profiles : [];
        return {
          ...current,
          ...p,
          settings,
          profiles,
          activeProfileId: profiles.some((pr) => pr.id === p.activeProfileId) ? p.activeProfileId ?? null : (profiles[0]?.id ?? null),
          queue,
          queueIndex,
          currentTrackId: currentTrack?.id ?? '',
          duration: currentTrack?.duration ?? 0,
          progress: 0,
          isPlaying: false,
          radioActive: Boolean(p.radioActive),
          radioMood: isMoodId(p.radioMood) ? p.radioMood : 'normal',
          radioLoading: false,
          radioError: null,
          pendingAutoAdvance: false,
          downloadingTrackIds: [],
          playerOpen: false,
          queueOpen: false,
          lyricsOpen: false,
          settingsOpen: false,
          aboutOpen: false,
          guideOpen: false,
          profileEditorOpen: false,
          profileEditorId: null,
          playlistModalOpen: false,
          contextMenu: null,
          toast: null,
          history: [],
          nav: 'home',
          userPlaylists: Array.isArray(p.userPlaylists) ? p.userPlaylists : current.userPlaylists,
        };
      },
    },
  ),
);

// ---------------------------------------------------------------------------
// Mood radio queue helpers
//
// Home / Search playback starts a radio: the seed song plays immediately and
// a random, artist-diverse batch of same-mood songs is appended when it
// arrives. Whenever playback gets within three songs of the end, another
// batch in the *currently playing* song's mood is requested.
// ---------------------------------------------------------------------------

async function fetchRadioBatch(mood: MoodId, excludeIds: string[], limit: number, seq: number): Promise<string[]> {
  const params = new URLSearchParams({ mood, limit: String(limit) });
  if (excludeIds.length) {
    params.set(
      'exclude',
      excludeIds
        .slice(-90)
        .map((id) => id.replace(/^ytm-/, ''))
        .join(','),
    );
  }
  radioController?.abort();
  const controller = new AbortController();
  radioController = controller;
  let res: Response;
  try {
    res = await fetch(`/api/radio?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      credentials: 'same-origin',
    });
  } catch {
    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    throw new Error('Could not reach the radio service. Check your connection and try again.');
  }
  let body: RawRadioResponse | null = null;
  try {
    body = (await res.json()) as RawRadioResponse;
  } catch {
    body = null;
  }
  if (!res.ok) throw new Error(body?.error?.message || 'Radio is unavailable right now. Try again shortly.');
  if (seq !== radioSeq) return [];
  const ids: string[] = [];
  for (const raw of body?.tracks ?? []) {
    if (!raw?.videoId || !raw?.title) continue;
    const track = registerRemoteTrack({
      providerId: 'aether',
      videoId: raw.videoId,
      title: raw.title,
      artists: Array.isArray(raw.artists) && raw.artists.length ? raw.artists : ['Unknown artist'],
      artistLine: raw.artistLine,
      albumTitle: raw.albumTitle || 'Single',
      durationSec: Number(raw.durationSec) || 0,
      artworkUrl: raw.artworkUrl,
      plays: raw.plays,
      explicit: Boolean(raw.explicit),
      // Every song in the batch carries the requested mood, so radio stays in
      // that mood no matter which track is playing when more songs arrive.
      mood,
    });
    ids.push(track.id);
  }
  return ids;
}

async function fetchAndAppendRadio(mood: MoodId, limit: number, seq: number): Promise<void> {
  const store = useAppStore;
  const start = store.getState();
  const exclude = [...new Set([...start.queue, ...start.recentlyPlayedIds.slice(0, 12)])];
  store.setState({ radioLoading: true, radioError: null });
  try {
    const ids = await fetchRadioBatch(mood, exclude, limit, seq);
    if (seq !== radioSeq) return;
    const cur = store.getState();
    if (!cur.radioActive) {
      store.setState({ radioLoading: false });
      return;
    }
    const existing = new Set(cur.queue);
    const add = ids.filter((id) => !existing.has(id) && byId.track(id));
    if (!add.length) {
      const wasPending = cur.pendingAutoAdvance;
      store.setState({ radioLoading: false, pendingAutoAdvance: false, ...(wasPending ? { isPlaying: false } : {}) });
      cur.showToast('No more songs found for this mood.', 'warning');
      return;
    }
    const queue = [...cur.queue, ...add];
    const patch: Partial<AppState> = {
      queue,
      radioLoading: false,
      radioError: null,
      pendingAutoAdvance: false,
    };
    if (cur.pendingAutoAdvance) {
      // The last song already finished — start the next one right away.
      const nextIndex = Math.min(cur.queueIndex + 1, queue.length - 1);
      if (nextIndex > cur.queueIndex) {
        const nextTrack = byId.track(queue[nextIndex]);
        if (nextTrack) {
          patch.queueIndex = nextIndex;
          patch.currentTrackId = nextTrack.id;
          patch.progress = 0;
          patch.duration = nextTrack.duration;
          patch.isPlaying = true;
          patch.playbackError = null;
          patch.history = cur.currentTrackId
            ? [cur.currentTrackId, ...cur.history.filter((h) => h !== cur.currentTrackId)].slice(0, 30)
            : cur.history;
          patch.recentlyPlayedIds = [nextTrack.id, ...cur.recentlyPlayedIds.filter((id) => id !== nextTrack.id)].slice(0, 24);
          patch.transportNonce = cur.transportNonce + 1;
          patch.seekNonce = cur.seekNonce + 1;
        }
      }
    }
    store.setState(patch);
  } catch (err) {
    if (seq !== radioSeq) return;
    if (err instanceof DOMException && err.name === 'AbortError') return;
    const cur = store.getState();
    const message = err instanceof Error && err.message ? err.message : 'Radio is unavailable right now.';
    const wasPending = cur.pendingAutoAdvance;
    store.setState({
      radioLoading: false,
      radioError: message,
      ...(wasPending ? { isPlaying: false, pendingAutoAdvance: false } : {}),
    });
    cur.showToast(message, 'warning');
  }
}

/** Request another same-mood batch when playback is three songs from the end. */
function maybeRefillRadio(index: number, force = false): void {
  const s = useAppStore.getState();
  if (!s.radioActive || s.radioLoading) return;
  const remaining = s.queue.length - 1 - index;
  if (!force && remaining > 3) return;
  const mood = resolveTrackMood(byId.track(s.currentTrackId)) ?? s.radioMood;
  void fetchAndAppendRadio(mood, 16, radioSeq);
}

// Convenience selectors
export const selectCurrentTrack = (s: AppState): Track => byId.track(s.currentTrackId) ?? EMPTY_TRACK;
export const selectIsLiked = (trackId: string) => (s: AppState) => s.likedTrackIds.includes(trackId);
export const catalogPlaylistById = (id: string) => catalogPlaylists.find((p) => p.id === id);

/** Active local profile (falls back to the first saved profile). */
export const selectActiveProfile = (s: AppState): UserProfile | undefined => resolveActiveProfile(s.profiles, s.activeProfileId);
