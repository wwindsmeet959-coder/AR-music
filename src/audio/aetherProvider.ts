import { registerRemoteTrack } from '../data/catalog';
import { moodFromQuery } from '../data/moods';
import type { RemoteTrackSeedInput } from '../data/types';
import {
  StreamingError,
  type PageParams,
  type SearchResults,
  type StreamAlbum,
  type StreamArtist,
  type StreamPlaylist,
  type StreamSource,
  type StreamTrack,
  type StreamingProvider,
  type ProviderCapabilities,
} from './types';

/**
 * AETHER streaming provider — talks to the local adapter in `server/` (Node),
 * which holds the AETHER port of YouTube Music's resolver + catalogue and
 * exposes:
 *   GET /api/search?q=            songs from YouTube Music (InnerTube WEB_REMIX)
 *   GET /api/stream/:videoId      a verified playable stream (AETHER app walk)
 *   GET /api/audio/:videoId       Range-chunked audio proxy
 *
 * The browser never contacts YouTube directly, never sees credentials and
 * never sets forbidden headers. Swapping the backend for another service is a
 * matter of implementing this same `StreamingProvider` contract.
 */

const API_BASE = '/api';
const REQUEST_TIMEOUT = 15_000;

interface ApiErrorBody {
  error?: { code?: string; message?: string; retryAfterMs?: number | null; reason?: string | null };
}

function mapApiError(status: number, body: ApiErrorBody | null, fallback: string): StreamingError {
  const code = body?.error?.code;
  const message = body?.error?.message || fallback;
  const retryAfterMs = typeof body?.error?.retryAfterMs === 'number' ? body.error.retryAfterMs : undefined;
  if (code === 'not_found') return new StreamingError('not_found', message, { status });
  if (code === 'not_playable') return new StreamingError('playback_failed', message, { status });
  if (code === 'rate_limited' || status === 429) return new StreamingError('rate_limited', message, { status, retryAfterMs });
  if (code === 'offline' || code === 'network' || status === 503) return new StreamingError('network', message, { status });
  if (status === 404) return new StreamingError('not_found', message, { status });
  if (status === 403) return new StreamingError('forbidden', message, { status });
  return new StreamingError('unavailable', message, { status });
}

async function requestJson<T>(path: string, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
    opts.timeoutMs ?? REQUEST_TIMEOUT,
  );
  const onAbort = () => controller.abort(opts.signal?.reason);
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort(opts.signal.reason);
    else opts.signal.addEventListener('abort', onAbort, { once: true });
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      credentials: 'same-origin',
    });
  } catch (err) {
    if (opts.signal?.aborted) throw new StreamingError('aborted', 'Request cancelled.', { cause: err });
    const isTimeout = err instanceof DOMException && err.name === 'TimeoutError';
    throw new StreamingError(
      isTimeout ? 'unavailable' : 'network',
      isTimeout
        ? 'The music service took too long to answer.'
        : 'Cannot reach the music service. Check your connection and try again.',
      { cause: err },
    );
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) throw mapApiError(res.status, body as ApiErrorBody | null, `The music service answered ${res.status}.`);
  return body as T;
}

interface RawSearchTrack {
  videoId: string;
  title: string;
  artists?: string[];
  artistLine?: string;
  albumTitle?: string;
  durationSec?: number;
  artworkUrl?: string;
  plays?: string;
  explicit?: boolean;
}

interface RawSearchResponse {
  provider?: string;
  providerLabel?: string;
  source?: string;
  tracks?: RawSearchTrack[];
}

interface RawStreamResponse {
  url: string;
  mimeType?: string;
  expiresAt?: number;
  contentLength?: number;
  codec?: string;
  bitrateKbps?: number;
  servedVia?: string;
}

export class AetherProvider implements StreamingProvider {
  readonly id = 'aether';
  readonly displayName = 'AR Stream';
  readonly isMock = false;
  readonly capabilities: ProviderCapabilities = {
    search: true,
    streaming: true,
    lossless: false,
    spatial: false,
    gapless: true,
    downloads: true,
  };

  isConfigured() {
    return true;
  }

