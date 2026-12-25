import { byId, artists as catalogArtists, albums as catalogAlbums, playlists as catalogPlaylists, tracks as catalogTracks } from '../data/catalog';
import type { Album, Artist, Playlist, Track } from '../data/types';
import { aetherProvider, probeAether } from './aetherProvider';
import {
  StreamingError,
  type AuthSession,
  type PageParams,
  type SearchResults,
  type StreamAlbum,
  type StreamArtist,
  type StreamPlaylist,
  type StreamSource,
  type StreamTrack,
  type StreamingProvider,
  type StreamingProviderConfig,
  type ProviderCapabilities,
} from './types';

const DEFAULT_TIMEOUT = 12_000;
const DEFAULT_RETRIES = 2;

// ---------------------------------------------------------------------------
// API request manager
// ---------------------------------------------------------------------------

interface RequestOptions {
  method?: 'GET' | 'POST';
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  signal?: AbortSignal;
  /** Override retry count, e.g. 0 for mutations or stream URL resolution. */
  retries?: number;
  timeoutMs?: number;
}

/**
 * Small, dependency-free HTTP client used by paid provider adapters. Handles:
 *  - bearer auth through an injected AuthProvider (with refresh on 401)
 *  - timeouts and caller cancellation
 *  - exponential backoff with jitter on 429 / 5xx / network errors
 *  - typed StreamingError mapping
 *  - endpoint-template expansion with strict URI encoding
 */
export class ApiClient {
  private session: AuthSession | null = null;
  private refreshInFlight: Promise<AuthSession | null> | null = null;

  constructor(private readonly config: StreamingProviderConfig) {}

  isConfigured() {
    return Boolean(this.config.proxyBaseUrl);
  }

