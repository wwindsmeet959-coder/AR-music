import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { ARGlassIconButton } from './ARGlass';
import { ARGlassSlider } from './ARGlassSlider';

export interface ARGlassVolumeControlProps {
  className?: string;
  size?: 'sm' | 'md';
  sliderSize?: 'sm' | 'md';
  compact?: boolean;
}

/** ARGlassVolumeControl — mute toggle + refractive volume slider. */
export function ARGlassVolumeControl({ className = '', size = 'sm', sliderSize = 'sm', compact = false }: ARGlassVolumeControlProps) {
  const volume = useAppStore((s) => s.settings.volume);
  const muted = useAppStore((s) => s.settings.muted);
  const setVolume = useAppStore((s) => s.setVolume);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const effective = muted ? 0 : volume;
  const Icon = effective === 0 ? VolumeX : effective < 0.5 ? Volume1 : Volume2;

  return (
    <div className={`ar-volume ${compact ? 'is-compact' : ''} ${className}`}>
      <ARGlassIconButton
        label={muted || volume === 0 ? 'Unmute' : 'Mute'}
        size={size}
        active={muted}
        onClick={toggleMute}
        className="ar-volume__btn"
      >
        <Icon size={size === 'sm' ? 16 : 18} strokeWidth={1.9} aria-hidden="true" />
      </ARGlassIconButton>
      {!compact && (
        <ARGlassSlider
          ariaLabel="Volume"
          value={effective}
          onChange={(v) => setVolume(v)}
          size={sliderSize}
          className="ar-volume__slider"
          valueText={`${Math.round(effective * 100)} percent`}
        />
      )}
    </div>
  );
}
