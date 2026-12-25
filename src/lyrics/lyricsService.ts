import type { Track } from '../data/types';

export interface LyricWordCue {
  startMs: number;
  endMs?: number;
  text: string;
}

export interface LyricCue {
  startMs: number;
  endMs?: number;
  text: string;
  words: LyricWordCue[];
}

export type LyricsStatus = 'synced' | 'plain' | 'instrumental' | 'not_found' | 'error';

export interface LyricsDoc {
  trackId: string;
  status: LyricsStatus;
  source: 'lrclib' | 'demo' | 'none';
  provider?: string;
  attribution?: { name: string; url: string };
  /** Synced lines with (real or estimated) word timings. */
  lines: LyricCue[];
  plain: string[];
  hasWordSync: boolean;
  instrumental: boolean;
  message?: string;
  matched?: { title: string; artist: string; album?: string | null; durationSec: number };
}

interface ApiLyricLine {
  startMs: number;
  endMs?: number;
  text: string;
  words?: { startMs: number; endMs?: number; text: string }[];
}

interface ApiLyricsResponse {
  found?: boolean;
  provider?: string;
  attribution?: { name: string; url: string };
  synced?: boolean;
  instrumental?: boolean;
  hasWordSync?: boolean;
  lines?: ApiLyricLine[];
  plain?: string[];
  reason?: string;
  matched?: LyricsDoc['matched'];
  error?: { code?: string; message?: string };
}

const cache = new Map<string, LyricsDoc>();
const inflight = new Map<string, Promise<LyricsDoc>>();

function clean(s: string | undefined): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Distribute a line's time span across its words (weighted by characters) so
 * karaoke styles still get a word-by-word sweep for ordinary synced lyrics.
 */
export function estimateWords(startMs: number, endMs: number, text: string): LyricWordCue[] {
  const split = text.match(/\S+\s*/g);
  let chunks: string[];
  if (split && split.length > 1) {
    chunks = split.map((c) => c.replace(/\s+$/, ''));
  } else if (split && split.length === 1 && /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text) && text.length > 2) {
    chunks = Array.from(text.replace(/\s+/g, ''));
  } else {
    chunks = [clean(text)].filter(Boolean);
  }
  if (!chunks.length) return [];
  const total = chunks.reduce((n, c) => n + Math.max(1, c.length), 0);
  // Don't smear words across long instrumental gaps at the end of a line.
  const span = Math.max(240, Math.min(Math.max(0, endMs - startMs), Math.max(2400, text.length * 95)));
  let cursor = startMs;
  return chunks.map((word, i) => {
    const share = (Math.max(1, word.length) / total) * span;
    const start = Math.round(cursor);
    const next = i === chunks.length - 1 ? Math.round(startMs + span) : Math.round(cursor + share);
    cursor += share;
    return { startMs: start, endMs: Math.max(start + 60, next), text: word };
  });
}

function finalizeCues(
  raw: ApiLyricLine[],
  track: Track,
): LyricCue[] {
  const fallbackEnd = Math.max(1, track.duration) * 1000;
  const cues: LyricCue[] = [];
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    const startMs = Math.max(0, Math.round(Number(line.startMs) || 0));
    const nextStart = i + 1 < raw.length ? Math.max(startMs + 200, Math.round(Number(raw[i + 1]?.startMs) || 0)) : undefined;
    const rawEnd = Number.isFinite(line.endMs) ? Number(line.endMs) : undefined;
    let endMs = rawEnd ?? nextStart ?? (fallbackEnd > startMs + 800 ? fallbackEnd : startMs + 4200);
    if (endMs <= startMs) endMs = startMs + 2400;
    const text = String(line.text ?? '').replace(/\s+/g, ' ').trim();
    const provided = Array.isArray(line.words) && line.words.length
      ? line.words
          .map((w) => ({
            startMs: Math.max(0, Math.round(Number(w.startMs) || 0)),
            endMs: Number.isFinite(w.endMs) ? Math.round(Number(w.endMs)) : undefined,
            text: clean(w.text),
          }))
          .filter((w) => w.text.length > 0)
      : [];
    const words: LyricWordCue[] = provided.length
      ? provided.map((w, wi) => {
          const next = provided[wi + 1];
          const wordEnd = w.endMs ?? next?.startMs ?? Math.min(endMs, w.startMs + 420);
          return { ...w, endMs: Math.max(w.startMs + 40, wordEnd) };
        })
      : estimateWords(startMs, endMs, text);
    cues.push({ startMs, endMs, text, words });
  }
  return cues;
}

function buildDemoDoc(track: Track): LyricsDoc {
  const raw: ApiLyricLine[] = track.lyrics.map((line) => ({
    startMs: Math.max(0, line.time * 1000),
    text: line.text,
  }));
  const lines = finalizeCues(raw, track);
  return {
    trackId: track.id,
    status: 'synced',
    source: 'demo',
    provider: 'Demo lyrics',
    lines,
    plain: [],
    hasWordSync: false,
    instrumental: false,
  };
}