  async search(query: string, params: PageParams = {}): Promise<SearchResults> {
    const q = query.trim();
    if (!q) return { tracks: [], albums: [], artists: [], playlists: [] };
    const limit = Math.max(1, Math.min(40, params.limit ?? 20));
    const raw = await requestJson<RawSearchResponse>(`/search?q=${encodeURIComponent(q)}&limit=${limit}`);
    // A mood word in the query ("sad songs", "party hits") tags the results so
    // radio started from them stays in that mood.
    const queryMood = moodFromQuery(q) ?? undefined;
    const tracks: StreamTrack[] = [];
    for (const item of raw.tracks ?? []) {
      if (!item?.videoId || !item?.title) continue;
      const seed: RemoteTrackSeedInput = {
        providerId: this.id,
        videoId: item.videoId,
        title: item.title,
        artists: Array.isArray(item.artists) && item.artists.length ? item.artists : ['Unknown artist'],
        artistLine: item.artistLine,
        albumTitle: item.albumTitle || 'Single',
        durationSec: Number(item.durationSec) || 0,
        artworkUrl: item.artworkUrl,
        plays: item.plays,
        explicit: Boolean(item.explicit),
        mood: queryMood,
      };
      const registered = registerRemoteTrack(seed);
      tracks.push({
        id: registered.id,
        providerId: this.id,
        title: registered.title,
        artists: seed.artists.map((name, i) => ({ id: `${registered.artistId}-${i}`, name })),
        album: {
          id: registered.albumId,
          title: seed.albumTitle || 'Single',
          artworkUrl: seed.artworkUrl,
        },
        durationSec: registered.duration,
        quality: 'high',
        explicit: Boolean(item.explicit),
        streamRef: item.videoId,
        isDemo: false,
      });
    }
    return { tracks, albums: [], artists: [], playlists: [] };
  }

  async suggest(input: string, signal?: AbortSignal): Promise<string[]> {
    const q = input.trim();
    if (q.length < 2) return [];
    const raw = await requestJson<{ suggestions?: string[] }>(`/suggest?q=${encodeURIComponent(q)}`, { signal, timeoutMs: 5000 });
    return Array.isArray(raw.suggestions) ? raw.suggestions.filter((s): s is string => typeof s === 'string') : [];
  }

  async getTrack(_id: string): Promise<StreamTrack> {
    throw new StreamingError('unsupported', 'Look up real songs with Search — track metadata comes from search results.');
  }

  async getAlbum(_id: string): Promise<StreamAlbum & { tracks: StreamTrack[] }> {
    throw new StreamingError('unsupported', 'Album browsing is available through the local catalogue.');
  }

  async getArtist(_id: string): Promise<StreamArtist & { topTracks: StreamTrack[] }> {
    throw new StreamingError('unsupported', 'Artist browsing is available through the local catalogue.');
  }

  async getPlaylist(_id: string): Promise<StreamPlaylist & { tracks: StreamTrack[] }> {
    throw new StreamingError('unsupported', 'Playlist browsing is available through the local catalogue.');
  }

  async getStreamSource(track: StreamTrack): Promise<StreamSource> {
    const videoId = (track.streamRef ?? track.id).replace(/^ytm-/, '');
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      throw new StreamingError('unsupported', 'This track does not have a playable song id.');
    }
    const raw = await requestJson<RawStreamResponse>(`/stream/${encodeURIComponent(videoId)}`, { timeoutMs: 30_000 });
    if (!raw?.url) throw new StreamingError('playback_failed', 'The music service returned no stream URL.');
    return {
      kind: 'url',
      url: raw.url,
      mimeType: raw.mimeType,
      expiresAt: raw.expiresAt,
    };
  }
}

export const aetherProvider = new AetherProvider();

/** Quick health probe used to label the live backend and keep the registry honest. */
export async function probeAether(): Promise<{ ok: boolean; sources?: string[] }> {
  try {
    const body = await requestJson<{ ok?: boolean; sources?: string[] }>('/health', { timeoutMs: 3500 });
    return { ok: body?.ok === true, sources: body?.sources };
  } catch {
    return { ok: false };
  }
}
