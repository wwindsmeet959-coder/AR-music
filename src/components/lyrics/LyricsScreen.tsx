import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Sparkles } from 'lucide-react';
import { byId, formatDuration } from '../../data/catalog';
import { LYRIC_STYLES } from '../../lyrics/types';
import { useLyrics } from '../../lyrics/useLyrics';
import { selectCurrentTrack, useAppStore } from '../../store/useAppStore';
import { ARGlassButton, ARGlassIconButton, ARGlassPanel } from '../glass/ARGlass';
import { ARGlassScrim } from '../glass/ARGlassScrim';
import { NowPlayingArtwork } from '../NowPlayingArtwork';
import { PlayerProgress, TransportControls } from '../player/controls';
import { LyricsView } from './LyricsView';

/**
 * Dedicated full-screen Lyrics experience.
 *
 * Sits above the app (and above the full player when opened from it) with its
 * own WebGL scrim and glass surfaces. Lyrics are loaded live (LRCLIB for real
 * songs, bundled lyrics for demo tracks) and can be rendered in five styles.
 */
export function LyricsScreen() {
  const open = useAppStore((s) => s.lyricsOpen);
  const close = useAppStore((s) => s.closeLyrics);
  const track = useAppStore(selectCurrentTrack);
  const style = useAppStore((s) => s.settings.lyricStyle);
  const updateSetting = useAppStore((s) => s.updateSetting);
  const seekTo = useAppStore((s) => s.seekTo);
  const playbackError = useAppStore((s) => s.playbackError);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const { doc, loading, error, retry } = useLyrics(open ? track : undefined);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    if (!open) setPickerOpen(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const state = useAppStore.getState();
      if (state.contextMenu) return;
      if (state.settingsOpen) return;
      if (pickerOpen) {
        setPickerOpen(false);
        return;
      }
      state.closeLyrics();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, pickerOpen]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const artistName = track.remote?.artistLine ?? byId.artist(track.artistId)?.name ?? 'Unknown artist';
  const albumTitle = track.remote?.albumTitle ?? byId.album(track.albumId)?.title ?? '';
  const activeStyle = LYRIC_STYLES.find((s) => s.id === style) ?? LYRIC_STYLES[0];
  const attribution = doc?.attribution;
  const sourceLine =
    doc?.source === 'demo'
      ? 'Lyrics from your selected track'
      : doc?.source === 'lrclib'
        ? attribution
          ? `Lyrics via ${attribution.name}`
          : 'Lyrics via LRCLIB'
        : track.isDemo
          ? 'Local demo lyric'
          : 'Lyric library';

  return createPortal(
    <div
      className={`lyrics-layer lyric-style-${style}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Lyrics for ${track.title} by ${artistName}`}
    >
      <ARGlassScrim id="lyrics-scrim" layer={96} variant="modal" className="lyrics-scrim" onClick={close} />

      <div className={`lyrics-shell ${pickerOpen ? 'is-picker-open' : ''}`}>
        <header className="lyrics-top">
          <ARGlassIconButton label="Close lyrics" size="md" layer={104} onClick={close}>
            <ChevronDown size={22} strokeWidth={2} aria-hidden="true" />
          </ARGlassIconButton>

          <div className="lyrics-top__heading">
            <span className="eyebrow">Lyrics</span>
            <span className="lyrics-top__now">
              {track.title} <span aria-hidden="true">·</span> {artistName}
            </span>
          </div>

          <div className="lyrics-top__actions">
            <ARGlassButton
              size="sm"
              layer={104}
              active={pickerOpen}
              className="lyrics-style-trigger"
              onClick={() => setPickerOpen((v) => !v)}
              aria-expanded={pickerOpen}
              aria-haspopup="dialog"
              aria-label={`Lyric style: ${activeStyle.label}. Change style`}
            >
              <Sparkles size={15} strokeWidth={1.9} aria-hidden="true" />
              <span className="lyrics-style-trigger__label">Style</span>
              <span className="lyrics-style-trigger__value">{activeStyle.label}</span>
            </ARGlassButton>
          </div>
        </header>

        {pickerOpen && (
          <div className="lyrics-picker-wrap">
            <ARGlassPanel
              kind="panel"
              layer={112}
              radius={28}
              mode="card"
              dragStrength={0.05}
              className="lyrics-picker"
              role="dialog"
              aria-label="Choose a lyric style"
              look={{ frost: 1.08, reflection: 1.05, thickness: 1.1, shadow: 1.3, tint: 0.09, dim: 0.08, bloom: 0.5 }}
            >
              <div className="lyrics-picker__head">
                <div>
                  <div className="eyebrow">Lyric styles</div>
                  <div className="lyrics-picker__title">How should the words move?</div>
                </div>
                <button type="button" className="text-link text-link--sm" onClick={() => setPickerOpen(false)}>
                  Done
                </button>
              </div>
              <div className="lyric-style-grid lyric-style-grid--picker" role="radiogroup" aria-label="Lyric style">
                {LYRIC_STYLES.map((s) => {
                  const active = s.id === style;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`lyric-style-option lyric-style-option--${s.id} ${active ? 'is-active' : ''}`}
                      onClick={() => updateSetting('lyricStyle', s.id)}
                    >
                      <span className="lyric-style-option__preview" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="lyric-style-option__meta">
                        <span className="lyric-style-option__title">
                          {s.label}
                          <span className="lyric-style-option__tag">{s.tag}</span>
                        </span>
                        <span className="lyric-style-option__desc">{s.blurb}</span>
                      </span>
                      {active && <Check size={15} strokeWidth={2.4} className="lyric-style-option__check" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </ARGlassPanel>
          </div>
        )}

        <div className="lyrics-main">
          <aside className="lyrics-side" aria-label="Now playing">
            <ARGlassPanel
              kind="panel"
              layer={100}
              radius={36}
              mode="card"
              dragStrength={0.05}
              className="lyrics-side__card"
              look={{ frost: 0.92, reflection: 1.05, thickness: 1.1, shadow: 1.16, tint: 0.075, dim: 0.08, bloom: 0.5 }}
            >
              <div className="lyrics-side__art">
                <NowPlayingArtwork track={track} />
              </div>

              <div className="lyrics-side__meta">
                <div className="eyebrow">
                  {isPlaying ? 'Now playing' : 'Paused'} {albumTitle ? `· ${albumTitle}` : ''}
                </div>
                <h1 className="lyrics-side__title">{track.title}</h1>
                <div className="lyrics-side__byline">
                  <button
                    type="button"
                    className="inline-link inline-link--strong"
                    onClick={() => {
                      useAppStore.getState().closeLyrics();
                      if (byId.artist(track.artistId)) useAppStore.getState().openDetail({ kind: 'artist', id: track.artistId });
                    }}
                  >
                    {artistName}
                  </button>
                </div>
                <div className="lyrics-side__chips">
                  <span className="chip chip--glass">{track.remote ? 'AR Stream' : 'Local preview'}</span>
                  {doc?.status === 'synced' && <span className="chip">{doc.hasWordSync ? 'Word-synced' : 'Synced'}</span>}
                  {doc?.status === 'plain' && <span className="chip">Plain text</span>}
                  <span className="chip">{activeStyle.label} style</span>
                </div>
              </div>

              {playbackError && (
                <div className="lyrics-side__error" role="alert">
                  <span>{playbackError}</span>
                  <button type="button" className="text-link text-link--sm" onClick={() => useAppStore.getState().restartCurrent()}>
                    Retry
                  </button>
                </div>
              )}

              <div className="lyrics-side__controls">
                <PlayerProgress size="md" layer={108} />
                <TransportControls size="md" layer={108} className="lyrics-side__transport" />
              </div>
            </ARGlassPanel>
          </aside>

          <section className="lyrics-stage" aria-label="Lyrics">
            <ARGlassPanel
              kind="panel"
              layer={98}
              radius={38}
              mode="card"
              dragStrength={0.04}
              className="lyrics-panel"
              look={{ frost: 1.02, reflection: 1.06, thickness: 1.14, shadow: 1.24, tint: 0.085, dim: 0.08, bloom: 0.5 }}
            >
              <header className="lyrics-panel__head">
                <div className="lyrics-panel__style">
                  <span className="lyrics-panel__style-dot" aria-hidden="true" />
                  <span>{activeStyle.label}</span>
                  <span className="lyrics-panel__style-tag">{activeStyle.tag}</span>
                </div>
                <div className="lyrics-panel__source">
                  {attribution ? (
                    <a href={attribution.url} target="_blank" rel="noreferrer noopener">
                      {sourceLine}
                    </a>
                  ) : (
                    <span>{sourceLine}</span>
                  )}
                </div>
              </header>

              <div className={`lyrics-panel__body lyric-style-${style}`}>
                <LyricsView
                  track={track}
                  doc={doc}
                  loading={loading}
                  error={error}
                  onRetry={retry}
                  onSeek={seekTo}
                  style={style}
                  variant="full"
                />
              </div>

              <footer className="lyrics-panel__foot">
                <span className="lyrics-panel__hint">
                  {doc?.status === 'synced' ? 'Tap any line to jump there · Esc to close' : 'Esc to close'}
                </span>
                {doc?.matched && (
                  <span className="lyrics-panel__matched">
                    Matched: {doc.matched.title} — {doc.matched.artist}
                    {doc.matched.durationSec ? ` · ${formatDuration(doc.matched.durationSec)}` : ''}
                  </span>
                )}
              </footer>
            </ARGlassPanel>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
