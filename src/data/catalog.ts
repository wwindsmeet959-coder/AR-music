import type { Album, Artist, ArtStyle, Genre, LyricLine, Palette, Playlist, RemoteTrackSeedInput, Track } from './types';
import { detectMoodId, isMoodId, MOOD_DEFS, type MoodId } from './moods';

/** The app starts with an empty catalogue. Real tracks are added by the connected provider. */
export const CATALOG_META = {
  source: 'provider' as const,
  label: 'Your music',
  notice: 'Search for music or add tracks from a connected provider.',
};

const P = {
  coral: { ink: '#231512', base: '#F7D9C4', deep: '#EE9B78', accent: '#E8623C', glow: '#FFD8A8', paper: '#FFF8EF' },
  cobalt: { ink: '#0B1730', base: '#BBD7F2', deep: '#5E93D8', accent: '#1F5BC4', glow: '#FFE9B8', paper: '#F4F9FF' },
  olive: { ink: '#1E2416', base: '#DDE3C4', deep: '#A5B27A', accent: '#5E6B3A', glow: '#F4C98B', paper: '#FBF9EF' },
  teal: { ink: '#07201F', base: '#B8E2DC', deep: '#47A9A2', accent: '#0E7B7A', glow: '#F8D8A0', paper: '#F1FBF9' },
  rose: { ink: '#2B171C', base: '#F3D4D2', deep: '#D99391', accent: '#A63E4A', glow: '#F8E2BE', paper: '#FFF8F6' },
  amber: { ink: '#281A0C', base: '#F6D9A8', deep: '#E0A14A', accent: '#B4621A', glow: '#FFF0C9', paper: '#FFF9EC' },
  saffron: { ink: '#2A1B06', base: '#FFE08A', deep: '#FFB33E', accent: '#E65A1F', glow: '#FFF4C7', paper: '#FFFBEF' },
  slate: { ink: '#141C26', base: '#CBD6E2', deep: '#7F95AE', accent: '#3B5372', glow: '#F4E1B7', paper: '#F6F9FC' },
  forest: { ink: '#102019', base: '#C9DCCB', deep: '#6D9C80', accent: '#245B43', glow: '#F1D9A7', paper: '#F7FBF7' },
  mono: { ink: '#141414', base: '#E9E7E1', deep: '#B8B4AB', accent: '#F2442E', glow: '#F4F0E6', paper: '#FCFBF7' },
  plum: { ink: '#21161F', base: '#E4D0DF', deep: '#B58BB2', accent: '#76436F', glow: '#F6DDBF', paper: '#FCF7FB' },
  mint: { ink: '#0D2521', base: '#D5EFE3', deep: '#8FD0B6', accent: '#2C8C72', glow: '#FBE8B5', paper: '#F7FDFA' },
} satisfies Record<string, Palette>;

export const PALETTES = P;

export const artists: Artist[] = [];

function lyrics(lines: string[], gap = 11): LyricLine[] {
  return lines.map((text, i) => ({ time: i * gap, text }));
}

export const albums: Album[] = [];