  buildUrl(template: string, params: Record<string, string | number | undefined> = {}, query: RequestOptions['query'] = {}): string {
    const base = (this.config.proxyBaseUrl ?? '').replace(/\/+$/, '');
    const expanded = template.replace(/\{(\w+)\}/g, (_, key: string) => {
      const value = params[key];
      if (value === undefined) throw new StreamingError('unsupported', `Missing endpoint parameter "${key}".`);
      return encodeURIComponent(String(value));
    });
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined) qs.set(k, String(v));
    }
    const queryString = qs.toString();
    const suffix = queryString ? `?${queryString}` : '';

    const isAbsoluteBase = /^https?:\/\//i.test(base);
    if (isAbsoluteBase) {
      const baseUrl = new URL(base + '/');
      const resolved = new URL(expanded.replace(/^\/+/, ''), baseUrl);
      if (resolved.origin !== baseUrl.origin) {
        throw new StreamingError('unsupported', 'Endpoint template resolved outside the configured proxy origin.');
      }
      for (const [k, v] of Object.entries(query)) if (v !== undefined) resolved.searchParams.set(k, String(v));
      return resolved.toString();
    }

    // Relative proxy (same-origin backend) or provider-supplied path templates.
    let path = expanded;
    if (base) path = `${base}/${expanded.replace(/^\/+/, '')}`;
    else if (!path.startsWith('/') && !/^https?:\/\//i.test(path)) path = `/${path}`;
    return `${path}${suffix}`;
  }

  private async ensureSession(): Promise<AuthSession | null> {
    const auth = this.config.auth;
    if (!auth) return null;
    const now = Date.now();
    if (this.session && this.session.expiresAt - 30_000 > now) return this.session;
    if (!this.refreshInFlight) {
      this.refreshInFlight = (async () => {
        try {
          const fresh = (await auth.refresh?.()) ?? (await auth.getSession()) ?? null;
          if (!fresh) throw new StreamingError('auth_required', 'Sign in to continue listening.');
          this.session = fresh;
          return fresh;
        } catch (err) {
          if (err instanceof StreamingError) throw err;
          throw new StreamingError('auth_failed', 'We could not refresh your listening session.', { cause: err });
        } finally {
          this.refreshInFlight = null;
        }
      })();
    }
    return this.refreshInFlight;
  }

  async request<T>(template: string, pathParams: Record<string, string | number | undefined> = {}, options: RequestOptions = {}): Promise<T> {
    if (!this.isConfigured()) {
      throw new StreamingError('not_configured', 'No paid streaming provider is configured. Running in demo mode.');
    }
    const url = this.buildUrl(template, pathParams, options.query);
    const maxRetries = options.retries ?? this.config.maxRetries ?? DEFAULT_RETRIES;
    const timeoutMs = options.timeoutMs ?? this.config.timeoutMs ?? DEFAULT_TIMEOUT;
    let attempt = 0;
    let refreshed = false;

    while (true) {
      attempt++;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
      const onAbort = () => controller.abort(options.signal?.reason);
      if (options.signal) {
        if (options.signal.aborted) controller.abort(options.signal.reason);
        else options.signal.addEventListener('abort', onAbort, { once: true });
      }
      try {
        const session = await this.ensureSession();
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (session) headers.Authorization = `Bearer ${session.accessToken}`;
        if (options.body !== undefined) headers['Content-Type'] = 'application/json';
        const res = await fetch(url, {
          method: options.method ?? 'GET',
          headers,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: controller.signal,
          credentials: this.config.proxyBaseUrl?.startsWith('/') ? 'include' : 'omit',
        });

        if (res.status === 401 && !refreshed && this.config.auth) {
          refreshed = true;
          this.session = null;
          await this.config.auth.onUnauthorized?.();
          await this.ensureSession();
          continue;
        }
        if (!res.ok) {
          const retryAfter = Number(res.headers.get('Retry-After'));
          const mapped = mapHttpError(res.status, retryAfter ? retryAfter * 1000 : undefined);
          if (shouldRetry(res.status) && attempt <= maxRetries) {
            await backoff(attempt, mapped.retryAfterMs, options.signal);
            continue;
          }
          throw mapped;
        }
        if (res.status === 204) return undefined as T;
        return (await res.json()) as T;
      } catch (err) {
        if (err instanceof StreamingError && !shouldRetry(err.status ?? 0)) throw err;
        if (options.signal?.aborted) throw new StreamingError('aborted', 'Request cancelled.', { cause: err });
        const isAbort = err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError');
        const retryable = isAbort || err instanceof TypeError || (err instanceof StreamingError && (err.code === 'network' || err.code === 'rate_limited' || err.code === 'unavailable'));
        if (retryable && attempt <= maxRetries) {
          await backoff(attempt, err instanceof StreamingError ? err.retryAfterMs : undefined, options.signal);
          continue;
        }
        if (err instanceof StreamingError) throw err;
        if (isAbort) throw new StreamingError('unavailable', 'The music service took too long to respond.', { cause: err });
        throw new StreamingError('network', 'Cannot reach the music service. Check your connection.', { cause: err });
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
      }
    }
  }
}

function shouldRetry(status: number) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function mapHttpError(status: number, retryAfterMs?: number): StreamingError {
  const retry = { status, retryAfterMs };
  if (status === 400 || status === 422) return new StreamingError('unsupported', 'The music service rejected this request.', retry);
  if (status === 401) return new StreamingError('auth_required', 'Your session has expired. Sign in again to keep listening.', retry);
  if (status === 403) return new StreamingError('forbidden', 'This track is not available with your current subscription.', retry);
  if (status === 404) return new StreamingError('not_found', 'That release is no longer available.', retry);
  if (status === 429) return new StreamingError('rate_limited', 'Too many requests — slowing down for a moment.', retry);
  if (status >= 500) return new StreamingError('unavailable', 'The music service is temporarily unavailable.', retry);
  return new StreamingError('unavailable', `Unexpected response from the music service (${status}).`, retry);
}

