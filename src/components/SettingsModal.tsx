import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Check,
  Eye,
  Gauge,
  Heart,
  Layers,
  Mic2,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Waves,
  Zap,
} from 'lucide-react';
import {
  useAppStore,
  type ArtworkTransition,
  type ThemePreference,
} from '../store/useAppStore';
import { PERFORMANCE_MODES, type PerformanceMode } from '../performance/policy';
import { usePerformance } from '../performance/usePerformance';
import { AboutHelpEntries } from './overlays/AboutGuide';
import { LYRIC_STYLES, type LyricStyle } from '../lyrics/types';
import { ARGlassButton, ARGlassToggle } from './glass';
import { ARGlassModal } from './glass/ARGlassModal';
import { ARGlassSlider } from './glass/ARGlassSlider';
import { ARGlassVolumeControl } from './glass/ARGlassVolumeControl';
import { LaunchExperience } from './launch/LaunchExperience';

const EQ_LABELS = ['60 Hz', '240 Hz', '1 kHz', '3.5 kHz', '9 kHz'];
const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

type SectionKey = 'appearance' | 'glass' | 'player';

export function SettingsModal() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const update = useAppStore((s) => s.updateSetting);
  const resetGlass = useAppStore((s) => s.resetGlassSettings);
  const resetAll = useAppStore((s) => s.resetAllSettings);
  const showToast = useAppStore((s) => s.showToast);
  const perf = usePerformance(settings.performanceMode);
  const { profile: perfProfile, snapshot: perfSnapshot, signals: perfSignals, stats: perfStats } = perf;
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    if (!open) setPreview(false);
  }, [open]);

  const displaySignal = perfSnapshot.displayHz != null
    ? `measured ~${perfSnapshot.displayHz} Hz cadence${perfSnapshot.rawCadenceHz != null ? ` (raw ${perfSnapshot.rawCadenceHz.toFixed(1)} fps)` : ''}`
    : 'measuring from requestAnimationFrame…';
  const batterySignal = perfSnapshot.batteryLevel != null
    ? `${Math.round(perfSnapshot.batteryLevel * 100)}%${perfSnapshot.batteryCharging ? ' · charging' : ' · unplugged'}`
    : 'not exposed by this browser';
  const perfModeIcons: Record<PerformanceMode, ReactNode> = {
    auto: <Zap size={16} />,
    balanced: <SlidersHorizontal size={16} />,
    high: <Sparkles size={16} />,
    battery: <Gauge size={16} />,
  };

  return (
    <ARGlassModal
      open={open}
      onClose={() => setOpen(false)}
      eyebrow="Preferences"
      title="Settings"
      description="Every control here drives the live glass engine, playback transport and motion system directly."
      size="xl"
      className="settings-modal"
      bodyClassName="settings-body"
      footer={
        <div className="settings-footer">
          <span className="settings-footer__note">Changes apply instantly and are saved on this device.</span>
          <div className="settings-footer__actions">
            <ARGlassButton size="sm" layer={136} onClick={() => { resetGlass(); showToast('Glass controls reset to defaults'); }}>
              <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
              <span>Reset glass</span>
            </ARGlassButton>
            <ARGlassButton size="sm" layer={136} onClick={() => { resetAll(); showToast('All settings restored to defaults'); }}>
              <RefreshCw size={14} strokeWidth={2} aria-hidden="true" />
              <span>Reset all</span>
            </ARGlassButton>
            <ARGlassButton size="sm" tone="primary" layer={136} onClick={() => setOpen(false)}>
              <Check size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>Done</span>
            </ARGlassButton>
          </div>
        </div>
      }
    >
      {/* ------------------------------------------------------ Appearance */}
      <SettingsSection icon={<Palette size={17} />} title="Appearance" hint="Light is the native white studio; dark is smoked graphite.">
        <SettingRow label="Theme" description="Follows your system automatically when set to System.">
          <Segmented<ThemePreference>
            value={settings.theme}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'system', label: 'System' },
            ]}
            onChange={(v) => update('theme', v)}
            ariaLabel="Theme"
          />
        </SettingRow>
        <SettingRow label="Reduce motion" description="Disables liquid deformation, transitions and auto-playing motion for comfort.">
          <ARGlassToggle label="Reduce motion" checked={settings.reducedMotion} onChange={(v) => update('reducedMotion', v)} glassId="set-reduced-motion" />
        </SettingRow>
      </SettingsSection>

      {/* ----------------------------------------------------- Launch experience */}
      <SettingsSection icon={<Sparkles size={17} />} title="Launch Experience" hint="AMOLED-black cinematic launch on every fresh page load — never on resize, rotation, tab resume or restored state. A Skip control is always shown.">
        <SettingRow label="Enable launch animation" description="Play the cinematic launch take on every fresh page load.">
          <ARGlassToggle label="Enable launch animation" checked={settings.launchAnimation} onChange={(v) => update('launchAnimation', v)} glassId="set-launch-anim" />
        </SettingRow>
        <SettingRow label="Enable launch sound" description="Play the soft glass-pop once when the monogram settles.">
          <ARGlassToggle label="Enable launch sound" checked={settings.launchSound} onChange={(v) => update('launchSound', v)} glassId="set-launch-sound" />
        </SettingRow>
        <SettingRow label="Reduce motion" description="The launch shows a brief static monogram fade instead of the full take; in-app liquid motion and transitions are simplified.">
          <ARGlassToggle label="Reduce motion" checked={settings.reducedMotion} onChange={(v) => update('reducedMotion', v)} glassId="set-launch-reduced-motion" />
        </SettingRow>
        <GlassSliderRow
          id="set-launch-duration"
          icon={<Sparkles size={15} />}
          label="Launch duration"
          description="How long the choreography runs before the app appears. Skip is available throughout."
          value={(settings.launchDuration - 1.5) / 2.5}
          onChange={(v) => update('launchDuration', Math.round((1.5 + Math.max(0, Math.min(1, v)) * 2.5) * 10) / 10)}
          display={`${settings.launchDuration.toFixed(1)} s`}
          step={0.04}
        />
        <SettingRow label="Preview launch animation" description="Replay the launch exactly as configured on top of the app (ignores reduced motion).">
          <ARGlassButton size="sm" layer={136} onClick={() => setPreview(true)}>
            <Play size={14} strokeWidth={2} aria-hidden="true" />
            <span>Preview</span>
          </ARGlassButton>
        </SettingRow>
      </SettingsSection>

      {/* ----------------------------------------------------- Liquid glass */}
      <SettingsSection icon={<Sparkles size={17} />} title="Liquid Glass" hint="Real-time WebGL2 optics — refraction, frost, edge reflection and thickness.">
        <GlassSliderRow
          id="set-glass"
          icon={<Sparkles size={15} />}
          label="Glass intensity"
          description="Master strength of the optical layer across every surface."
          value={settings.glassIntensity}
          onChange={(v) => update('glassIntensity', v)}
          display={`${Math.round(settings.glassIntensity * 100)}%`}
        />
        <GlassSliderRow
          id="set-frost"
          icon={<Waves size={15} />}
          label="Frosting"
          description="Diffusion of the backdrop sampled through each pane."
          value={settings.frostIntensity}
          onChange={(v) => update('frostIntensity', v)}
          display={`${Math.round(settings.frostIntensity * 100)}%`}
        />
        <GlassSliderRow
          id="set-refraction"
          icon={<Eye size={15} />}
          label="Refraction"
          description="Lens-like bend and magnification at curved edges."
          value={settings.refractionIntensity}
          onChange={(v) => update('refractionIntensity', v)}
          display={`${Math.round(settings.refractionIntensity * 100)}%`}
        />
        <GlassSliderRow
          id="set-reflection"
          icon={<Zap size={15} />}
          label="Reflection"
          description="Specular highlights, rim light and moving sheen."
          value={settings.reflectionIntensity}
          onChange={(v) => update('reflectionIntensity', v)}
          display={`${Math.round(settings.reflectionIntensity * 100)}%`}
        />
        <GlassSliderRow
          id="set-thickness"
          icon={<Layers size={15} />}
          label="Thickness"
          description="Depth of the glass slab — bevel width, caustics and dispersion."
          value={settings.thicknessIntensity}
          onChange={(v) => update('thicknessIntensity', v)}
          display={`${Math.round(settings.thicknessIntensity * 100)}%`}
        />
        <GlassSliderRow
          id="set-anim"
          icon={<Activity size={15} />}
          label="Animation speed"
          description="Tempo of springs, transitions and artwork effects."
          value={(settings.animationSpeed - 0.5) / 1.5}
          onChange={(v) => update('animationSpeed', Number((0.5 + v * 1.5).toFixed(2)))}
          display={`${settings.animationSpeed.toFixed(2)}×`}
        />
        <GlassSliderRow
          id="set-physics"
          icon={<SlidersHorizontal size={15} />}
          label="Physics sensitivity"
          description="How strongly glass stretches toward your pointer."
          value={settings.physicsSensitivity}
          onChange={(v) => update('physicsSensitivity', v)}
          display={`${Math.round(settings.physicsSensitivity * 100)}%`}
        />
      </SettingsSection>

      {/* ------------------------------------------------------- Performance */}
      <SettingsSection icon={<Gauge size={17} />} title="Performance" hint={`Current rendering profile: ${perfProfile.tierLabel}${settings.performanceMode === 'auto' ? ' (auto-adapted)' : ''}.`}>
        <div className="quality-grid" role="radiogroup" aria-label="Performance mode">
          {PERFORMANCE_MODES.map((opt) => {
            const active = settings.performanceMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={`quality-option ${active ? 'is-active' : ''}`}
                onClick={() => update('performanceMode', opt.value)}
                data-perf-mode={opt.value}
              >
                <span className="quality-option__top">
                  <span className="quality-option__icon" aria-hidden="true">{perfModeIcons[opt.value]}</span>
                  <span className="quality-option__title">{opt.title}</span>
                  {active && <Check size={15} strokeWidth={2.4} className="quality-option__check" aria-hidden="true" />}
                </span>
                <span className="quality-option__desc">{opt.desc}</span>
              </button>
            );
          })}
        </div>
        <div className="perf-live" aria-live="polite">
          <div className="perf-live__row">
            <i className={`perf-live__dot ${perfProfile.tier === 'HIGH' ? 'is-high' : ''}`} aria-hidden="true" />
            <span className="perf-live__now" data-testid="perf-now">
              Now: {perfProfile.tierLabel} · target {perfProfile.targetHz} Hz
            </span>
          </div>
          <p className="perf-live__reason">{perfProfile.reason}</p>
          <p className="perf-live__line" data-testid="perf-signals">
            Display: {displaySignal} · Battery: {batterySignal} · Save-Data: {perfSignals.saveData ? 'on' : 'off'}
            {perfSignals.lowRam ? ' · low-memory hint' : ''}
          </p>
          <p className="perf-live__line perf-live__line--measured" data-testid="perf-measured">
            {perfStats
              ? `Measured window (browser requestAnimationFrame cadence — GPU FrameMetrics unavailable on the web): ${perfStats.avgFps.toFixed(1)} fps against a ${perfProfile.targetHz} Hz budget · ${perfStats.overBudget}/${perfStats.total} frames over 1.15× budget (${perfStats.overPct.toFixed(1)}%) · p95 ${perfStats.p95Ms.toFixed(1)} ms · worst ${perfStats.worstMs.toFixed(1)} ms`
              : 'Measured frame window: waiting for the first real requestAnimationFrame timestamps…'}
          </p>
          <p className="perf-live__note">
            Browsers cannot switch display refresh modes or read thermal state; Automatic adapts glass effects to measured cadence, battery and
            memory signals. Playback is never affected.
          </p>
        </div>
      </SettingsSection>

      {/* ------------------------------------------------------------ Player */}
      {/* ------------------------------------------------------------ Lyrics */}
      <SettingsSection icon={<Mic2 size={17} />} title="Lyrics" hint="Applies live to the lyric screen and the full player's lyric pane.">
        <div className="lyric-style-grid" role="radiogroup" aria-label="Lyric style">
          {LYRIC_STYLES.map((s) => {
            const active = settings.lyricStyle === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`lyric-style-option lyric-style-option--${s.id} ${active ? 'is-active' : ''}`}
                onClick={() => update('lyricStyle', s.id as LyricStyle)}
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
        <p className="settings-note">
          <Mic2 size={13} aria-hidden="true" /> Songs fetch synced lyrics from LRCLIB through the AR MUSIC backend. Open the lyric screen from the player, the dock or the mini-player.
        </p>
      </SettingsSection>

      <SettingsSection icon={<Play size={17} />} title="Artwork transitions" hint="Choose how the cover art changes when the track changes in the full player.">
        <div className="transition-grid" role="radiogroup" aria-label="Artwork transition">
          {(
            [
              { value: 'scatter', title: 'Scatter', desc: 'Tiles burst apart and snap back together as the new cover.' },
              { value: 'paper-crush', title: 'Paper Crush', desc: 'The sleeve crumples into a paper ball, then unfolds.' },
              { value: 'disappear', title: 'Disappear', desc: 'A soft cross-dissolve with a gentle liquid drift.' },
              { value: 'liquid-morph', title: 'Liquid Morph', desc: 'A fluid warp field dissolves one cover into the next.' },
            ] as { value: ArtworkTransition; title: string; desc: string }[]
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={settings.artworkTransition === opt.value}
              className={`transition-option transition-option--${opt.value} ${settings.artworkTransition === opt.value ? 'is-active' : ''}`}
              onClick={() => update('artworkTransition', opt.value)}
            >
              <span className="transition-option__preview" aria-hidden="true">
                {opt.value === 'scatter' && <i className="tp tp--scatter"><b /><b /><b /><b /><b /><b /></i>}
                {opt.value === 'paper-crush' && <i className="tp tp--crush"><b /></i>}
                {opt.value === 'disappear' && <i className="tp tp--disappear"><b /><b /></i>}
                {opt.value === 'liquid-morph' && <i className="tp tp--morph"><b /><b /></i>}
              </span>
              <span className="transition-option__meta">
                <span className="transition-option__title">{opt.title}</span>
                <span className="transition-option__desc">{opt.desc}</span>
              </span>
              {settings.artworkTransition === opt.value && <Check size={15} strokeWidth={2.4} className="transition-option__check" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <p className="settings-note">
          <Heart size={13} aria-hidden="true" /> Try it: change the track from the full player (tap the mini-player or the Now Playing cover) and watch the cover animate.
        </p>
      </SettingsSection>

      <SettingsSection icon={<SlidersHorizontal size={17} />} title="Playback" hint="Audio behaviour is wired to the Web Audio transport.">
        <SettingRow label="Visualizer" description="Live spectrum bars in the Now Playing dock and ribbon in the full player.">
          <ARGlassToggle label="Visualizer" checked={settings.visualizer} onChange={(v) => update('visualizer', v)} glassId="set-visualizer" />
        </SettingRow>
        <SettingRow label="Gapless playback" description="Keep the queue running without gaps between tracks.">
          <ARGlassToggle label="Gapless playback" checked={settings.gapless} onChange={(v) => update('gapless', v)} glassId="set-gapless" />
        </SettingRow>
        <GlassSliderRow
          id="set-crossfade"
          icon={<Waves size={15} />}
          label="Crossfade"
          description="Blend the tail of one track into the next (applied by the transport when the queue advances)."
          value={settings.crossfade / 12}
          onChange={(v) => update('crossfade', Math.round(v * 12))}
          display={settings.crossfade === 0 ? 'Off' : `${settings.crossfade} s`}
        />
        <SettingRow label="Playback speed" description="Applies immediately to supported audio streams.">
          <div className="speed-pills" role="group" aria-label="Playback speed">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                className={`speed-pill ${Math.abs(settings.playbackSpeed - s) < 0.01 ? 'is-active' : ''}`}
                aria-pressed={Math.abs(settings.playbackSpeed - s) < 0.01}
                onClick={() => update('playbackSpeed', s)}
              >
                {s}×
              </button>
            ))}
          </div>
        </SettingRow>
        <SettingRow label="Volume" description="Master output level of the audio engine.">
          <div className="settings-volume">
            <ARGlassVolumeControl sliderSize="sm" />
            <span className="setting-value">{Math.round((settings.muted ? 0 : settings.volume) * 100)}%</span>
          </div>
        </SettingRow>
      </SettingsSection>

      <SettingsSection icon={<Activity size={17} />} title="Equalizer" hint="Five-band peaking EQ inserted before the analyser and output.">
        <SettingRow label="Enable equalizer" description="Boost or cut five bands by up to ±12 dB.">
          <ARGlassToggle label="Enable equalizer" checked={settings.equalizerEnabled} onChange={(v) => update('equalizerEnabled', v)} glassId="set-eq" />
        </SettingRow>
        <div className={`eq-bank ${settings.equalizerEnabled ? '' : 'is-disabled'}`} aria-label="Equalizer bands">
          {EQ_LABELS.map((label, i) => {
            const band = settings.equalizer[i] ?? 0;
            const db = Math.round(band * 12);
            return (
              <div key={label} className="eq-band">
                <span className="eq-band__value">{db > 0 ? `+${db}` : db} dB</span>
                <ARGlassSlider
                  ariaLabel={`${label} equalizer band`}
                  value={(band + 1) / 2}
                  onChange={(v) => update('equalizer', settings.equalizer.map((b, bi) => (bi === i ? Number((v * 2 - 1).toFixed(2)) : b)))}
                  size="md"
                  layer={134}
                  disabled={!settings.equalizerEnabled}
                  valueText={`${db} decibels`}
                  glassId={`set-eq-band-${i}`}
                  className="eq-band__slider"
                />
                <span className="eq-band__label">{label}</span>
              </div>
            );
          })}
        </div>
        <div className="settings-inline-actions">
          <ARGlassButton size="sm" layer={136} onClick={() => update('equalizer', [0, 0, 0, 0, 0])}>Flat</ARGlassButton>
          <ARGlassButton size="sm" layer={136} onClick={() => update('equalizer', [0.35, 0.15, 0, 0.1, 0.25])}>Warm</ARGlassButton>
          <ARGlassButton size="sm" layer={136} onClick={() => update('equalizer', [0.25, 0.05, 0, 0.2, 0.4])}>Bright</ARGlassButton>
          <ARGlassButton size="sm" layer={136} onClick={() => update('equalizer', [0.4, 0.2, -0.05, 0.1, 0.2])}>Bass boost</ARGlassButton>
        </div>
      </SettingsSection>

      {/* ------------------------------------------------------- About & Help */}
      <SettingsSection icon={<Sparkles size={17} />} title="About & Help" hint="Creator credits, the story behind AR MUSIC and the searchable user guide.">
        <AboutHelpEntries />
      </SettingsSection>

      {preview && createPortal(
        <LaunchExperience
          preview
          durationSec={settings.launchDuration}
          launchSound={settings.launchSound}
          reducedMotion={settings.reducedMotion}
          onDone={() => setPreview(false)}
        />,
        document.body,
      )}
    </ARGlassModal>
  );
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

function SettingsSection({ icon, title, hint, children }: { icon: ReactNode; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="settings-section" aria-label={title}>
      <header className="settings-section__head">
        <span className="settings-section__icon" aria-hidden="true">{icon}</span>
        <div>
          <h3 className="settings-section__title">{title}</h3>
          {hint && <p className="settings-section__hint">{hint}</p>}
        </div>
      </header>
      <div className="settings-section__body">{children}</div>
    </section>
  );
}

function SettingRow({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-row__copy">
        <div className="setting-row__label">{label}</div>
        {description && <div className="setting-row__desc">{description}</div>}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

function GlassSliderRow({
  id,
  icon,
  label,
  description,
  value,
  onChange,
  display,
  step,
}: {
  id: string;
  icon: ReactNode;
  label: string;
  description: string;
  value: number;
  onChange: (v: number) => void;
  display: string;
  step?: number;
}) {
  return (
    <div className="setting-slider">
      <div className="setting-slider__head">
        <div className="setting-slider__label">
          <span className="setting-slider__icon" aria-hidden="true">{icon}</span>
          <div>
            <div className="setting-row__label">{label}</div>
            <div className="setting-row__desc">{description}</div>
          </div>
        </div>
        <span className="setting-value" aria-hidden="true">{display}</span>
      </div>
      <ARGlassSlider
        ariaLabel={label}
        value={value}
        onChange={onChange}
        size="md"
        layer={134}
        glassId={id}
        valueText={display}
        step={step}
        className="setting-slider__control"
      />
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          className={`segmented__btn ${value === opt.value ? 'is-active' : ''}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
