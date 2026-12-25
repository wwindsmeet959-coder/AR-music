import { useCallback, useEffect, useState } from 'react';
import type { Track } from '../data/types';
import { clearLyricsCache, fetchLyrics, getCachedLyrics, type LyricsDoc } from './lyricsService';

interface LyricsState {
  doc: LyricsDoc | null;
  loading: boolean;
  error: string | null;
}

/** Loads lyrics for the current track with cache + retry; safe across remounts. */
export function useLyrics(track: Track | undefined) {
  const trackId = track?.id ?? '';
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<LyricsState>(() => ({
    doc: track ? getCachedLyrics(track.id) ?? null : null,
    loading: false,
    error: null,
  }));

  useEffect(() => {
    if (!track) {
      setState({ doc: null, loading: false, error: null });
      return;
    }
    const cached = getCachedLyrics(track.id);
    if (cached) {
      setState({ doc: cached, loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    setState({ doc: null, loading: true, error: null });
    fetchLyrics(track, controller.signal)
      .then((doc) => {
        if (!controller.signal.aborted) setState({ doc, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const message = err instanceof Error ? err.message : 'Lyrics could not be loaded right now.';
        setState({ doc: null, loading: false, error: message });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, nonce]);

  const retry = useCallback(() => {
    if (!track) return;
    clearLyricsCache(track.id);
    setNonce((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId]);

  return { ...state, retry };
}
