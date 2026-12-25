import { useEffect, useRef, useState } from 'react';
import { glassEngine } from '../glass/engine';
import { tierQuality } from '../performance/policy';
import { usePerformance } from '../performance/usePerformance';
import { selectCurrentTrack, useAppStore } from '../store/useAppStore';

function systemPrefersDark() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

/**
 * Owns the single full-viewport WebGL2 canvas and keeps the optical engine in
 * sync with appearance settings, the active page, and the current record.
 */
export function GlassCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nav = useAppStore((s) => s.nav);
  const playerOpen = useAppStore((s) => s.playerOpen);
  const lyricsOpen = useAppStore((s) => s.lyricsOpen);
  const settings = useAppStore((s) => s.settings);
  const track = useAppStore(selectCurrentTrack);
  const perf = usePerformance(settings.performanceMode);
  const perfProfile = perf.profile;
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    const mqDark = window.matchMedia?.('(prefers-color-scheme: dark)');
    const mqMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onDark = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    const onMotion = (e: MediaQueryListEvent) => useAppStore.getState().updateSetting('reducedMotion', e.matches);
    mqDark?.addEventListener?.('change', onDark);
    mqMotion?.addEventListener?.('change', onMotion);
    return () => {
      mqDark?.removeEventListener?.('change', onDark);
      mqMotion?.removeEventListener?.('change', onMotion);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    glassEngine.attach(canvas);
    // Repaint the backdrop with the bundled display fonts once they are ready.
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) glassEngine.invalidateScene();
    });
    return () => {
      alive = false;
      glassEngine.detach(canvas);
    };
  }, []);

  const theme: 'light' | 'dark' = settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : settings.theme;
  const quality = tierQuality(perfProfile.tier);
  const batterySaver = perfProfile.tier === 'BATTERY';

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0a0b0d' : '#f8f8f6');
  }, [theme]);

  // Mirror reduced-motion and the resolved performance tier to the DOM so CSS
  // can simplify motion/shadows for Battery saver alongside the WebGL engine.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
    root.dataset.perfTier = perfProfile.tier;
  }, [settings.reducedMotion, perfProfile.tier]);

  useEffect(() => {
    if (!track) return;
    glassEngine.setParams({
      theme,
      quality,
      glassIntensity: settings.glassIntensity,
      frostIntensity: settings.frostIntensity,
      refractionIntensity: settings.refractionIntensity,
      reflectionIntensity: settings.reflectionIntensity,
      thicknessIntensity: settings.thicknessIntensity,
      physicsSensitivity: settings.physicsSensitivity,
      animationSpeed: settings.animationSpeed,
      reducedMotion: settings.reducedMotion || batterySaver,
      batterySaver,
      palette: track.palette,
      variant: playerOpen || lyricsOpen ? 'player' : nav,
      sceneKey: `${playerOpen || lyricsOpen ? 'player' : nav}-${track.id}`,
      adaptiveQuality: settings.performanceMode === 'auto' && !batterySaver,
    });
  }, [
    theme, quality, batterySaver, settings.performanceMode, settings.glassIntensity, settings.frostIntensity, settings.refractionIntensity,
    settings.reflectionIntensity, settings.thicknessIntensity, settings.physicsSensitivity,
    settings.animationSpeed, settings.reducedMotion, track?.palette, track?.id, playerOpen, lyricsOpen, nav,
  ]);

  // Blend a real cover photo into the WebGL backdrop while the lyric screen is
  // open, so the glass panels refract the record's own colour and image.
  useEffect(() => {
    const coverUrl = lyricsOpen && track ? track.remote?.artworkUrl : undefined;
    if (!coverUrl) {
      glassEngine.setParams({ ambientCover: null });
      return;
    }
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => {
      if (!alive) return;
      glassEngine.setParams({ ambientCover: img });
      glassEngine.invalidateScene();
    };
    img.onerror = () => {
      if (alive) glassEngine.setParams({ ambientCover: null });
    };
    img.src = coverUrl;
    return () => {
      alive = false;
    };
  }, [lyricsOpen, track?.remote?.artworkUrl]);

  return <canvas ref={canvasRef} className="glass-canvas" aria-hidden="true" />;
}