async function backoff(attempt: number, retryAfterMs: number | undefined, signal: AbortSignal | undefined) {
  const jitter = Math.random() * 180;
  const delay = Math.min(retryAfterMs ?? 320 * 2 ** (attempt - 1) + jitter, 5000);
  if (delay <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, delay);
    const onAbort = () => {
      clearTimeout(t);
      reject(new StreamingError('aborted', 'Request cancelled.'));
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// ---------------------------------------------------------------------------
// Normalization — convert provider payloads into AR MUSIC domain objects
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const asObject = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function normalizeQuality(raw: unknown): StreamTrack['quality'] {
  const q = String(raw ?? '').toLowerCase();
  if (q.includes('spatial') || q.includes('atmos')) return 'spatial';
  if (q.includes('hi-res') || q.includes('hires') || q.includes('hi_res')) return 'hi-res';
  if (q.includes('lossless') || q === 'flac') return 'lossless';
  if (q.includes('high') || q === '320') return 'high';
  return 'standard';
}

/** Normalize one track payload. Supports snake_case and camelCase fields. */
export function normalizeStreamTrack(raw: unknown, providerId: string): StreamTrack {
  const r = asObject(raw);
  const artistList = asArray(r.artists).length ? asArray(r.artists) : r.artist ? [r.artist] : [];
  const artists = artistList.map((a, i) => {
    if (typeof a === 'string') return { id: `unknown-${i}`, name: a };
    const o = asObject(a);
    return { id: str(o.id) ?? str(o.artist_id) ?? `unknown-${i}`, name: str(o.name) ?? str(o.artist_name) ?? 'Unknown artist' };
  });
  const album = asObject(r.album);
  const rawId = str(r.id) ?? str(r.track_id);
  const title = str(r.title) ?? str(r.name);
  if (!rawId || !title) throw new StreamingError('unsupported', 'The service returned a track without an id or title.');
  const durationSec = Math.max(
    0,
    num(r.duration_sec) ?? num(r.durationSec) ?? (num(r.duration_ms) != null ? (num(r.duration_ms) as number) / 1000 : 0),
  );
  return {
    id: rawId,
    providerId,
    title,
    artists: artists.length ? artists : [{ id: 'unknown', name: 'Unknown artist' }],
    album: {
      id: str(album.id) ?? str(r.album_id) ?? 'unknown',
      title: str(album.title) ?? str(album.name) ?? str(r.album_title) ?? 'Unknown album',
      artworkUrl: str(album.artwork_url) ?? str(album.artworkUrl) ?? str(r.artwork_url) ?? str(r.cover_url),
      releaseDate: str(album.release_date) ?? str(r.release_date),
    },
    durationSec,
    trackNumber: num(r.track_number) ?? num(r.trackNumber),
    isrc: str(r.isrc),
    quality: normalizeQuality(r.quality ?? r.audio_quality),
    explicit: Boolean(r.explicit),
    streamRef: str(r.stream_ref) ?? str(r.streamRef) ?? str(r.uri),
    isDemo: r.isDemo === true,
  };
}

export function normalizeSearchResults(raw: unknown, providerId: string): SearchResults {
  const r = asObject(raw);
  return {
    tracks: asArray(r.tracks).map((t) => normalizeStreamTrack(t, providerId)),
    albums: asArray(r.albums).map((x) => {
      const a = asObject(x);
      const artistList = asArray(a.artists).length ? asArray(a.artists) : a.artist ? [a.artist] : [];
      return {
        id: str(a.id) ?? '',
        providerId,
        title: str(a.title) ?? str(a.name) ?? 'Untitled',
        artists: artistList.map((ar) => (typeof ar === 'string' ? { id: 'unknown', name: ar } : { id: str(asObject(ar).id) ?? 'unknown', name: str(asObject(ar).name) ?? 'Unknown' })),
        artworkUrl: str(a.artwork_url) ?? str(a.artworkUrl),
        releaseDate: str(a.release_date) ?? str(a.releaseDate),
        trackCount: num(a.track_count) ?? num(a.total_tracks) ?? 0,
        quality: normalizeQuality(a.quality),
      } satisfies StreamAlbum;
    }).filter((a) => a.id),
    artists: asArray(r.artists).map((x) => {
      const a = asObject(x);
      return {
        id: str(a.id) ?? '',
        providerId,
        name: str(a.name) ?? 'Unknown artist',
        artworkUrl: str(a.artwork_url) ?? str(a.artworkUrl),
        genres: asArray(a.genres).filter((g): g is string => typeof g === 'string'),
      } satisfies StreamArtist;
    }).filter((a) => a.id),
    playlists: asArray(r.playlists).map((x) => {
      const p = asObject(x);
      return {
        id: str(p.id) ?? '',
        providerId,
        name: str(p.name) ?? 'Playlist',
        description: str(p.description),
        artworkUrl: str(p.artwork_url) ?? str(p.artworkUrl),
        trackCount: num(p.track_count) ?? 0,
        owner: str(p.owner) ?? str(asObject(p.owner).name) ?? 'Unknown',
      } satisfies StreamPlaylist;
    }).filter((p) => p.id),
    nextCursor: str(r.next_cursor) ?? str(r.nextCursor),
  };
}

export function normalizeStreamSource(raw: unknown, providerId: string): StreamSource {
  const r = asObject(raw);
  const url = str(r.url) ?? str(r.stream_url) ?? str(r.streamUrl);
  if (!url) throw new StreamingError('playback_failed', `Provider "${providerId}" did not return a playable stream URL.`);
  if (!/^https:\/\//i.test(url) && !url.startsWith('blob:') && !url.startsWith('/')) {
    throw new StreamingError('unsupported', 'Refusing to play a stream from an insecure or unsupported URL.');
  }
  const expires = num(r.expires_at) ?? num(r.expiresAt);
  return {
    kind: 'url',
    url,
    mimeType: str(r.mime_type) ?? str(r.mimeType),
    expiresAt: expires && expires < 1e12 ? expires * 1000 : expires,
  };
}

// ---------------------------------------------------------------------------
// Paid API provider adapter — endpoints/credentials are injected, not invented
// ---------------------------------------------------------------------------

const CAPABILITIES: ProviderCapabilities = {
  search: true, streaming: true, lossless: true, spatial: false, gapless: true, downloads: false,
};

export class ProxyStreamingProvider implements StreamingProvider {
  readonly id: string;
  readonly displayName: string;
  readonly isMock = false;
  readonly capabilities: ProviderCapabilities;
  readonly client: ApiClient;

  constructor(private readonly config: StreamingProviderConfig) {
    if (!config.id) throw new StreamingError('not_configured', 'Provider config requires an id.');
    this.id = config.id;
    this.displayName = config.displayName;
    this.capabilities = { ...CAPABILITIES, ...(config.capabilities ?? {}) };
    this.client = new ApiClient(config);
  }

  isConfigured() {
    return this.client.isConfigured() && Boolean(this.config.endpoints?.search || this.config.endpoints?.track);
  }

  private endpoint(name: keyof NonNullable<StreamingProviderConfig['endpoints']>): string {
    const ep = this.config.endpoints?.[name];
    if (!ep) throw new StreamingError('unsupported', `${this.displayName} does not expose the "${name}" endpoint.`);
    return ep;
  }

  async search(query: string, params: PageParams = {}): Promise<SearchResults> {
    const raw = await this.client.request<unknown>(this.endpoint('search'), {}, {
      query: { q: query, cursor: params.cursor, limit: params.limit ?? 20 },
    });
    return normalizeSearchResults(raw, this.id);
  }

  async getTrack(id: string): Promise<StreamTrack> {
    const raw = await this.client.request<unknown>(this.endpoint('track'), { id });
    return normalizeStreamTrack(asObject(raw).track ?? raw, this.id);
  }

  async getAlbum(id: string): Promise<StreamAlbum & { tracks: StreamTrack[] }> {
    const raw = asObject(await this.client.request<unknown>(this.endpoint('album'), { id }));
    const albumRaw = asObject(raw.album ?? raw);
    return {
      id: str(albumRaw.id) ?? id,
      providerId: this.id,
      title: str(albumRaw.title) ?? str(albumRaw.name) ?? 'Album',
      artists: asArray(albumRaw.artists).map((a) => ({ id: str(asObject(a).id) ?? 'unknown', name: str(asObject(a).name) ?? str(a) ?? 'Unknown' })),
      artworkUrl: str(albumRaw.artwork_url) ?? str(albumRaw.artworkUrl),
      releaseDate: str(albumRaw.release_date) ?? str(albumRaw.releaseDate),
      trackCount: num(albumRaw.track_count) ?? asArray(raw.tracks).length,
      quality: normalizeQuality(albumRaw.quality),
      tracks: asArray(raw.tracks).map((t) => normalizeStreamTrack(t, this.id)),
    };
  }

  async getArtist(id: string): Promise<StreamArtist & { topTracks: StreamTrack[] }> {
    const raw = asObject(await this.client.request<unknown>(this.endpoint('artist'), { id }));
    const a = asObject(raw.artist ?? raw);
    return {
      id: str(a.id) ?? id,
      providerId: this.id,
      name: str(a.name) ?? 'Artist',
      artworkUrl: str(a.artwork_url) ?? str(a.artworkUrl),
      genres: asArray(a.genres).filter((g): g is string => typeof g === 'string'),
      topTracks: asArray(raw.top_tracks ?? raw.topTracks ?? raw.tracks).map((t) => normalizeStreamTrack(t, this.id)),
    };
  }

  async getPlaylist(id: string): Promise<StreamPlaylist & { tracks: StreamTrack[] }> {
    const raw = asObject(await this.client.request<unknown>(this.endpoint('playlist'), { id }));
    const p = asObject(raw.playlist ?? raw);
    return {
      id: str(p.id) ?? id,
      providerId: this.id,
      name: str(p.name) ?? 'Playlist',
      description: str(p.description),
      artworkUrl: str(p.artwork_url) ?? str(p.artworkUrl),
      trackCount: num(p.track_count) ?? asArray(raw.tracks).length,
      owner: str(p.owner) ?? 'Unknown',
      tracks: asArray(raw.tracks).map((t) => normalizeStreamTrack(t, this.id)),
    };
  }

  async getStreamSource(track: StreamTrack, opts: { quality?: 'auto' | 'high' | 'lossless' } = {}): Promise<StreamSource> {
    const template = this.config.endpoints?.stream;
    if (!template) throw new StreamingError('unsupported', `${this.displayName} did not configure a stream endpoint.`);
    const raw = await this.client.request<unknown>(template, { id: track.streamRef ?? track.id }, {
      query: { quality: opts.quality ?? 'high' },
      retries: 0,
      timeoutMs: 8000,
    });
    return normalizeStreamSource(raw, this.id);
  }
}

// ---------------------------------------------------------------------------
// Built-in mock / demo provider — clearly identified, never pretends to stream
// ---------------------------------------------------------------------------

function paletteToStream(track: Track): StreamTrack {
  const album = catalogAlbums.find((a) => a.id === track.albumId);
  const artist = catalogArtists.find((a) => a.id === track.artistId);
  return {
    id: track.id,
    providerId: 'demo',
    title: track.title,
    artists: [{ id: track.artistId, name: artist?.name ?? 'Unknown artist' }],
    album: { id: track.albumId, title: album?.title ?? 'Unknown album', releaseDate: track.releaseDate },
    durationSec: track.duration,
    trackNumber: track.trackNumber,
    quality: track.quality === 'Spatial' ? 'spatial' : track.quality === 'Hi-Res Lossless' ? 'hi-res' : 'lossless',
    isDemo: true,
    streamRef: track.id,
  };
}

/**
 * Placeholder catalog provider used until a paid API is connected. It satisfies
 * the StreamingProvider interface for metadata/search and returns a synthetic
 * source marker (never a URL). AudioEngine turns this marker into an original,
 * locally synthesized ambient preview so every control is testable offline.
 */
export class DemoPreviewProvider implements StreamingProvider {
  readonly id = 'demo';
  readonly displayName = 'Demo Catalog';
  readonly isMock = true;
  readonly capabilities: ProviderCapabilities = {
    search: true, streaming: false, lossless: false, spatial: false, gapless: true, downloads: false,
  };

  isConfigured() {
    return true;
  }

  async search(query: string, params: PageParams = {}): Promise<SearchResults> {
    const q = query.trim().toLowerCase();
    const limit = params.limit ?? 20;
    const match = (s: string) => s.toLowerCase().includes(q);
    return {
      tracks: catalogTracks.filter((t) => match(t.title) || match(artistName(t.artistId)) || match(albumTitle(t.albumId))).slice(0, limit).map(paletteToStream),
      albums: catalogAlbums.filter((a) => match(a.title) || match(artistName(a.artistId))).slice(0, limit).map(albumToStream),
      artists: catalogArtists.filter((a) => match(a.name) || a.genres.some(match)).slice(0, limit).map(artistToStream),
      playlists: catalogPlaylists.filter((p) => match(p.title) || match(p.subtitle) || match(p.description)).slice(0, limit).map(playlistToStream),
    };
  }

  async getTrack(id: string): Promise<StreamTrack> {
    const t = catalogTracks.find((x) => x.id === id);
    if (!t) throw new StreamingError('not_found', 'Demo track not found.');
    return paletteToStream(t);
  }

  async getAlbum(id: string): Promise<StreamAlbum & { tracks: StreamTrack[] }> {
    const a = catalogAlbums.find((x) => x.id === id);
    if (!a) throw new StreamingError('not_found', 'Demo album not found.');
    return { ...albumToStream(a), tracks: a.trackIds.map((tid) => paletteToStream(catalogTracks.find((t) => t.id === tid)!)) };
  }

  async getArtist(id: string): Promise<StreamArtist & { topTracks: StreamTrack[] }> {
    const a = catalogArtists.find((x) => x.id === id);
    if (!a) throw new StreamingError('not_found', 'Demo artist not found.');
    return { ...artistToStream(a), topTracks: catalogTracks.filter((t) => t.artistId === id).map(paletteToStream) };
  }

  async getPlaylist(id: string): Promise<StreamPlaylist & { tracks: StreamTrack[] }> {
    const p = catalogPlaylists.find((x) => x.id === id);
    if (!p) throw new StreamingError('not_found', 'Demo playlist not found.');
    return { ...playlistToStream(p), tracks: p.trackIds.map((tid) => paletteToStream(catalogTracks.find((t) => t.id === tid)!)) };
  }

  async getStreamSource(): Promise<StreamSource> {
    return { kind: 'synthetic', reason: 'demo-provider' };
  }
}

function artistName(id: string) {
  return catalogArtists.find((a) => a.id === id)?.name ?? '';
}
function albumTitle(id: string) {
  return catalogAlbums.find((a) => a.id === id)?.title ?? '';
}
function albumToStream(a: Album): StreamAlbum {
  return {
    id: a.id, providerId: 'demo', title: a.title,
    artists: [{ id: a.artistId, name: artistName(a.artistId) }],
    releaseDate: `${a.year}-01-01`, trackCount: a.trackIds.length,
    quality: a.quality === 'Spatial' ? 'spatial' : a.quality === 'Hi-Res Lossless' ? 'hi-res' : 'lossless',
  };
}
function artistToStream(a: Artist): StreamArtist {
  return { id: a.id, providerId: 'demo', name: a.name, genres: a.genres };
}
function playlistToStream(p: Playlist): StreamPlaylist {
  return { id: p.id, providerId: 'demo', name: p.title, description: p.description, trackCount: p.trackIds.length, owner: p.curator };
}

// ---------------------------------------------------------------------------
// Configuration layer + registry
// ---------------------------------------------------------------------------

interface RuntimeConfig {
  /** Optional paid provider settings injected by the deployment at runtime. */
  provider?: Omit<StreamingProviderConfig, 'auth'> & { requiresAuth?: boolean };
  authFactory?: () => StreamingProviderConfig['auth'];
}

declare global {
  interface Window {
    __AR_MUSIC_CONFIG__?: RuntimeConfig;
  }
}

export class ProviderRegistry {
  private providers = new Map<string, StreamingProvider>();
  private activeId: string;
  private configError: string | null = null;

  constructor() {
    this.activeId = 'demo';
    this.providers.set('demo', new DemoPreviewProvider());
  }

  /**
   * Reads runtime configuration (if any) and registers the paid adapter.
   * No endpoints are invented here: the deployment supplies them via
   * `window.__AR_MUSIC_CONFIG__` populated by the backend-rendered config.
   */
  configure(runtime: RuntimeConfig | undefined = typeof window !== 'undefined' ? window.__AR_MUSIC_CONFIG__ : undefined) {
    if (!runtime?.provider) return;
    try {
      const cfg = runtime.provider;
      const provider = new ProxyStreamingProvider({
        ...cfg,
        auth: runtime.authFactory?.(),
      });
      if (provider.isConfigured()) {
        this.providers.set(provider.id, provider);
        this.activeId = provider.id;
      } else {
        this.configError = 'Paid provider config is missing a proxy URL or endpoint templates.';
      }
    } catch (err) {
      this.configError = err instanceof Error ? err.message : 'Invalid provider configuration.';
      this.activeId = 'demo';
    }
  }

  /** Register a paid adapter programmatically (e.g. from an integration module). */
  register(provider: StreamingProvider, activate = true) {
    this.providers.set(provider.id, provider);
    if (activate) this.activeId = provider.id;
  }

  setActive(id: string) {
    if (!this.providers.has(id)) throw new StreamingError('not_configured', `Unknown provider "${id}".`);
    this.activeId = id;
  }

  get active(): StreamingProvider {
    return this.providers.get(this.activeId)!;
  }

  get demo(): StreamingProvider {
    return this.providers.get('demo')!;
  }

  list(): StreamingProvider[] {
    return Array.from(this.providers.values());
  }

  get lastConfigError() {
    return this.configError;
  }

  /** Resolve a playable source. Falls back to demo synth when asked to. */
  async resolveSource(providerId: string, track: StreamTrack, opts?: { quality?: 'auto' | 'high' | 'lossless' }): Promise<StreamSource> {
    const provider = this.providers.get(providerId) ?? this.active;
    return provider.getStreamSource(track, opts);
  }
}

export const providerRegistry = new ProviderRegistry();
providerRegistry.configure();

// The AETHER adapter (local Node backend → YouTube Music + LRCLIB) ships with
// the app and is always registered. It becomes the preferred provider as soon
// as its health probe succeeds; demo tracks keep using the local synth either
// way, so the app remains fully usable offline.
providerRegistry.register(aetherProvider, false);
void probeAether().then((health) => {
  if (health.ok && providerRegistry.active.id === 'demo') {
    try {
      providerRegistry.setActive('aether');
    } catch {
      /* ignore */
    }
  }
});

/** Convert an AR MUSIC catalogue track to the provider-neutral streaming shape. */
export function trackToStreamTrack(track: Track): StreamTrack {
  if (track.remote) {
    const album = byId.album(track.albumId);
    return {
      id: track.id,
      providerId: track.remote.providerId,
      title: track.title,
      artists: track.remote.artistNames.map((name, i) => ({ id: `${track.artistId}-${i}`, name })),
      album: {
        id: track.albumId,
        title: track.remote.albumTitle ?? album?.title ?? 'Single',
        artworkUrl: track.remote.artworkUrl,
      },
      durationSec: track.duration,
      quality: 'high',
      explicit: track.remote.explicit,
      streamRef: track.remote.videoId,
      isDemo: false,
    };
  }
  return paletteToStream(track);
}
