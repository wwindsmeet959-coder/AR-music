import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { performanceMonitor, snapshotToSignals } from './monitor';
import { computeFrameStats, resolvePerformanceProfile, type PerformanceMode } from './policy';

/**
 * Subscribe to the real frame-cadence/battery monitor and resolve the active
 * rendering profile for the chosen performance mode. Starts the sampler once
 * (idempotent) and never invents numbers before real frames arrive.
 */
export function usePerformance(mode: PerformanceMode) {
  useEffect(() => {
    performanceMonitor.start();
  }, []);
  const snapshot = useSyncExternalStore(
    performanceMonitor.subscribe,
    performanceMonitor.getSnapshot,
    performanceMonitor.getSnapshot,
  );
  const signals = useMemo(() => snapshotToSignals(snapshot), [snapshot]);
  const profile = useMemo(() => resolvePerformanceProfile(mode, signals), [mode, signals]);
  const stats = useMemo(() => computeFrameStats(snapshot.intervals, profile.targetHz), [snapshot, profile.targetHz]);
  return { snapshot, signals, profile, stats };
}
