import type { Palette } from '../data/types';

export type GlassKind =
  | 'panel'
  | 'card'
  | 'button'
  | 'pill'
  | 'modal'
  | 'indicator'
  | 'thumb'
  | 'track'
  | 'menu'
  | 'scrim'
  | 'artworkFrame';

export type QualityLevel = 'low' | 'balanced' | 'high';
export type QualityPreference = 'auto' | QualityLevel;
export type ThemeMode = 'light' | 'dark' | 'system';
export type BackdropVariant = 'home' | 'search' | 'library' | 'profile' | 'player';

export interface GlassLook {
  /** 0..2 multiplier on the refracted lens displacement */
  refraction?: number;
  /** 0..1.5 multiplier on frost / diffusion */
  frost?: number;
  /** 0..2 multiplier on specular highlights */
  reflection?: number;
  /** 0..2 multiplier on optical thickness */
  thickness?: number;
  /** 0..1 neutral milkiness added on top of the refraction */
  tint?: number;
  /** 0..2 drop shadow strength */
  shadow?: number;
  /** 0..1 overall opacity of the glass layer (also used for enter/exit) */
  opacity?: number;
  /** 0..1 edge glow, generally driven by active / selected state */
  glow?: number;
  /** 0..1 chromatic dispersion multiplier */
  chromatic?: number;
  /** 0..2 warm/cool accent bloom at the rim */
  bloom?: number;
  /** 0..1 dim the sampled backdrop (overlay glass above a scrim) */
  dim?: number;
  /** 0..1 darkening applied to the refraction sample (smoked / pressed glass) */
  smoke?: number;
}

export interface GlassNodeOptions {
  id: string;
  el: HTMLElement;
  kind: GlassKind;
  radius?: number | [number, number, number, number];
  layer?: number;
  look?: GlassLook;
  interactive?: boolean;
  /** How hard the surface stretches toward the pointer (0..1+) */
  dragStrength?: number;
  /** Pointer interaction mode; drag captures the pointer until release */
  mode?: 'button' | 'card' | 'drag' | 'none';
  enabled?: boolean;
  seed?: number;
  /** Dynamic nodes (e.g. the travelling nav indicator) set their own rect. */
  dynamic?: boolean;
  /** Rect fill [r,g,b,a] for kind === 'scrim'. */
  fill?: [number, number, number, number];
  /** Extra active glow contribution when the node is marked active. */
  activeGlow?: number;
}

export interface GlassRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EngineParams {
  theme: 'light' | 'dark';
  quality: QualityLevel;
  /** User controls (0..1, 0.5 = neutral) */
  glassIntensity: number;
  frostIntensity: number;
  refractionIntensity: number;
  reflectionIntensity: number;
  thicknessIntensity: number;
  physicsSensitivity: number;
  animationSpeed: number;
  reducedMotion: boolean;
  /** Backdrop scene */
  palette: Palette;
  variant: BackdropVariant;
  sceneKey: string;
  /** true while a foreground scrim is up (dims backdrop energy) */
  overlay: boolean;
  /** When true the renderer dynamically trades resolution for frame-rate. */
  adaptiveQuality: boolean;
  /** Battery saver tier: flat glass panels, simpler lighting, no shadows. */
  batterySaver?: boolean;
  /** Album cover blended into the studio backdrop behind the glass (lyric screen). */
  ambientCover?: HTMLImageElement | null;
}

export const DEFAULT_ENGINE_PARAMS: EngineParams = {
  theme: 'light',
  quality: 'balanced',
  glassIntensity: 0.62,
  frostIntensity: 0.38,
  refractionIntensity: 0.6,
  reflectionIntensity: 0.62,
  thicknessIntensity: 0.58,
  physicsSensitivity: 0.7,
  animationSpeed: 1,
  reducedMotion: false,
  palette: {
    ink: '#231512',
    base: '#F7D9C4',
    deep: '#EE9B78',
    accent: '#E8623C',
    glow: '#FFD8A8',
    paper: '#FFF8EF',
  },
  variant: 'home',
  sceneKey: 'home',
  overlay: false,
  adaptiveQuality: true,
  batterySaver: false,
  ambientCover: null,
};
