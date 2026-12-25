/**
 * Streaming provider contracts.
 *
 * AR MUSIC never talks to a music service directly from the browser. A small
 * backend (see docs/PROVIDER_INTEGRATION.md) holds the paid API credentials and
 * exposes session-scoped endpoints. The frontend only knows the provider
 * contract below, so swapping providers never touches UI or audio code.
 */

export class StreamingError extends Error {
  code: 'not_configured' | 'auth_required' | 'auth_failed' | 'forbidden' | 'not_found' | 'rate_limited' | 'unavailable' | 'network' | 'playback_failed' | 'unsupported' | 'aborted';
  status?: number;
  retryAfterMs?: number;
  cause?: unknown;

  constructor(code: StreamingError['code'], message: string, opts: { status?: number; retryAfterMs?: number; cause?: unknown } = {}) {
    super(message);
    this.name = 'StreamingError';
    this.code = code;
    this.status = opts.status;
    this.retryAfterMs = opts.retryAfterMs;
    this.cause = opts.cause;
  }
}

export interface ProviderCapabilities {
  search: boolean;
  streaming: boolean;
  lossless: boolean;
  spatial: boolean;
  gapless: boolean;
  downloads: boolean;
}

/** Normalized, provider-independent streaming track. */
export interface StreamTrack {
  id: string;
  providerId: string;
  title: string;
  artists: { id: string; name: string }[];
  album: { id: string; title: string; artworkUrl?: string; releaseDate?: string };
  durationSec: number;
  trackNumber?: number;
  isrc?: string;
  quality: 'standard' | 'high' | 'lossless' | 'hi-res' | 'spatial';
  explicit?: boolean;
  streamRef?: string;
  /** True only for the clearly-labelled local demo synthesizer. */
  isDemo?: boolean;
}

export interface StreamAlbum {
  id: string;
  providerId: string;
  title: string;
  artists: { id: string; name: string }[];
  artworkUrl?: string;
  releaseDate?: string;
  trackCount: number;
  quality: StreamTrack['quality'];
}

export interface StreamArtist {
  id: string;
  providerId: string;
  name: string;
  artworkUrl?: string;
  genres: string[];
}

export interface StreamPlaylist {
  id: string;
  providerId: string;
  name: string;
  description?: string;
  artworkUrl?: string;
  trackCount: number;
  owner: string;
}

export interface SearchResults {
  tracks: StreamTrack[];
  albums: StreamAlbum[];
  artists: StreamArtist[];
  playlists: StreamPlaylist[];
  nextCursor?: string;
}

export interface PageParams {
  cursor?: string;
  limit?: number;
}

export type StreamSource =
  | { kind: 'url'; url: string; mimeType?: string; expiresAt?: number; headers?: Record<string, string> }
  | { kind: 'synthetic'; reason: 'demo-provider' };

export interface AuthSession {
  accessToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  scopes?: string[];
}

/**
 * Injected by the host application. Production implementations should call the
 * backend session endpoint; tokens must never be derived from embedded secrets.
 */
export interface AuthProvider {
  getSession(): Promise<AuthSession | null>;
  refresh?(): Promise<AuthSession | null>;
  onUnauthorized?(): Promise<void> | void;
}

/**
 * Endpoint templates are supplied by configuration (never hard-coded). Each
 * value is a URL or path template relative to `proxyBaseUrl`, e.g.
 * `"/v1/search?q={query}&limit={limit}"`. Placeholders are URI-encoded.
 */
export interface ProviderEndpoints {
  search?: string;
  track?: string;
  album?: string;
  artist?: string;
  playlist?: string;
  stream?: string;
}

export interface StreamingProviderConfig {
  id: string;
  displayName: string;
  /** Base URL of YOUR backend proxy. Empty for providers that require none. */
  proxyBaseUrl?: string;
  endpoints?: ProviderEndpoints;
  auth?: AuthProvider;
  capabilities?: Partial<ProviderCapabilities>;
  timeoutMs?: number;
  maxRetries?: number;
}

/**
 * Every music source implements this interface. `DemoPreviewProvider` is the
 * only built-in adapter; paid services are registered at runtime with their
 * own config.
 */
export interface StreamingProvider {
  readonly id: string;
  readonly displayName: string;
  readonly isMock: boolean;
  readonly capabilities: ProviderCapabilities;
  isConfigured(): boolean;

  search(query: string, params?: PageParams): Promise<SearchResults>;
  getTrack(id: string): Promise<StreamTrack>;
  getAlbum(id: string): Promise<StreamAlbum & { tracks: StreamTrack[] }>;
  getArtist(id: string): Promise<StreamArtist & { topTracks: StreamTrack[] }>;
  getPlaylist(id: string): Promise<StreamPlaylist & { tracks: StreamTrack[] }>;

  /** Resolve a short-lived, playable stream source for a normalized track. */
  getStreamSource(track: StreamTrack, opts?: { quality?: 'auto' | 'high' | 'lossless' }): Promise<StreamSource>;

  /** Optional sign-out / token cleanup hook. */
  dispose?(): Promise<void> | void;
}
