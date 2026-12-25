import { useEffect } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { getMediaArtwork } from '../audio/mediaArtwork';
import { getOfflineAudio, offlineObjectUrl } from '../audio/offlineStore';
import { providerRegistry, trackToStreamTrack } from '../audio/providers';
import { StreamingError, type StreamSource } from '../audio/types';
import { byId } from '../data/catalog';
import { useAppStore } from '../store/useAppStore';

let callbacksBound = false;

function bindCallbacks() {
  if (callbacksBound) return;
  callbacksBound = true;
  audioEngine.callbacks = {
    onProgress: (position, duration) => {
      useAppStore.getState().setProgressFromEngine(position, duration);
    },
    onEnded: () => {
      useAppStore.getState().handleEnded();
    },
    onError: (message) => {
      useAppStore.getState().setPlaybackError(message);
    },
  };
}

/**
 * Headless bridge between the Zustand transport state, the streaming provider
 * registry, the AudioEngine and the browser Media Session (lock-screen controls).
 */
export function PlayerBridge() {
  const currentTrackId = useAppStore((s) => s.currentTrackId);
  const transportNonce = useAppStore((s) => s.transportNonce);
  const seekNonce = useAppStore((s) => s.seekNonce);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const progress = useAppStore((s) => s.progress);
  const duration = useAppStore((s) => s.duration);
  const settings = useAppStore((s) => s.settings);

  // Bind engine callbacks before transport effects run.
  useEffect(() => {
    bindCallbacks();
  }, []);

  // Apply audio settings continuously.
  useEffect(() => {
    audioEngine.setVolume(settings.volume);
    audioEngine.setMuted(settings.muted);
    audioEngine.setRate(settings.playbackSpeed);
    audioEngine.setEqualizer(settings.equalizerEnabled, settings.equalizer);
  }, [settings.volume, settings.muted, settings.playbackSpeed, settings.equalizerEnabled, settings.equalizer]);

  // Reconcile transport state with the audio engine.
  useEffect(() => {
    bindCallbacks();
    let cancelled = false;
    const store = useAppStore.getState();
    const track = byId.track(store.currentTrackId);
    if (!track) return;
    const activeTrack = track;

    async function reconcile() {
      const sameTrack = audioEngine.currentTrackId === store.currentTrackId;
      if (!sameTrack) {
        // Downloading stores the original high-quality audio Blob on-device, so
        // playback prefers that copy (works with no network at all). Otherwise
        // real tracks resolve through the provider they came from.
        const provider = activeTrack.isDemo
          ? providerRegistry.demo
          : providerRegistry.list().find((p) => p.id === activeTrack.remote?.providerId) ??
            providerRegistry.list().find((p) => p.id === 'aether') ??
            providerRegistry.active;
        const usesDemoSource = activeTrack.isDemo || provider.isMock || !provider.isConfigured();
        let source: StreamSource;
        let offlineLabel: string | null = null;
        try {
          const offline =
            !usesDemoSource && activeTrack.remote?.videoId ? await getOfflineAudio(activeTrack.remote.videoId) : undefined;
          if (offline?.blob) {
            offlineLabel = offline.quality ? `Downloaded · ${offline.quality}` : 'Downloaded';
            source = { kind: 'url', url: offlineObjectUrl(offline), mimeType: offline.mimeType };
          } else if (usesDemoSource) {
            source = { kind: 'synthetic', reason: 'demo-provider' };
          } else {
            source = await providerRegistry.resolveSource(provider.id, trackToStreamTrack(activeTrack));
          }
        } catch (err) {
          if (cancelled) return;
          const message =
            err instanceof StreamingError
              ? err.message
              : 'We could not start playback. Check your connection and try again.';
          useAppStore.getState().setPlaybackError(message);
          return;
        }
        if (cancelled) return;
        audioEngine.load(activeTrack, source);
        useAppStore.setState({
          source: usesDemoSource ? 'demo' : 'provider',
          providerName: offlineLabel ?? (usesDemoSource ? 'Local preview' : provider.displayName),
          playbackError: null,
        });
      }

      const latest = useAppStore.getState();
      audioEngine.setVolume(latest.settings.volume);
      audioEngine.setMuted(latest.settings.muted);
      audioEngine.setRate(latest.settings.playbackSpeed);
      audioEngine.setEqualizer(latest.settings.equalizerEnabled, latest.settings.equalizer);

      const engine = audioEngine as unknown as { _lastSeekNonce?: number };
      const mustSeek = engine._lastSeekNonce !== latest.seekNonce;
      if (mustSeek) {
        engine._lastSeekNonce = latest.seekNonce;
        audioEngine.seek(latest.progress);
      }
      if (latest.isPlaying) audioEngine.play();
      else audioEngine.pause();
    }

    void reconcile();
    return () => {
      cancelled = true;
    };
  }, [currentTrackId, transportNonce, seekNonce, isPlaying]);

  // Media Session — lock-screen / hardware media keys.
  const track = byId.track(currentTrackId);
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !track) return;
    const artist = byId.artist(track.artistId);
    const album = byId.album(track.albumId);
    try {
      const artworkUrl = track.remote?.artworkUrl || getMediaArtwork(track.artStyle, track.palette, track.title);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.remote?.artistLine ?? artist?.name ?? 'Unknown artist',
        album: track.remote?.albumTitle ?? album?.title ?? '',
        artwork: [
          { src: artworkUrl, sizes: track.remote?.artworkUrl ? '544x544' : '512x512', type: track.remote?.artworkUrl ? 'image/jpeg' : 'image/png' },
          { src: '/icons/ar-icon-192.png', sizes: '192x192', type: 'image/png' },
        ],
      });
      const ms = navigator.mediaSession;
      ms.setActionHandler('play', () => {
        if (!useAppStore.getState().isPlaying) useAppStore.getState().togglePlay();
      });
      ms.setActionHandler('pause', () => useAppStore.getState().pause());
      ms.setActionHandler('previoustrack', () => useAppStore.getState().previous());
      ms.setActionHandler('nexttrack', () => useAppStore.getState().next(false));
      ms.setActionHandler('seekto', (d) => {
        if (typeof d.seekTime === 'number') useAppStore.getState().seekTo(d.seekTime);
      });
      ms.setActionHandler('seekbackward', (d) => {
        const s = useAppStore.getState();
        s.seekTo(Math.max(0, s.progress - (d.seekOffset ?? 10)));
      });
      ms.setActionHandler('seekforward', (d) => {
        const s = useAppStore.getState();
        s.seekTo(Math.min(s.duration, s.progress + (d.seekOffset ?? 10)));
      });
      ms.setActionHandler('stop', () => useAppStore.getState().pause());
    } catch (err) {
      console.warn('[AR MediaSession] metadata unavailable', err);
    }
  }, [currentTrackId, track]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    try {
      if (duration > 0 && 'setPositionState' in navigator.mediaSession) {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: Math.min(2, Math.max(0.5, settings.playbackSpeed)),
          position: Math.min(duration, Math.max(0, progress)),
        });
      }
    } catch {
      /* position state is best-effort */
    }
  }, [isPlaying, progress, duration, settings.playbackSpeed]);

  return null;
}