const L = {
  softArch: lyrics([
    'We built a house of open doors',
    'No walls, just light across the floors',
    'Every shadow learned to breathe',
    'And left a little room for me',
    'Hold the light, hold it steady',
    'Soft architecture, slow and ready',
    'If the morning bends, let it bend',
    'We will find the shape again',
  ]),
  holdLight: lyrics([
    'Hold the light a moment longer',
    'Let the quiet grow a little stronger',
    'Nothing here needs holding tight',
    'It settles like a breath at night',
    'Hold the light, hold it easy',
    'Let it move through you completely',
  ]),
  rooms: lyrics([
    'Rooms in motion, walls of blue',
    'Every window looks like you',
    'Static humming in the hall',
    'A door that never closes all the way',
    'We are moving, we are still',
    'Curtains lifting on the windowsill',
    'Blue hour radio, play me home',
  ]),
  tidal: lyrics([
    'Low tide, leave the signal on',
    'Salt and silver until dawn',
    'Water keeps the shape of sound',
    'Every wave a softer ground',
    'Drift, drift, drift',
    'Let the memory come back in',
    'Tidal memory, hold the shore',
    'Then let go and give it more',
  ]),
  rain: lyrics([
    'Rain on the window, counting time',
    'Every drop a quiet chime',
    'Play it soft, play it slow',
    'There is nowhere else to go',
    'After the storm, the room is bright',
    'A single note of morning light',
  ]),
  brass: lyrics([
    'Slow gold pouring through the blind',
    'Left the daylight far behind',
    'Brass and air, a patient pair',
    'You can feel it in the air',
    'Take your time, the night is wide',
    'I will meet you on the other side',
    'Slow gold, don’t rush the fall',
    'We can have it all',
  ]),
  solar: lyrics([
    'Open window, easy morning',
    'Coffee warm and day still yawning',
    'Step outside and feel the sound',
    'Solar everyday, spinning round',
    'Let the rhythm set you down',
    'Sun on the ceiling, sun on the ground',
    'Everything is bright from here',
    'Turn it up, the coast is clear',
  ]),
  quiet: lyrics([
    'Leaving quiet, platform two',
    'One small bag of afternoon',
    'Tape hiss, a distant train',
    'Soft rain drawing on the pane',
    'Nothing lost, it’s only moved',
    'Quiet departures, gently proved',
  ]),
  red: lyrics([
    'Red shift, moving out of frame',
    'Pulse is all that stays the same',
    'Minimal and razor-clean',
    'Light between the in-between',
    'Hold the line, release the room',
    'Velvet static, late-night bloom',
  ]),
};

export const tracks: Track[] = [];


export const EMPTY_TRACK: Track = {
  id: '', title: 'Nothing playing', artistId: '', albumId: '', trackNumber: 0, duration: 0,
  palette: P.slate, artStyle: 'fold', bpm: 0, mood: [], quality: 'Lossless', year: 0,
  releaseDate: '', lyrics: [], synth: { root: 48, mode: 'major', energy: 0 }, isDemo: false,
};

export const playlists: Playlist[] = [];

export const genres: Genre[] = [];

// ---------------------------------------------------------------------------
// Remote catalogue (AETHER / YouTube Music)
//
// Real songs found through the streaming provider are normalized into the same
// domain objects as the empty catalogue and kept in runtime registries so every
// page, the queue, playlists and the persistent library can reference them by
// id. A compact seed list is cached in localStorage and rehydrated at startup.
// ---------------------------------------------------------------------------

const REMOTE_STORAGE_KEY = 'ar-music-remote-v1';
const LIBRARY_STORAGE_KEY = 'ar-music-v2';
const REMOTE_SEED_LIMIT = 600;

/** Video ids referenced by the persisted library/queue — these are never evicted. */
function pinnedVideoIds(): Set<string> {
  const ids = new Set<string>();
  try {
    const raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (!raw) return ids;
    const parsed = JSON.parse(raw) as { state?: Record<string, unknown> } | Record<string, unknown>;
    const state = (parsed && typeof parsed === 'object' && 'state' in parsed ? parsed.state : parsed) as Record<string, unknown> | undefined;
    if (!state) return ids;
    const add = (value: unknown) => {
      if (typeof value === 'string' && value.startsWith('ytm-')) ids.add(value.slice(4));
    };
    for (const key of ['likedTrackIds', 'downloadedTrackIds', 'recentlyPlayedIds', 'queue']) {
      const list = state[key];
      if (Array.isArray(list)) list.forEach(add);
    }
    add(state.currentTrackId);
    if (Array.isArray(state.userPlaylists)) {
      for (const playlist of state.userPlaylists) {
        const list = (playlist as { trackIds?: unknown } | null)?.trackIds;
        if (Array.isArray(list)) list.forEach(add);
      }
    }
  } catch {
    /* ignore unreadable storage */
  }
  return ids;
}

const remoteTracks = new Map<string, Track>();
const remoteAlbums = new Map<string, Album>();
const remoteArtists = new Map<string, Artist>();
const remoteSeeds = new Map<string, RemoteTrackSeedInput>();
let hydratingRemote = true;
let remoteSaveTimer: ReturnType<typeof setTimeout> | null = null;

