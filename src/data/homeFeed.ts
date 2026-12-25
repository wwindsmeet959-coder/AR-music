import { registerRemoteTrack } from './catalog';
import type { MoodId } from './moods';
import type { Track } from './types';

/**
 * Client helpers for the dynamic Home feed and "Made for you" shelf.
 * Everything here is live catalogue data — no demo rows — and every song is
 * registered in the remote catalogue so it can be queued, liked and downloaded.
 */

interface RawFeedTrack {
  videoId?: string;
  title?: string;
  artists?: string[];
  artistLine?: string;
  albumTitle?: string;
  durationSec?: number;
  artworkUrl?: string;
  plays?: string;
  explicit?: boolean;
  mood?: string;
}

interface FeedResponse {
  tracks?: RawFeedTrack[];
  chartTitle?: string;
  error?: { message?: string };
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error('Could not reach AR MUSIC. Check your connection and try again.');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const message = (body as { error?: { message?: string } } | null)?.error?.message;
    throw new Error(message || 'Something went wrong. Please try again.');
  }
  return body as T;
}

function registerRawTracks(raw: RawFeedTrack[] | undefined, fallbackMood?: MoodId): Track[] {
  const out: Track[] = [];
  const seen = new Set<string>();
  for (const item of raw ?? []) {
    if (!item?.videoId || !item?.title || seen.has(item.videoId)) continue;
    seen.add(item.videoId);
    const hint = item.mood || fallbackMood;
    try {
      const track = registerRemoteTrack({
        providerId: 'aether',
        videoId: item.videoId,
        title: item.title,
        artists: Array.isArray(item.artists) && item.artists.length ? item.artists : ['Unknown artist'],
        artistLine: item.artistLine,
        albumTitle: item.albumTitle || 'Single',
        durationSec: Number(item.durationSec) || 0,
        artworkUrl: item.artworkUrl,
        plays: item.plays,
        explicit: Boolean(item.explicit),
        mood: hint,
      });
      out.push(track);
    } catch {
      /* skip malformed rows */
    }
  }
  return out;
}

/** Fresh songs across the catalogue. */
export async function fetchLatestTracks(limit = 12, signal?: AbortSignal): Promise<Track[]> {
  const body = await getJson<FeedResponse>(`/api/latest?limit=${limit}`, signal);
  return registerRawTracks(body.tracks);
}

/** Most-searched / chart songs right now. */
export async function fetchTrendingTracks(limit = 12, signal?: AbortSignal): Promise<{ tracks: Track[]; label: string }> {
  const body = await getJson<FeedResponse>(`/api/trending?limit=${limit}`, signal);
  return {
    tracks: registerRawTracks(body.tracks),
    label: body.chartTitle || 'Popular right now',
  };
}

export interface RecommendationRequest {
  moods: MoodId[];
  artists: string[];
  excludeIds: string[];
  limit?: number;
  signal?: AbortSignal;
}

/** Songs in the listener's recent moods plus more from the artists they play. */
export async function fetchRecommendations({
  moods,
  artists,
  excludeIds,
  limit = 14,
  signal,
}: RecommendationRequest): Promise<Track[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (moods.length) params.set('moods', moods.join(','));
  if (artists.length) params.set('artists', artists.join(','));
  if (excludeIds.length) {
    params.set(
      'exclude',
      excludeIds
        .slice(-60)
        .map((id) => id.replace(/^ytm-/, ''))
        .join(','),
    );
  }
  const body = await getJson<FeedResponse>(`/api/recommendations?${params.toString()}`, signal);
  return registerRawTracks(body.tracks);
}
