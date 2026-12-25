/**
 * Web performance policy for AR MUSIC.
 *
 * Mirrors the native PerformanceGovernor policy with browser-observable
 * signals only. It never claims thermal or display-mode control the browser
 * does not expose: the browser reports frame cadence through
 * requestAnimationFrame and battery state through the Battery Status API
 * where available. Display refresh modes cannot be switched from a web page,
 * so "target Hz" is the rendering budget the app aims for.
 */

export type PerformanceMode = 'auto' | 'balanced' | 'high' | 'battery';
export type PerformanceTierKey = 'HIGH' | 'BALANCED' | 'BATTERY';
export type RenderQuality = 'low' | 'balanced' | 'high';

export interface PerformanceSignals {
  /** Display cadence detected from real rAF intervals, snapped to a common rate. */
  displayHz: number | null;
  /** Battery level 0..1 when the browser exposes it, otherwise null. */
  batteryLevel: number | null;
  /** Whether the device is charging / plugged in, when exposed. */
  batteryCharging: boolean | null;
  /** NetInfo Save-Data preference when exposed. */
  saveData: boolean;
  /** Conservative low-memory hint from navigator.deviceMemory. */
  lowRam: boolean;
}

export interface PerformanceProfile {
  requestedMode: PerformanceMode;
  tier: PerformanceTierKey;
  tierLabel: string;
  targetHz: number;
  reason: string;
  reducedGlass: boolean;
  noGlassElevation: boolean;
  /** True when the system/browser battery state is acting like Battery Saver. */
  lowBatterySaver: boolean;
}

export const PERFORMANCE_MODES: { value: PerformanceMode; title: string; desc: string }[] = [
  {
    value: 'auto',
    title: 'Automatic',
    desc: 'Reads the measured display cadence, battery state and memory hints, then picks the rendering tier.',
  },
  {
    value: 'balanced',
    title: 'Balanced',
    desc: 'Full glass styling at a moderate render cost, aimed at a 60–90 Hz display cadence.',
  },
  {
    value: 'high',
    title: 'High performance',
    desc: 'Full glass and the highest measured display cadence, targeted up to 120 fps.',
  },
  {
    value: 'battery',
    title: 'Battery Saver',
    desc: 'Flat glass panels, simpler lighting and a 60 Hz target. Playback stays untouched.',
  },
];

export const TIER_LABEL: Record<PerformanceTierKey, string> = {
  HIGH: 'High performance',
  BALANCED: 'Balanced',
  BATTERY: 'Battery saver',
};

export function normalizePerformanceMode(raw: unknown): PerformanceMode {
  switch (raw) {
    case 'high':
      return 'high';
    case 'balanced':
      return 'balanced';
    case 'battery':
    case 'low':
      return 'battery';
    default:
      return 'auto';
  }
}

/** Low, unplugged battery is the browser equivalent of system Battery Saver. */
export function isLowBatteryPowerSave(signals: Pick<PerformanceSignals, 'batteryLevel' | 'batteryCharging'>): boolean {
  return signals.batteryCharging === false && signals.batteryLevel !== null && signals.batteryLevel <= 0.15;
}

const COMMON_REFRESH_RATES = [24, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];

/** Snap a measured fps cadence to a common display rate when it is close. */
export function snapDisplayHz(rawFps: number | null | undefined): number | null {
  if (rawFps == null || !Number.isFinite(rawFps) || rawFps < 12 || rawFps > 360) return null;
  let best = Math.round(rawFps);
  let bestDist = Infinity;
  for (const rate of COMMON_REFRESH_RATES) {
    const dist = Math.abs(rawFps - rate) / rate;
    if (dist < bestDist) {
      bestDist = dist;
      best = rate;
    }
  }
  return bestDist <= 0.08 ? best : Math.round(rawFps);
}

export function tierQuality(tier: PerformanceTierKey): RenderQuality {
  if (tier === 'HIGH') return 'high';
  if (tier === 'BALANCED') return 'balanced';
  return 'low';
}

/** Pure resolver so the policy can be unit-tested without a browser. */
export function resolvePerformanceProfile(mode: PerformanceMode, signals: PerformanceSignals): PerformanceProfile {
  const normalized = normalizePerformanceMode(mode);
  const lowBatterySaver = isLowBatteryPowerSave(signals);
  const batteryTier = normalized === 'battery' || lowBatterySaver || signals.saveData;
  const measured = signals.displayHz;
  const supportedTarget = Math.min(120, Math.max(60, Math.round(measured ?? 60)));

  let tier: PerformanceTierKey;
  if (batteryTier) tier = 'BATTERY';
  else if (normalized === 'high') tier = 'HIGH';
  else if (normalized === 'balanced') tier = 'BALANCED';
  else if (measured != null && measured >= 85 && !signals.lowRam) tier = 'HIGH';
  else tier = 'BALANCED';

  const targetHz = tier === 'BATTERY' ? Math.min(60, supportedTarget) : supportedTarget;
  const pct = signals.batteryLevel != null ? `${Math.round(signals.batteryLevel * 100)}%` : 'low';

  let reason: string;
  if (signals.saveData) {
    reason = 'Save-Data is on — reduced glass effects, 60 Hz target';
  } else if (lowBatterySaver) {
    reason = `Battery Saver is on — battery is at ${pct} and unplugged; reduced glass effects, ${targetHz} Hz target`;
  } else if (normalized === 'battery') {
    reason = `Battery saver profile — flat glass panels, ${targetHz} Hz target`;
  } else if (normalized === 'high') {
    reason = `High performance profile — full glass and ${targetHz} Hz target`;
  } else if (normalized === 'balanced') {
    reason = `Balanced profile — full glass styling at ${targetHz} Hz target`;
  } else if (tier === 'HIGH') {
    reason = `Auto — ${targetHz} Hz display cadence detected; full glass effects`;
  } else if (measured == null) {
    reason = 'Auto — detecting display cadence; balanced glass effects';
  } else {
    reason = `Auto — ${targetHz} Hz display cadence; balanced glass effects`;
  }

  return {
    requestedMode: normalized,
    tier,
    tierLabel: TIER_LABEL[tier],
    targetHz,
    reason,
    reducedGlass: tier !== 'HIGH',
    noGlassElevation: tier === 'BATTERY',
    lowBatterySaver,
  };
}

export interface FrameWindowStats {
  avgFps: number;
  budgetHz: number;
  overBudget: number;
  total: number;
  overPct: number;
  p95Ms: number;
  worstMs: number;
  windowSec: number;
}

/**
 * Aggregate real frame intervals (ms) against a target budget. Returns null
 * until at least one real interval exists — callers show an explicit waiting
 * message instead of a fabricated number.
 */
export function computeFrameStats(intervals: number[], targetHz: number): FrameWindowStats | null {
  const clean = intervals.filter((d) => Number.isFinite(d) && d > 0 && d <= 250);
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((a, b) => a - b);
  const sum = clean.reduce((a, b) => a + b, 0);
  const avgFps = 1000 / (sum / clean.length);
  const budgetMs = 1000 / Math.max(1, targetHz);
  const overBudget = clean.filter((d) => d > budgetMs * 1.15).length;
  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return {
    avgFps,
    budgetHz: targetHz,
    overBudget,
    total: clean.length,
    overPct: (overBudget / clean.length) * 100,
    p95Ms: sorted[Math.max(0, p95Index)],
    worstMs: sorted[sorted.length - 1],
    windowSec: sum / 1000,
  };
}
