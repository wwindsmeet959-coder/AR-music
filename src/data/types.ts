export type ArtStyle =
  | 'orbit'
  | 'ripple'
  | 'paper'
  | 'horizon'
  | 'bloom'
  | 'totem'
  | 'veil'
  | 'tide'
  | 'solar'
  | 'monolith'
  | 'echo'
  | 'fold';

export interface Palette {
  /** Deep ink used for type on the cover */
  ink: string;
  /** Primary field colour */
  base: string;
  /** Secondary field colour */
  deep: string;
  /** Main accent, also tints the ambient light */
  accent: string;
  /** Secondary accent */
  glow: string;
  /** Paper / light tone */
  paper: string;
}

export interface LyricLine {
  time: number;
  text: string;
}

export interface LyricWord {
  time: number;
  end?: number;
  text: string;
}

export interface RemoteTrackMeta {
  providerId: string;
  providerLabel?: string;
  videoId: string;
  artistNames: string[];
  artistLine: string;
  albumTitle: string;
  artworkUrl?: string;
  plays?: string;
  explicit?: boolean;
  /** Canonical mood id (see src/data/moods.ts) — drives mood-matched radio. */
  mood?: string;
}

export interface RemoteAlbumMeta {
  providerId: string;
  artistLine: string;
  artworkUrl?: string;
}

export interface RemoteArtistMeta {
  providerId: string;
  artworkUrl?: string;
}

/** Compact, serialisable metadata for a real song resolved through a provider. */
export interface RemoteTrackSeedInput {
  providerId: string;
  videoId: string;
  title: string;
  artists: string[];
  artistLine?: string;
  albumTitle: string;
  durationSec: number;
  artworkUrl?: string;
  plays?: string;
  explicit?: boolean;
  /** Canonical mood id (see src/data/moods.ts) — drives mood-matched radio. */
  mood?: string;
}

export interface Artist {
  id: string;
  name: string;
  tagline: string;
  monthlyListeners: number;
  palette: Palette;
  genres: string[];
  remote?: RemoteArtistMeta;
}

export interface Album {
  id: string;
  title: string;
  artistId: string;
  year: number;
  kind: 'Album' | 'EP' | 'Single';
  artStyle: ArtStyle;
  palette: Palette;
  trackIds: string[];
  editorial?: string;
  quality: 'Lossless' | 'Hi-Res Lossless' | 'Spatial';
  remote?: RemoteAlbumMeta;
}

export interface Track {
  id: string;
  title: string;
  artistId: string;
  albumId: string;
  trackNumber: number;
  duration: number;
  palette: Palette;
  artStyle: ArtStyle;
  bpm: number;
  mood: string[];
  quality: 'Lossless' | 'Hi-Res Lossless' | 'Spatial';
  year: number;
  releaseDate: string;
  lyrics: LyricLine[];
  /** Sound signature used only by the local demo synthesizer. */
  synth: { root: number; mode: 'major' | 'minor' | 'lydian' | 'dorian'; energy: number };
  isDemo: boolean;
  /** Present for real songs resolved through a streaming provider (AETHER / YouTube Music). */
  remote?: RemoteTrackMeta;
}

export interface Playlist {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  curator: string;
  palette: Palette;
  artStyle: ArtStyle;
  trackIds: string[];
  featured?: boolean;
}

export interface Genre {
  id: string;
  label: string;
  palette: Palette;
  artStyle: ArtStyle;
}

export type NavKey = 'home' | 'search' | 'library' | 'profile';