function toDoc(track: Track, raw: ApiLyricsResponse): LyricsDoc {
  if (!raw.found) {
    return {
      trackId: track.id,
      status: 'not_found',
      source: 'none',
      provider: 'LRCLIB',
      lines: [],
      plain: [],
      hasWordSync: false,
      instrumental: false,
      message: raw.reason === 'metadata' ? 'This track needs a title and artist before lyrics can be found.' : undefined,
    };
  }
  if (raw.instrumental) {
    return {
      trackId: track.id,
      status: 'instrumental',
      source: 'lrclib',
      provider: 'LRCLIB',
      attribution: raw.attribution,
      lines: [],
      plain: [],
      hasWordSync: false,
      instrumental: true,
      matched: raw.matched,
    };
  }
  const syncedLines = Array.isArray(raw.lines) && raw.lines.length ? finalizeCues(raw.lines, track) : [];
  if (raw.synced && syncedLines.length) {
    return {
      trackId: track.id,
      status: 'synced',
      source: 'lrclib',
      provider: 'LRCLIB',
      attribution: raw.attribution ?? { name: 'LRCLIB', url: 'https://lrclib.net' },
      lines: syncedLines,
      plain: [],
      hasWordSync: Boolean(raw.hasWordSync),
      instrumental: false,
      matched: raw.matched,
    };
  }
  const plain = Array.isArray(raw.plain) ? raw.plain.map((l) => String(l)) : [];
  if (plain.length) {
    return {
      trackId: track.id,
      status: 'plain',
      source: 'lrclib',
      provider: 'LRCLIB',
      attribution: raw.attribution ?? { name: 'LRCLIB', url: 'https://lrclib.net' },
      lines: [],
      plain,
      hasWordSync: false,
      instrumental: false,
      matched: raw.matched,
    };
  }
  return {
    trackId: track.id,
    status: 'not_found',
    source: 'none',
    provider: 'LRCLIB',
    lines: [],
    plain: [],
    hasWordSync: false,
    instrumental: false,
  };
}

export function getCachedLyrics(trackId: string): LyricsDoc | undefined {
  return cache.get(trackId);
}

export function clearLyricsCache(trackId: string) {
  cache.delete(trackId);
}

function timeoutSignal(signal?: AbortSignal, ms = 14_000): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), ms);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Load lyrics for a track.
 *  - Demo tracks: original lyrics bundled with the demo catalogue.
 *  - Real tracks: LRCLIB via the local AETHER adapter (`/api/lyrics`), matched
 *    by title, artist, album and duration. Synced LRC lines are preferred and
 *    word timings are preserved when present.
 */
export async function fetchLyrics(track: Track, signal?: AbortSignal): Promise<LyricsDoc> {
  const cached = cache.get(track.id);
  if (cached && cached.status !== 'error') return cached;
  if (track.isDemo) {
    const doc = buildDemoDoc(track);
    cache.set(track.id, doc);
    return doc;
  }
  const existing = inflight.get(track.id);
  if (existing) return existing;

  const task = (async (): Promise<LyricsDoc> => {
    const params = new URLSearchParams();
    params.set('title', track.title);
    params.set('artist', track.remote?.artistLine || track.remote?.artistNames.join(', ') || 'Unknown artist');
    const album = track.remote?.albumTitle;
    if (album && album !== 'Single') params.set('album', album);
    if (track.duration > 0) params.set('duration', String(Math.round(track.duration)));
    const { signal: timed, dispose } = timeoutSignal(signal);
    try {
      const res = await fetch(`/api/lyrics?${params.toString()}`, { headers: { Accept: 'application/json' }, signal: timed });
      let body: ApiLyricsResponse | null = null;
      try {
        body = (await res.json()) as ApiLyricsResponse;
      } catch {
        body = null;
      }
      if (!res.ok) {
        const msg =
          body?.error?.message ||
          (res.status === 404
            ? 'The lyrics service is not reachable right now. Check your connection and try again.'
            : `Lyrics could not be loaded right now (${res.status}).`);
        const err = new Error(msg) as Error & { code?: string };
        err.code = body?.error?.code;
        throw err;
      }
      const doc = toDoc(track, body ?? {});
      cache.set(track.id, doc);
      return doc;
    } finally {
      dispose();
    }
  })();

  inflight.set(track.id, task);
  try {
    return await task;
  } finally {
    inflight.delete(track.id);
  }
}

/** Index of the line that should be active at `positionMs`. */
export function findActiveLine(lines: LyricCue[], positionMs: number): number {
  if (!lines.length) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].startMs <= positionMs + 120) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/** Progress (0..1) of a word at the given playback position. */
export function wordProgress(word: LyricWordCue, positionMs: number): number {
  const end = word.endMs ?? word.startMs + 320;
  if (positionMs <= word.startMs) return 0;
  if (positionMs >= end) return 1;
  return (positionMs - word.startMs) / Math.max(1, end - word.startMs);
}
