/**
 * Real browser frame/timing sampler for AR MUSIC.
 *
 * - Frame cadence comes from requestAnimationFrame timestamps only. Browsers
 *   do not expose GPU FrameMetrics/FrameTimeline, so the UI labels this as
 *   rAF cadence and never fabricates GPU timings.
 * - Rolling 4 s window, 250 ms idle-gap reset, and a 1 s cadence estimate
 *   snapped to common display rates via the pure policy helpers.
 * - Battery state is read from the Battery Status API where available.
 */
import type { PerformanceSignals } from './policy';
import { snapDisplayHz } from './policy';

export interface PerformanceSnapshot {
  displayHz: number | null;
  rawCadenceHz: number | null;
  batteryLevel: number | null;
  batteryCharging: boolean | null;
  saveData: boolean;
  lowRam: boolean;
  /** Real rAF intervals (ms) inside the rolling 4 s window. */
  intervals: number[];
  updatedAt: number;
}

const EMPTY_SNAPSHOT: PerformanceSnapshot = {
  displayHz: null,
  rawCadenceHz: null,
  batteryLevel: null,
  batteryCharging: null,
  saveData: false,
  lowRam: false,
  intervals: [],
  updatedAt: 0,
};

const WINDOW_MS = 4000;
const IDLE_GAP_MS = 250;
const PUBLISH_MS = 500;

interface BatteryLike extends EventTarget {
  level: number;
  charging: boolean;
}

class PerformanceMonitor {
  private snapshot: PerformanceSnapshot = EMPTY_SNAPSHOT;
  private listeners = new Set<() => void>();
  private started = false;
  private rafId = 0;
  private lastTs: number | null = null;
  private deltas: number[] = [];
  private lastPublish = 0;
  private battery: BatteryLike | null = null;

  start = (): void => {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    this.lowRam = this.readLowRam();
    this.saveData = this.readSaveData();
    this.battery = null;

    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('online', this.onConnectionChange);
    window.addEventListener('offline', this.onConnectionChange);
    window.addEventListener('resize', this.onVisibility);
    const nav = navigator as Navigator & {
      connection?: EventTarget;
      getBattery?: () => Promise<BatteryLike>;
      deviceMemory?: number;
    };
    nav.connection?.addEventListener?.('change', this.onConnectionChange);
    this.lowRam = this.readLowRam();

    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((battery) => {
          this.battery = battery;
          battery.addEventListener('levelchange', this.onBatteryChange);
          battery.addEventListener('chargingchange', this.onBatteryChange);
          this.onBatteryChange();
        })
        .catch(() => {
          /* Battery Status API unavailable or blocked — stay honest with null. */
        });
    }

    this.publish(true);
    this.rafId = window.requestAnimationFrame(this.onFrame);
  };

  getSnapshot = (): PerformanceSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private lowRam = false;
  private saveData = false;

  private readLowRam(): boolean {
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return typeof mem === 'number' && mem <= 2;
  }

  private readSaveData(): boolean {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    return conn?.saveData === true;
  }

  private onVisibility = (): void => {
    if (document.visibilityState === 'hidden') {
      this.lastTs = null;
      this.deltas = [];
    } else {
      // Resume cleanly: the first interval after returning is a gap, not a frame.
      this.lastTs = null;
    }
    this.publish(true);
  };

  private onConnectionChange = (): void => {
    this.saveData = this.readSaveData();
    this.publish(true);
  };

  private onBatteryChange = (): void => {
    this.publish(true);
  };

  private onFrame = (ts: number): void => {
    if (!this.started) return;
    if (this.lastTs !== null) {
      const delta = ts - this.lastTs;
      if (delta > IDLE_GAP_MS) {
        // Long gap (tab switch, sleep, blocked main thread) — start a fresh window.
        this.deltas = [];
      } else if (delta > 0) {
        this.deltas.push(delta);
        const cutoff = ts - WINDOW_MS;
        let elapsed = 0;
        let keepFrom = this.deltas.length;
        for (let i = this.deltas.length - 1; i >= 0; i--) {
          elapsed += this.deltas[i];
          if (elapsed > WINDOW_MS) break;
          keepFrom = i;
        }
        if (keepFrom > 0) this.deltas = this.deltas.slice(keepFrom);
        void cutoff;
      }
    }
    this.lastTs = ts;
    if (ts - this.lastPublish >= PUBLISH_MS) this.publish(false);
    this.rafId = window.requestAnimationFrame(this.onFrame);
  };

  private estimateCadence(): { displayHz: number | null; rawCadenceHz: number | null } {
    const clean = this.deltas.filter((d) => d >= 2 && d <= 100);
    if (clean.length < 8) return { displayHz: this.snapshot.displayHz, rawCadenceHz: this.snapshot.rawCadenceHz };
    const recent = clean.slice(-120);
    const sorted = [...recent].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (!median) return { displayHz: this.snapshot.displayHz, rawCadenceHz: this.snapshot.rawCadenceHz };
    const raw = 1000 / median;
    return { displayHz: snapDisplayHz(raw), rawCadenceHz: raw };
  }

  private publish(force: boolean): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force && now - this.lastPublish < PUBLISH_MS) return;
    this.lastPublish = now;
    const cadence = this.estimateCadence();
    let batteryLevel: number | null = null;
    let batteryCharging: boolean | null = null;
    if (this.battery) {
      batteryLevel = Math.max(0, Math.min(1, this.battery.level));
      batteryCharging = this.battery.charging;
    }
    const intervals = this.deltas.slice();
    const prev = this.snapshot;
    if (
      prev.displayHz === cadence.displayHz &&
      prev.rawCadenceHz === cadence.rawCadenceHz &&
      prev.batteryLevel === batteryLevel &&
      prev.batteryCharging === batteryCharging &&
      prev.saveData === this.saveData &&
      prev.lowRam === this.lowRam &&
      prev.intervals.length === intervals.length &&
      prev.intervals[0] === intervals[0] &&
      prev.intervals[prev.intervals.length - 1] === intervals[intervals.length - 1]
    ) {
      return;
    }
    this.snapshot = {
      displayHz: cadence.displayHz,
      rawCadenceHz: cadence.rawCadenceHz,
      batteryLevel,
      batteryCharging,
      saveData: this.saveData,
      lowRam: this.lowRam,
      intervals,
      updatedAt: Date.now(),
    };
    this.listeners.forEach((listener) => listener());
  }
}

export const performanceMonitor = new PerformanceMonitor();

export function snapshotToSignals(snapshot: PerformanceSnapshot): PerformanceSignals {
  return {
    displayHz: snapshot.displayHz,
    batteryLevel: snapshot.batteryLevel,
    batteryCharging: snapshot.batteryCharging,
    saveData: snapshot.saveData,
    lowRam: snapshot.lowRam,
  };
}