const ART_STYLES: ArtStyle[] = ['orbit', 'ripple', 'horizon', 'bloom', 'veil', 'tide', 'fold', 'paper', 'solar', 'monolith', 'totem', 'echo'];

function hash36(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

type NormalizedSeed = RemoteTrackSeedInput & { artistLine: string; albumTitle: string; artists: string[]; mood: MoodId };

function seedFor(input: RemoteTrackSeedInput): NormalizedSeed {
  const artists = input.artists?.length ? input.artists : ['Unknown artist'];
  const artistLine = input.artistLine || artists.join(', ');
  const albumTitle = input.albumTitle || 'Single';
  const text = `${input.title} ${albumTitle} ${artistLine} ${artists.join(' ')}`;
  const mood: MoodId = isMoodId(input.mood) ? input.mood : detectMoodId(text);
  return {
    providerId: input.providerId || 'aether',
    videoId: input.videoId,
    title: input.title,
    artists,
    artistLine,
    albumTitle,
    durationSec: Math.max(0, Math.round(Number(input.durationSec) || 0)),
    artworkUrl: input.artworkUrl,
    plays: input.plays,
    explicit: Boolean(input.explicit),
    mood,
  };
}

function persistRemoteSeeds() {
  if (typeof window === 'undefined' || hydratingRemote) return;
  if (remoteSaveTimer) clearTimeout(remoteSaveTimer);
  remoteSaveTimer = setTimeout(() => {
    remoteSaveTimer = null;
    try {
      const all = Array.from(remoteSeeds.values());
      const pinned = pinnedVideoIds();
      const capacity = Math.max(REMOTE_SEED_LIMIT, Math.min(1500, pinned.size + 320));
      const keep = new Set<string>(pinned);
      for (let i = all.length - 1; i >= 0 && keep.size < capacity; i--) keep.add(all[i].videoId);
      const list = all.filter((seed) => keep.has(seed.videoId));
      window.localStorage.setItem(REMOTE_STORAGE_KEY, JSON.stringify(list));
    } catch {
      /* storage may be unavailable (private mode/quota) — runtime registry still works */
    }
  }, 180);
}

function buildRemoteTrack(seed: NormalizedSeed): Track {
  const paletteKeys = Object.keys(PALETTES) as (keyof typeof PALETTES)[];
  const palette = PALETTES[paletteKeys[parseInt(hash36(seed.videoId), 36) % paletteKeys.length]];
  const artStyle = ART_STYLES[parseInt(hash36(`${seed.videoId}:art`), 36) % ART_STYLES.length];
  const primaryArtist = seed.artists[0] || 'Unknown artist';
  const artistId = `ytm-artist-${hash36(primaryArtist.toLowerCase())}`;
  const albumId = `ytm-album-${hash36(`${seed.albumTitle.toLowerCase()}|${seed.artistLine.toLowerCase()}`)}`;
  const providerId = seed.providerId || 'aether';
  const now = new Date();
  const track: Track = {
    id: `ytm-${seed.videoId}`,
    title: seed.title,
    artistId,
    albumId,
    trackNumber: 1,
    duration: seed.durationSec,
    palette,
    artStyle,
    bpm: 0,
    mood: [MOOD_DEFS[seed.mood].label],
    quality: 'Lossless',
    year: now.getFullYear(),
    releaseDate: `${now.getFullYear()}-01-01`,
    lyrics: [],
    synth: { root: 50, mode: 'major', energy: 0.5 },
    isDemo: false,
    remote: {
      providerId,
      providerLabel: 'AR Stream',
      videoId: seed.videoId,
      artistNames: [...seed.artists],
      artistLine: seed.artistLine,
      albumTitle: seed.albumTitle,
      artworkUrl: seed.artworkUrl,
      plays: seed.plays,
      explicit: seed.explicit,
      mood: seed.mood,
    },
  };

  const existingArtist = remoteArtists.get(artistId);
  if (!existingArtist) {
    remoteArtists.set(artistId, {
      id: artistId,
      name: primaryArtist,
      tagline: 'Artist in the live streaming catalogue.',
      monthlyListeners: 0,
      palette,
      genres: ['Streaming'],
      remote: { providerId, artworkUrl: seed.artworkUrl },
    });
  }
  const existingAlbum = remoteAlbums.get(albumId);
  if (existingAlbum) {
    if (!existingAlbum.trackIds.includes(track.id)) existingAlbum.trackIds.push(track.id);
    if (!existingAlbum.remote?.artworkUrl && seed.artworkUrl) existingAlbum.remote = { providerId, artistLine: seed.artistLine, artworkUrl: seed.artworkUrl };
  } else {
    remoteAlbums.set(albumId, {
      id: albumId,
      title: seed.albumTitle,
      artistId,
      year: now.getFullYear(),
      kind: 'Album',
      artStyle,
      palette,
      trackIds: [track.id],
      quality: 'Lossless',
      remote: { providerId, artistLine: seed.artistLine, artworkUrl: seed.artworkUrl },
    });
  }
  return track;
}

/** Register (or refresh) a real song from the streaming provider in the catalogue. */
export function registerRemoteTrack(input: RemoteTrackSeedInput): Track {
  const seed = seedFor(input);
  if (!seed.videoId || !seed.title) throw new Error('Remote track requires a videoId and title.');
  const previous = remoteSeeds.get(seed.videoId);
  // Keep a mood learned earlier (e.g. from a mood radio) when the song is
  // re-registered without an explicit hint (e.g. a plain text search).
  if (!isMoodId(input.mood) && previous && isMoodId(previous.mood) && previous.mood !== 'normal') {
    seed.mood = previous.mood as MoodId;
  }
  remoteSeeds.delete(seed.videoId);
  remoteSeeds.set(seed.videoId, seed);
  const track = buildRemoteTrack(seed);
  remoteTracks.set(track.id, track);
  persistRemoteSeeds();
  return track;
}

export function registerRemoteTracks(inputs: RemoteTrackSeedInput[]): Track[] {
  return inputs.map((input) => registerRemoteTrack(input));
}

function hydrateRemoteTracks() {
  if (typeof window === 'undefined') {
    hydratingRemote = false;
    return;
  }
  try {
    const raw = window.localStorage.getItem(REMOTE_STORAGE_KEY);
    if (raw) {
      const list = JSON.parse(raw) as RemoteTrackSeedInput[];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (!item || typeof item.videoId !== 'string' || typeof item.title !== 'string') continue;
          const seed = seedFor(item);
          if (!seed.videoId || !seed.title) continue;
          remoteSeeds.set(seed.videoId, seed);
          const track = buildRemoteTrack(seed);
          remoteTracks.set(track.id, track);
        }
      }
    }
  } catch {
    /* ignore corrupt cache */
  } finally {
    hydratingRemote = false;
  }
}

hydrateRemoteTracks();

export const byId = {
  track: (id: string): Track | undefined => tracks.find((t) => t.id === id) ?? remoteTracks.get(id),
  album: (id: string): Album | undefined => albums.find((a) => a.id === id) ?? remoteAlbums.get(id),
  artist: (id: string): Artist | undefined => artists.find((a) => a.id === id) ?? remoteArtists.get(id),
  playlist: (id: string): Playlist | undefined => playlists.find((p) => p.id === id),
};

export function trackArtist(track: Track): Artist {
  return byId.artist(track.artistId)!;
}
export function trackAlbum(track: Track): Album {
  return byId.album(track.albumId)!;
}
export function artistTracks(artistId: string): Track[] {
  const local = tracks.filter((t) => t.artistId === artistId);
  if (local.length) return local;
  const out: Track[] = [];
  for (const t of remoteTracks.values()) if (t.artistId === artistId) out.push(t);
  return out;
}
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
export function formatListeners(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

export const homeData = { greetingName: '', heroTrackId: '', featuredPlaylistIds: [], trendingTrackIds: [], newReleaseAlbumIds: [], recommendedAlbumIds: [], popularArtistIds: [], continueTrackIds: [], trendingSearches: [] };
